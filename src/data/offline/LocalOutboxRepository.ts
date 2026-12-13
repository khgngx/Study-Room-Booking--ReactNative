import type { OutboxMutation } from '../../domain/outbox';
import type { OutboxRepository } from '../../domain/repositories';
import { ReactiveBox } from '../repositories/reactiveBox';
import type { LocalDatabase } from './types';

export interface OutboxSnapshot {
  mutations: OutboxMutation[];
}

export class LocalOutboxRepository implements OutboxRepository {
  private readonly box = new ReactiveBox<OutboxSnapshot>({ mutations: [] });

  constructor(private readonly db: LocalDatabase) {}

  getSnapshot(): OutboxSnapshot {
    return this.box.getSnapshot();
  }

  subscribe(listener: (snapshot: OutboxSnapshot) => void): () => void {
    return this.box.subscribe(listener);
  }

  async rehydrate(): Promise<void> {
    try {
      const mutations = await this.db.getOutboxMutations();
      this.box.setState({ mutations });
    } finally {
      this.box.markHydrated();
    }
  }

  async getAll(): Promise<OutboxMutation[]> {
    return this.box.getSnapshot().mutations;
  }

  async enqueue(mutation: OutboxMutation): Promise<void> {
    const current = this.box.getSnapshot().mutations;
    // Idempotent enqueue: ignore duplicate operation IDs that are already pending.
    if (current.some((item) => item.id === mutation.id)) return;
    await this.db.upsertOutboxMutation(mutation);
    const next = [...current, mutation].sort((a, b) => a.createdAt - b.createdAt);
    this.box.setState({ mutations: next });
  }

  async update(id: string, changes: Partial<OutboxMutation>): Promise<OutboxMutation | undefined> {
    const current = this.box.getSnapshot().mutations;
    let updated: OutboxMutation | undefined;
    const next = current.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.db.upsertOutboxMutation(updated);
    this.box.setState({ mutations: next });
    return updated;
  }

  async remove(id: string): Promise<void> {
    await this.db.deleteOutboxMutation(id);
    const next = this.box.getSnapshot().mutations.filter((item) => item.id !== id);
    this.box.setState({ mutations: next });
  }
}
