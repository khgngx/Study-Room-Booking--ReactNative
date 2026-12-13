/** Lightweight in-memory reactive state container shared by Supabase-backed repositories. */
export class ReactiveBox<T> {
  private snapshot: T;
  private hydrated = false;
  private readonly listeners = new Set<(state: T) => void>();
  private readonly hydrationListeners = new Set<() => void>();

  constructor(initial: T) {
    this.snapshot = initial;
  }

  getSnapshot(): T {
    return this.snapshot;
  }

  hasHydrated(): boolean {
    return this.hydrated;
  }

  markHydrated(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    this.hydrationListeners.forEach((listener) => listener());
  }

  setState(next: T): void {
    this.snapshot = next;
    this.listeners.forEach((listener) => listener(next));
  }

  subscribe(listener: (state: T) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onFinishHydration(listener: () => void): () => void {
    if (this.hydrated) {
      listener();
      return () => undefined;
    }
    this.hydrationListeners.add(listener);
    return () => {
      this.hydrationListeners.delete(listener);
    };
  }
}
