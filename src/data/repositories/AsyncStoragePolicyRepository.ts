import type { PolicyRepository } from '../../domain/repositories';
import type { Policy } from '../../domain/types';
import {
  migratePersistedPolicy,
  POLICY_STORAGE_KEY,
  POLICY_STORAGE_VERSION,
  type PersistedPolicyState,
} from '../mappers/policyMapper';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import { DEFAULT_POLICY } from '../seed';

export class AsyncStoragePolicyRepository implements PolicyRepository {
  private readonly box: AsyncStorageBox<PersistedPolicyState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedPolicyState>({
      key: POLICY_STORAGE_KEY,
      version: POLICY_STORAGE_VERSION,
      initialState: () => ({ policy: DEFAULT_POLICY }),
      migrate: (persisted) => migratePersistedPolicy(persisted),
    });
  }

  getSnapshot(): PersistedPolicyState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedPolicyState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedPolicyState): Promise<void> {
    return this.box.setState(next);
  }

  async get(): Promise<Policy> {
    return this.box.getSnapshot().policy;
  }

  async update(changes: Partial<Policy>): Promise<Policy> {
    const next: Policy = { ...this.box.getSnapshot().policy, ...changes };
    await this.box.setState({ policy: next });
    return next;
  }
}
