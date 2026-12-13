import AsyncStorage from '@react-native-async-storage/async-storage';

/** Matches Zustand persist middleware's on-disk JSON envelope so existing AsyncStorage data stays compatible. */
export interface StorageEnvelope<T> {
  state: T;
  version: number;
}

export interface PersistedBoxOptions<T> {
  key: string;
  version: number;
  initialState: () => T;
  migrate?: (persistedState: unknown, persistedVersion: number) => T;
}

type Listener<T> = (state: T) => void;
type HydrationListener = () => void;

/**
 * In-memory snapshot backed by AsyncStorage using Zustand's `{ state, version }` format.
 * Repositories wrap this so domain interfaces stay storage-agnostic while preserving existing keys.
 */
export class AsyncStorageBox<T> {
  private state: T;
  private hydrated = false;
  private writeEpoch = 0;
  private persistChain: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<Listener<T>>();
  private readonly hydrationListeners = new Set<HydrationListener>();
  private readonly hydrationPromise: Promise<void>;

  constructor(private readonly options: PersistedBoxOptions<T>) {
    this.state = options.initialState();
    this.hydrationPromise = this.hydrate();
  }

  getSnapshot(): T {
    return this.state;
  }

  hasHydrated(): boolean {
    return this.hydrated;
  }

  whenHydrated(): Promise<void> {
    return this.hydrationPromise;
  }

  subscribe(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onFinishHydration(listener: HydrationListener): () => void {
    this.hydrationListeners.add(listener);
    return () => {
      this.hydrationListeners.delete(listener);
    };
  }

  /** Updates the in-memory snapshot immediately and notifies subscribers, then persists sequentially. */
  setState(next: T, persistToStorage = true): Promise<void> {
    this.writeEpoch += 1;
    this.state = next;
    this.emit();
    return persistToStorage ? this.enqueuePersist(next) : Promise.resolve();
  }

  async hydrate(): Promise<void> {
    const epochBeforeRead = this.writeEpoch;
    try {
      const raw = await AsyncStorage.getItem(this.options.key);
      // Do not clobber newer in-memory writes that occurred while awaiting storage I/O.
      if (raw !== null && this.writeEpoch === epochBeforeRead) {
        const parsed = JSON.parse(raw) as Partial<StorageEnvelope<T>>;
        if (parsed && typeof parsed === 'object' && 'state' in parsed && parsed.state !== undefined) {
          const persistedVersion = typeof parsed.version === 'number' ? parsed.version : 0;
          const next =
            persistedVersion !== this.options.version && this.options.migrate
              ? this.options.migrate(parsed.state, persistedVersion)
              : parsed.state;
          this.state = next;
          this.emit();
        }
      }
    } catch {
      // Ignore corrupt storage entries and keep the in-memory fallback.
    } finally {
      this.hydrated = true;
      for (const listener of this.hydrationListeners) listener();
    }
  }

  private enqueuePersist(snapshot: T): Promise<void> {
    const envelope: StorageEnvelope<T> = { state: snapshot, version: this.options.version };
    const serialized = JSON.stringify(envelope);
    const write = this.persistChain.then(() => AsyncStorage.setItem(this.options.key, serialized));
    this.persistChain = write.catch(() => undefined);
    return write;
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.state);
  }
}
