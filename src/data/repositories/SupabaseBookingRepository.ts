import type { SupabaseClient } from '@supabase/supabase-js';

import type { BookingSession } from '../../domain/repositories';
import type { Booking } from '../../domain/types';
import { isExclusionViolation, toDomainError } from '../supabase/errors';
import { bookingFromRow, bookingPatchToRow, bookingToInsertRow, type DbBookingRow } from '../supabase/mappers';
import type { PersistedBookingsState } from './AsyncStorageBookingRepository';
import { ReactiveBox } from './reactiveBox';
import type { ManagedBookingRepository } from './types';

function upsertBooking(bookings: Booking[], incoming: Booking): Booking[] {
  const index = bookings.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [...bookings, incoming];
  return bookings.map((item, i) => (i === index ? incoming : item));
}

export class SupabaseBookingRepository implements ManagedBookingRepository {
  private readonly box = new ReactiveBox<PersistedBookingsState>({ session: null, bookings: [] });
  private readonly notificationIds = new Map<string, string>();

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedBookingsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedBookingsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedBookingsState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      const { data: sessionData } = await this.client.auth.getSession();
      const userId = sessionData.session?.user?.id ?? null;
      const session: BookingSession | null = userId ? { userId } : null;

      if (!session) {
        this.box.setState({ session: null, bookings: [] });
        return;
      }

      const { data, error } = await this.client
        .from('bookings')
        .select('*')
        .order('created_at', { ascending: true });

      if (error) throw toDomainError(error);

      const rows = (data ?? []) as DbBookingRow[];
      const bookings = rows.map((row) => bookingFromRow(row, this.notificationIds.get(row.id)));
      this.box.setState({ session, bookings });
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:bookings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, (payload) => {
        const current = this.box.getSnapshot();
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Partial<DbBookingRow> | null)?.id;
          if (!oldId) return;
          this.notificationIds.delete(oldId);
          this.box.setState({
            ...current,
            bookings: current.bookings.filter((item) => item.id !== oldId),
          });
          return;
        }
        const row = payload.new as DbBookingRow | null;
        if (!row?.id) return;
        const mapped = bookingFromRow(row, this.notificationIds.get(row.id));
        this.box.setState({
          ...current,
          bookings: upsertBooking(current.bookings, mapped),
        });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async getAll(): Promise<Booking[]> {
    return this.box.getSnapshot().bookings;
  }

  async findById(id: string): Promise<Booking | undefined> {
    return this.box.getSnapshot().bookings.find((item) => item.id === id);
  }

  async add(booking: Booking): Promise<void> {
    if (booking.notificationId) {
      this.notificationIds.set(booking.id, booking.notificationId);
    }

    const { data, error } = await this.client
      .from('bookings')
      .insert(bookingToInsertRow(booking))
      .select('*')
      .single();

    if (error) {
      if (isExclusionViolation(error)) {
        // Pull the latest slots so the UI immediately shows the conflicting booking.
        void this.refreshBookingsQuietly();
      }
      throw toDomainError(error);
    }

    const saved = bookingFromRow(data as DbBookingRow, booking.notificationId ?? this.notificationIds.get(booking.id));
    const current = this.box.getSnapshot();
    this.box.setState({ ...current, bookings: upsertBooking(current.bookings, saved) });
  }

  async update(id: string, changes: Partial<Booking>): Promise<Booking | undefined> {
    if ('notificationId' in changes) {
      if (changes.notificationId) this.notificationIds.set(id, changes.notificationId);
      else this.notificationIds.delete(id);
    }

    const dbPatch = bookingPatchToRow(changes);

    if (Object.keys(dbPatch).length === 0) {
      const current = this.box.getSnapshot();
      let updated: Booking | undefined;
      const bookings = current.bookings.map((item) => {
        if (item.id !== id) return item;
        updated = { ...item, ...changes };
        return updated;
      });
      if (!updated) return undefined;
      this.box.setState({ ...current, bookings });
      return updated;
    }

    const { data, error } = await this.client
      .from('bookings')
      .update(dbPatch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw toDomainError(error);

    const saved = bookingFromRow(data as DbBookingRow, this.notificationIds.get(id));
    const latest = this.box.getSnapshot();
    this.box.setState({ ...latest, bookings: upsertBooking(latest.bookings, saved) });
    return saved;
  }

  async saveAll(bookings: Booking[]): Promise<void> {
    const previousById = new Map(this.box.getSnapshot().bookings.map((item) => [item.id, item]));
    const changed = bookings.filter((next) => {
      const prev = previousById.get(next.id);
      return prev && (prev.status !== next.status || prev.checkedInAt !== next.checkedInAt);
    });

    for (const item of changed) {
      const { error } = await this.client
        .from('bookings')
        .update(bookingPatchToRow({ status: item.status, checkedInAt: item.checkedInAt }))
        .eq('id', item.id);
      if (error) throw toDomainError(error);
    }

    for (const item of bookings) {
      if (item.notificationId) this.notificationIds.set(item.id, item.notificationId);
      else this.notificationIds.delete(item.id);
    }

    const current = this.box.getSnapshot();
    this.box.setState({ ...current, bookings });
  }

  async getSession(): Promise<BookingSession | null> {
    return this.box.getSnapshot().session;
  }

  async setSession(session: BookingSession | null): Promise<void> {
    const current = this.box.getSnapshot();
    this.box.setState({ ...current, session });
  }

  private async refreshBookingsQuietly(): Promise<void> {
    try {
      const { data, error } = await this.client
        .from('bookings')
        .select('*')
        .order('created_at', { ascending: true });
      if (error || !data) return;
      const bookings = (data as DbBookingRow[]).map((row) =>
        bookingFromRow(row, this.notificationIds.get(row.id)),
      );
      const current = this.box.getSnapshot();
      this.box.setState({ ...current, bookings });
    } catch {
      // Best-effort refresh after conflict.
    }
  }
}
