import type { SupabaseClient } from '@supabase/supabase-js';

import type { Policy } from '../../domain/types';
import type { PersistedPolicyState } from '../mappers/policyMapper';
import { DEFAULT_POLICY } from '../seed';
import { toDomainError } from '../supabase/errors';
import { policyFromRow, policyToUpsertRow, type DbPolicyRow } from '../supabase/mappers';
import { ReactiveBox } from './reactiveBox';
import type { ManagedPolicyRepository } from './types';

export class SupabasePolicyRepository implements ManagedPolicyRepository {
  private readonly box = new ReactiveBox<PersistedPolicyState>({ policy: DEFAULT_POLICY });

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedPolicyState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedPolicyState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedPolicyState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      const { data: sessionData } = await this.client.auth.getSession();
      if (!sessionData.session) {
        this.box.setState({ policy: DEFAULT_POLICY });
        return;
      }

      const { data, error } = await this.client.from('policy').select('*').eq('id', 1).maybeSingle();
      if (error) throw toDomainError(error);
      this.box.setState({ policy: data ? policyFromRow(data as DbPolicyRow) : DEFAULT_POLICY });
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:policy')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'policy' }, (payload) => {
        const row = payload.new as DbPolicyRow | null;
        if (!row) return;
        this.box.setState({ policy: policyFromRow(row) });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async get(): Promise<Policy> {
    return this.box.getSnapshot().policy;
  }

  async update(changes: Partial<Policy>): Promise<Policy> {
    const next: Policy = { ...this.box.getSnapshot().policy, ...changes };
    const { data, error } = await this.client
      .from('policy')
      .upsert(policyToUpsertRow(next))
      .select('*')
      .single();

    if (error) throw toDomainError(error);

    const saved = policyFromRow(data as DbPolicyRow);
    this.box.setState({ policy: saved });
    return saved;
  }
}
