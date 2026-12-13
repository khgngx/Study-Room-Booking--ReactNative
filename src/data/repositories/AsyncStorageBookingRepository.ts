import type { BookingRepository, BookingSession } from '../../domain/repositories';
import type { Booking } from '../../domain/types';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import { buildSeedBookings } from '../seed';

export const BOOKINGS_STORAGE_KEY = 'vku-bookings';
export const BOOKINGS_STORAGE_VERSION = 0;

export interface PersistedBookingsState {
  session: BookingSession | null;
  bookings: Booking[];
}

export class AsyncStorageBookingRepository implements BookingRepository {
  private readonly box: AsyncStorageBox<PersistedBookingsState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedBookingsState>({
      key: BOOKINGS_STORAGE_KEY,
      version: BOOKINGS_STORAGE_VERSION,
      initialState: () => ({ session: null, bookings: buildSeedBookings(new Date()) }),
    });
  }

  getSnapshot(): PersistedBookingsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedBookingsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedBookingsState): Promise<void> {
    return this.box.setState(next);
  }

  async getAll(): Promise<Booking[]> {
    return this.box.getSnapshot().bookings;
  }

  async findById(id: string): Promise<Booking | undefined> {
    return this.box.getSnapshot().bookings.find((item) => item.id === id);
  }

  async add(booking: Booking): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ ...current, bookings: [...current.bookings, booking] });
  }

  async update(id: string, changes: Partial<Booking>): Promise<Booking | undefined> {
    const current = this.box.getSnapshot();
    let updated: Booking | undefined;
    const bookings = current.bookings.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.box.setState({ ...current, bookings });
    return updated;
  }

  async saveAll(bookings: Booking[]): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ ...current, bookings });
  }

  async getSession(): Promise<BookingSession | null> {
    return this.box.getSnapshot().session;
  }

  async setSession(session: BookingSession | null): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ ...current, session });
  }
}
