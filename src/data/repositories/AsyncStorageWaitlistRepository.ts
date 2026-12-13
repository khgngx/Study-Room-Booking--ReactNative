import type { WaitlistEntry } from '../../domain/types';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import type { ManagedWaitlistRepository } from './types';

export const WAITLIST_STORAGE_KEY = 'vku-waitlist';
export const WAITLIST_STORAGE_VERSION = 0;

export interface PersistedWaitlistState {
  entries: WaitlistEntry[];
}

export class AsyncStorageWaitlistRepository implements ManagedWaitlistRepository {
  private readonly box: AsyncStorageBox<PersistedWaitlistState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedWaitlistState>({
      key: WAITLIST_STORAGE_KEY,
      version: WAITLIST_STORAGE_VERSION,
      initialState: () => ({ entries: [] }),
    });
  }

  getSnapshot(): PersistedWaitlistState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedWaitlistState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedWaitlistState): Promise<void> {
    return this.box.setState(next);
  }

  async getAll(): Promise<WaitlistEntry[]> {
    return this.box.getSnapshot().entries;
  }

  async add(entry: WaitlistEntry): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ entries: [...current.entries, entry] });
  }

  async update(id: string, changes: Partial<WaitlistEntry>): Promise<WaitlistEntry | undefined> {
    const current = this.box.getSnapshot();
    let updated: WaitlistEntry | undefined;
    const entries = current.entries.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.box.setState({ entries });
    return updated;
  }
}
