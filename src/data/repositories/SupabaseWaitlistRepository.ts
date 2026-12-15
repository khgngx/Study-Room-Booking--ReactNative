import type { SupabaseClient } from '@supabase/supabase-js';

import { dateFromKey } from '../../domain/time';
import type { WaitlistEntry, WaitlistStatus } from '../../domain/types';
import { toDomainError } from '../supabase/errors';
import type { PersistedWaitlistState } from './AsyncStorageWaitlistRepository';
import { ReactiveBox } from './reactiveBox';
import type { ManagedWaitlistRepository } from './types';

interface DbWaitlistRow {
  id: string;
  room_id: string;
  user_id: string;
  date_key: string;
  start_minutes: number;
  end_minutes: number;
  start_at: string;
  end_at: string;
  status: WaitlistStatus;
  created_at: string;
  notified_at: string | null;
}

function fromRow(row: DbWaitlistRow): WaitlistEntry {
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    dateKey: row.date_key,
    startMinutes: row.start_minutes,
    endMinutes: row.end_minutes,
    status: row.status,
    createdAt: Date.parse(row.created_at),
    notifiedAt: row.notified_at ? Date.parse(row.notified_at) : undefined,
  };
}

function toInsertRow(entry: WaitlistEntry): DbWaitlistRow {
  return {
    id: entry.id,
    room_id: entry.roomId,
    user_id: entry.userId,
    date_key: entry.dateKey,
    start_minutes: entry.startMinutes,
    end_minutes: entry.endMinutes,
    start_at: dateFromKey(entry.dateKey, entry.startMinutes).toISOString(),
    end_at: dateFromKey(entry.dateKey, entry.endMinutes).toISOString(),
    status: entry.status,
    created_at: new Date(entry.createdAt).toISOString(),
    notified_at: entry.notifiedAt ? new Date(entry.notifiedAt).toISOString() : null,
  };
}

const REMOTE_REHYDRATE_TIMEOUT_MS = 4_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Rehydrate timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function upsertEntry(entries: WaitlistEntry[], incoming: WaitlistEntry): WaitlistEntry[] {
  const index = entries.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [...entries, incoming];
  return entries.map((item, i) => (i === index ? incoming : item));
}

export class SupabaseWaitlistRepository implements ManagedWaitlistRepository {
  private readonly box = new ReactiveBox<PersistedWaitlistState>({ entries: [] });

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedWaitlistState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedWaitlistState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedWaitlistState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      await withTimeout(
        (async () => {
          const { data: sessionData } = await this.client.auth.getSession();
          if (!sessionData.session) {
            this.box.setState({ entries: [] });
            return;
          }

          const { data, error } = await this.client
            .from('waitlist')
            .select('*')
            .order('created_at', { ascending: true });

          if (error) throw toDomainError(error);
          this.box.setState({ entries: ((data ?? []) as DbWaitlistRow[]).map(fromRow) });
        })(),
        REMOTE_REHYDRATE_TIMEOUT_MS,
      );
    } catch {
      // Waitlist table may not be migrated yet or request timed out; keep app running cleanly.
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:waitlist')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'waitlist' }, (payload) => {
        const current = this.box.getSnapshot();
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Partial<DbWaitlistRow> | null)?.id;
          if (!oldId) return;
          this.box.setState({ entries: current.entries.filter((item) => item.id !== oldId) });
          return;
        }
        const row = payload.new as DbWaitlistRow | null;
        if (!row?.id) return;
        this.box.setState({ entries: upsertEntry(current.entries, fromRow(row)) });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async getAll(): Promise<WaitlistEntry[]> {
    return this.box.getSnapshot().entries;
  }

  async add(entry: WaitlistEntry): Promise<void> {
    const { data, error } = await this.client
      .from('waitlist')
      .insert(toInsertRow(entry))
      .select('*')
      .single();

    if (error) throw toDomainError(error);
    this.box.setState({ entries: upsertEntry(this.box.getSnapshot().entries, fromRow(data as DbWaitlistRow)) });
  }

  async update(id: string, changes: Partial<WaitlistEntry>): Promise<WaitlistEntry | undefined> {
    const patch: Record<string, unknown> = {};
    if ('status' in changes) patch.status = changes.status;
    if ('notifiedAt' in changes) {
      patch.notified_at = changes.notifiedAt ? new Date(changes.notifiedAt).toISOString() : null;
    }
    if (Object.keys(patch).length === 0) {
      return this.box.getSnapshot().entries.find((item) => item.id === id);
    }

    const { data, error } = await this.client
      .from('waitlist')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw toDomainError(error);
    const saved = fromRow(data as DbWaitlistRow);
    this.box.setState({ entries: upsertEntry(this.box.getSnapshot().entries, saved) });
    return saved;
  }
}
