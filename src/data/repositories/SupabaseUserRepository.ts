import type { SupabaseClient } from '@supabase/supabase-js';

import type { User } from '../../domain/types';
import { toDomainError } from '../supabase/errors';
import { profileFromRow, profilePatchToRow, type DbProfileRow } from '../supabase/mappers';
import type { PersistedAccountsState } from './AsyncStorageUserRepository';
import { ReactiveBox } from './reactiveBox';
import type { ManagedUserRepository } from './types';

const normalizeEmail = (email: string) => email.trim().toLowerCase();

function upsertUser(users: User[], incoming: User): User[] {
  const index = users.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [...users, incoming];
  return users.map((item, i) => (i === index ? incoming : item));
}

export class SupabaseUserRepository implements ManagedUserRepository {
  private readonly box = new ReactiveBox<PersistedAccountsState>({ users: [] });

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedAccountsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedAccountsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedAccountsState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      const { data: sessionData } = await this.client.auth.getSession();
      if (!sessionData.session) {
        this.box.setState({ users: [] });
        return;
      }

      const { data, error } = await this.client
        .from('profiles')
        .select('*')
        .order('name', { ascending: true });

      if (error) throw toDomainError(error);
      const fetched = ((data ?? []) as DbProfileRow[]).map(profileFromRow);
      const currentUserId = sessionData.session.user.id;
      const existingSelf = this.box.getSnapshot().users.find((u) => u.id === currentUserId);
      const users =
        existingSelf && !fetched.some((u) => u.id === currentUserId)
          ? [...fetched, existingSelf]
          : fetched;
      this.box.setState({ users });
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:profiles')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload) => {
        const current = this.box.getSnapshot();
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Partial<DbProfileRow> | null)?.id;
          if (!oldId) return;
          this.box.setState({ users: current.users.filter((item) => item.id !== oldId) });
          return;
        }
        const row = payload.new as DbProfileRow | null;
        if (!row?.id) return;
        this.box.setState({ users: upsertUser(current.users, profileFromRow(row)) });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async getAll(): Promise<User[]> {
    return this.box.getSnapshot().users;
  }

  async findById(id: string): Promise<User | undefined> {
    const cached = this.box.getSnapshot().users.find((user) => user.id === id);
    if (cached) return cached;

    const { data, error } = await this.client.from('profiles').select('*').eq('id', id).maybeSingle();
    if (error) throw toDomainError(error);
    if (!data) return undefined;

    const mapped = profileFromRow(data as DbProfileRow);
    this.box.setState({ users: upsertUser(this.box.getSnapshot().users, mapped) });
    return mapped;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const normalized = normalizeEmail(email);
    const cached = this.box.getSnapshot().users.find((user) => user.email === normalized);
    if (cached) return cached;

    const { data, error } = await this.client.from('profiles').select('*').eq('email', normalized).maybeSingle();
    if (error) throw toDomainError(error);
    if (!data) return undefined;

    const mapped = profileFromRow(data as DbProfileRow);
    this.box.setState({ users: upsertUser(this.box.getSnapshot().users, mapped) });
    return mapped;
  }

  async add(user: User): Promise<void> {
    // Profiles are created by the auth.users trigger on signup; keep snapshot in sync.
    this.box.setState({ users: upsertUser(this.box.getSnapshot().users, user) });
  }

  async update(id: string, changes: Partial<User>): Promise<User | undefined> {
    const patch = profilePatchToRow(changes);
    if (Object.keys(patch).length === 0) return this.findById(id);

    const { data, error } = await this.client
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw toDomainError(error);

    const saved = profileFromRow(data as DbProfileRow);
    this.box.setState({ users: upsertUser(this.box.getSnapshot().users, saved) });
    return saved;
  }
}
