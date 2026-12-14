import {
  createOutboxId,
  type CreateBookingOutboxPayload,
  type OutboxAction,
  type OutboxMutation,
  type UpdateBookingStatusOutboxPayload,
} from '../../domain/outbox';
import type { BookingSession, ConnectivityService } from '../../domain/repositories';
import type { Booking, BookingStatus } from '../../domain/types';
import type { PersistedBookingsState } from '../repositories/AsyncStorageBookingRepository';
import { ReactiveBox } from '../repositories/reactiveBox';
import type { ManagedBookingRepository } from '../repositories/types';
import type { LocalOutboxRepository } from './LocalOutboxRepository';
import type { LocalDatabase } from './types';

const CACHE_KEY_BOOKINGS = 'bookings:snapshot';
const REMOTE_REHYDRATE_TIMEOUT_MS = 4_000;

function withTimeout(promise: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.then(() => true),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function upsertBooking(bookings: Booking[], incoming: Booking): Booking[] {
  const index = bookings.findIndex((item) => item.id === incoming.id);
  if (index === -1) return [...bookings, incoming];
  return bookings.map((item, i) => (i === index ? incoming : item));
}

function actionForStatus(status: BookingStatus): OutboxAction | null {
  if (status === 'cancelled') return 'cancel_booking';
  if (status === 'checked_in') return 'check_in';
  if (status === 'no_show') return 'mark_no_show';
  return null;
}

/** Applies pending local outbox mutations on top of a remote bookings list so optimistic edits stay visible. */
export function overlayPendingMutations(remoteBookings: Booking[], mutations: OutboxMutation[]): Booking[] {
  let merged = [...remoteBookings];
  const active = mutations
    .filter((m) => m.status === 'pending' || m.status === 'syncing')
    .sort((a, b) => a.createdAt - b.createdAt);

  for (const mutation of active) {
    if (mutation.action === 'create_booking') {
      const { booking } = mutation.payload as CreateBookingOutboxPayload;
      if (!merged.some((item) => item.id === booking.id)) {
        merged = [...merged, booking];
      }
      continue;
    }

    const patch = mutation.payload as UpdateBookingStatusOutboxPayload;
    merged = merged.map((item) =>
      item.id === mutation.bookingId
        ? { ...item, status: patch.status, checkedInAt: patch.checkedInAt ?? item.checkedInAt }
        : item,
    );
  }

  return merged;
}

export class OfflineBookingRepository implements ManagedBookingRepository {
  private readonly box = new ReactiveBox<PersistedBookingsState>({ session: null, bookings: [] });
  private onMutationQueued?: () => void;

  constructor(
    private readonly db: LocalDatabase,
    private readonly outbox: LocalOutboxRepository,
    private readonly remote: ManagedBookingRepository,
    private readonly connectivity: ConnectivityService,
  ) {
    this.remote.subscribe((remoteSnapshot) => {
      void this.applyRemoteSnapshot(remoteSnapshot);
    });
  }

  setOnMutationQueued(callback: () => void): void {
    this.onMutationQueued = callback;
  }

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
    await this.db.setCache(CACHE_KEY_BOOKINGS, next);
  }

  async rehydrate(): Promise<void> {
    try {
      await this.outbox.rehydrate();
      const cached = await this.db.getCache<PersistedBookingsState>(CACHE_KEY_BOOKINGS);
      if (cached) {
        const merged = overlayPendingMutations(cached.bookings, await this.outbox.getAll());
        this.box.setState({ session: cached.session, bookings: merged });
      }

      const online = await this.connectivity.isOnline();
      if (online) {
        try {
          const completed = await withTimeout(this.remote.rehydrate(), REMOTE_REHYDRATE_TIMEOUT_MS);
          if (completed) {
            await this.applyRemoteSnapshot(this.remote.getSnapshot());
          }
        } catch {
          // Stay on local SQLite cache when network fails mid-hydration.
        }
      }
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    return this.remote.startRealtime?.() ?? (() => undefined);
  }

  async getAll(): Promise<Booking[]> {
    return this.box.getSnapshot().bookings;
  }

  async findById(id: string): Promise<Booking | undefined> {
    return this.box.getSnapshot().bookings.find((item) => item.id === id);
  }

  async add(booking: Booking): Promise<void> {
    const current = this.box.getSnapshot();
    const next: PersistedBookingsState = {
      ...current,
      bookings: upsertBooking(current.bookings, booking),
    };
    await this.replaceSnapshot(next);

    const nowMs = Date.now();
    await this.outbox.enqueue({
      id: createOutboxId('create_booking', booking.id),
      action: 'create_booking',
      bookingId: booking.id,
      payload: { booking },
      status: 'pending',
      attempts: 0,
      createdAt: nowMs,
      nextRetryAt: nowMs,
    });
    this.onMutationQueued?.();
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

    await this.replaceSnapshot({ ...current, bookings });

    const action = changes.status ? actionForStatus(changes.status) : null;
    if (action && changes.status) {
      const nowMs = Date.now();
      await this.outbox.enqueue({
        id: createOutboxId(action, id),
        action,
        bookingId: id,
        payload: { status: changes.status, checkedInAt: changes.checkedInAt },
        status: 'pending',
        attempts: 0,
        createdAt: nowMs,
        nextRetryAt: nowMs,
      });
      this.onMutationQueued?.();
    } else if (await this.connectivity.isOnline()) {
      await this.remote.update(id, changes).catch(() => undefined);
    }

    return updated;
  }

  async saveAll(bookings: Booking[]): Promise<void> {
    const prevById = new Map(this.box.getSnapshot().bookings.map((item) => [item.id, item]));
    await this.replaceSnapshot({ ...this.box.getSnapshot(), bookings });

    const nowMs = Date.now();
    let queuedAny = false;
    for (const next of bookings) {
      const prev = prevById.get(next.id);
      if (!prev || prev.status === next.status) continue;
      const action = actionForStatus(next.status);
      if (!action) continue;
      await this.outbox.enqueue({
        id: createOutboxId(action, next.id),
        action,
        bookingId: next.id,
        payload: { status: next.status, checkedInAt: next.checkedInAt },
        status: 'pending',
        attempts: 0,
        createdAt: nowMs,
        nextRetryAt: nowMs,
      });
      queuedAny = true;
    }

    if (queuedAny) this.onMutationQueued?.();
  }

  async getSession(): Promise<BookingSession | null> {
    return this.box.getSnapshot().session;
  }

  async setSession(session: BookingSession | null): Promise<void> {
    const current = this.box.getSnapshot();
    this.box.setState({ ...current, session });
    await this.remote.setSession(session);
    await this.db.setCache(CACHE_KEY_BOOKINGS, this.box.getSnapshot());
  }

  /** Reverts an optimistic local booking when the server rejects a queued mutation (conflict / RLS). */
  async rollbackMutation(mutation: OutboxMutation): Promise<void> {
    const current = this.box.getSnapshot();
    if (mutation.action === 'create_booking') {
      const bookings = current.bookings.filter((item) => item.id !== mutation.bookingId);
      await this.replaceSnapshot({ ...current, bookings });
    }
    if (await this.connectivity.isOnline()) {
      await this.remote.rehydrate().catch(() => undefined);
      await this.applyRemoteSnapshot(this.remote.getSnapshot());
    }
  }

  private async applyRemoteSnapshot(remoteSnapshot: PersistedBookingsState): Promise<void> {
    const mutations = await this.outbox.getAll();
    const mergedBookings = overlayPendingMutations(remoteSnapshot.bookings, mutations);
    const next: PersistedBookingsState = {
      session: remoteSnapshot.session,
      bookings: mergedBookings,
    };
    this.box.setState(next);
    await this.db.setCache(CACHE_KEY_BOOKINGS, next);
  }
}
