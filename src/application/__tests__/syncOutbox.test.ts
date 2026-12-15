import { AlreadySyncedError, BookingConflictError, PermissionDeniedError } from '../../domain/errors';
import { computeRetryBackoffMs, createOutboxId, type OutboxMutation } from '../../domain/outbox';
import type { ConnectivityService, OutboxRepository } from '../../domain/repositories';
import type { Booking } from '../../domain/types';
import { SyncOutboxUseCase } from '../useCases/syncOutbox';

class MemoryOutboxRepository implements OutboxRepository {
  items: OutboxMutation[] = [];

  async getAll(): Promise<OutboxMutation[]> {
    return [...this.items];
  }

  async enqueue(mutation: OutboxMutation): Promise<void> {
    if (this.items.some((item) => item.id === mutation.id)) return;
    this.items.push(mutation);
  }

  async update(id: string, changes: Partial<OutboxMutation>): Promise<OutboxMutation | undefined> {
    let updated: OutboxMutation | undefined;
    this.items = this.items.map((item) => {
      if (item.id !== id) return item;
      updated = { ...item, ...changes };
      return updated;
    });
    return updated;
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((item) => item.id !== id);
  }
}

const sampleBooking: Booking = {
  id: 'booking-offline-1',
  code: 'OFF001',
  roomId: 'room-1',
  userId: 'user-student',
  dateKey: '2026-12-20',
  startMinutes: 450,
  endMinutes: 570,
  status: 'confirmed',
  createdAt: 1_000,
};

function makeCreateMutation(createdAt = 1_000): OutboxMutation {
  return {
    id: createOutboxId('create_booking', sampleBooking.id),
    action: 'create_booking',
    bookingId: sampleBooking.id,
    payload: { booking: sampleBooking },
    status: 'pending',
    attempts: 0,
    createdAt,
    nextRetryAt: createdAt,
  };
}

describe('SyncOutboxUseCase', () => {
  it('stays deferred while offline and flushes when back online', async () => {
    const outbox = new MemoryOutboxRepository();
    await outbox.enqueue(makeCreateMutation(1_000));

    let online = false;
    const connectivity: ConnectivityService = {
      isOnline: async () => online,
      subscribe: () => () => undefined,
    };
    const remoteBookings = {
      add: jest.fn(async () => undefined),
      update: jest.fn(async () => undefined),
    };
    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings,
      connectivity,
      now: () => new Date(2_000),
    });

    const offlineResult = await useCase.execute();
    expect(offlineResult).toEqual({ synced: 0, conflicts: 0, failed: 0, deferred: 1, skippedOffline: true });
    expect(remoteBookings.add).not.toHaveBeenCalled();

    online = true;
    const onlineResult = await useCase.execute();
    expect(onlineResult).toEqual({ synced: 1, conflicts: 0, failed: 0, deferred: 0, skippedOffline: false });
    expect(remoteBookings.add).toHaveBeenCalledWith(sampleBooking);
    expect(await outbox.getAll()).toEqual([]);
  });

  it('handles idempotent double-send and AlreadySyncedError without duplicating bookings', async () => {
    const outbox = new MemoryOutboxRepository();
    const mutation = makeCreateMutation(1_000);
    await outbox.enqueue(mutation);
    await outbox.enqueue(mutation);
    expect(await outbox.getAll()).toHaveLength(1);

    const remoteBookings = {
      add: jest.fn(async () => {
        throw new AlreadySyncedError();
      }),
      update: jest.fn(async () => undefined),
    };
    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings,
      connectivity: { isOnline: async () => true, subscribe: () => () => undefined },
      now: () => new Date(2_000),
    });

    const result = await useCase.execute();
    expect(result.synced).toBe(1);
    expect(await outbox.getAll()).toEqual([]);
  });

  it('marks conflict and calls onConflict rollback when server rejects due to overlap (23P01)', async () => {
    const outbox = new MemoryOutboxRepository();
    await outbox.enqueue(makeCreateMutation(1_000));
    const onConflict = jest.fn();

    const remoteBookings = {
      add: jest.fn(async () => {
        throw new BookingConflictError('bookings_no_overlap');
      }),
      update: jest.fn(async () => undefined),
    };
    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings,
      connectivity: { isOnline: async () => true, subscribe: () => () => undefined },
      onConflict,
      now: () => new Date(2_000),
    });

    const result = await useCase.execute();
    expect(result.conflicts).toBe(1);
    expect(onConflict).toHaveBeenCalledTimes(1);
    const [remaining] = await outbox.getAll();
    expect(remaining.status).toBe('conflict');
  });

  it('marks failed when server rejects due to RLS permission denied', async () => {
    const outbox = new MemoryOutboxRepository();
    await outbox.enqueue({
      id: createOutboxId('check_in', 'b-1'),
      action: 'check_in',
      bookingId: 'b-1',
      payload: { status: 'checked_in', checkedInAt: 2_000 },
      status: 'pending',
      attempts: 0,
      createdAt: 1_000,
      nextRetryAt: 1_000,
    });
    const onPermissionDenied = jest.fn();

    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings: {
        add: jest.fn(async () => undefined),
        update: jest.fn(async () => {
          throw new PermissionDeniedError('rls');
        }),
      },
      connectivity: { isOnline: async () => true, subscribe: () => () => undefined },
      onPermissionDenied,
      now: () => new Date(2_000),
    });

    const result = await useCase.execute();
    expect(result.failed).toBe(1);
    expect(onPermissionDenied).toHaveBeenCalledTimes(1);
    expect((await outbox.getAll())[0].status).toBe('failed');
  });

  it('applies exponential backoff on transient failures and retries once window passes', async () => {
    const outbox = new MemoryOutboxRepository();
    await outbox.enqueue(makeCreateMutation(1_000));

    let currentMs = 2_000;
    let shouldFail = true;
    const remoteBookings = {
      add: jest.fn(async () => {
        if (shouldFail) throw new Error('temporary network drop');
      }),
      update: jest.fn(async () => undefined),
    };
    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings,
      connectivity: { isOnline: async () => true, subscribe: () => () => undefined },
      now: () => new Date(currentMs),
      backoffBaseMs: 1_000,
      backoffMaxMs: 10_000,
    });

    const first = await useCase.execute();
    expect(first.deferred).toBe(1);
    const [afterFirst] = await outbox.getAll();
    expect(afterFirst.attempts).toBe(1);
    expect(afterFirst.nextRetryAt).toBe(3_000);

    // Too early: skipped until backoff elapses.
    currentMs = 2_500;
    const early = await useCase.execute();
    expect(early.deferred).toBe(1);
    expect(remoteBookings.add).toHaveBeenCalledTimes(1);

    // After backoff elapses: retries and succeeds.
    shouldFail = false;
    currentMs = 3_000;
    const second = await useCase.execute();
    expect(second.synced).toBe(1);
    expect(await outbox.getAll()).toEqual([]);
    expect(computeRetryBackoffMs(3, 1_000, 10_000)).toBe(4_000);
  });

  it('defers dependent status updates when create_booking fails transiently and drops them on permanent conflict', async () => {
    const outbox = new MemoryOutboxRepository();
    await outbox.enqueue(makeCreateMutation(1_000));
    await outbox.enqueue({
      id: createOutboxId('cancel_booking', sampleBooking.id),
      action: 'cancel_booking',
      bookingId: sampleBooking.id,
      payload: { status: 'cancelled' },
      status: 'pending',
      attempts: 0,
      createdAt: 1_500,
      nextRetryAt: 1_500,
    });

    const remoteBookings = {
      add: jest.fn(async () => {
        throw new Error('temporary drop');
      }),
      update: jest.fn(async () => undefined),
    };
    const useCase = new SyncOutboxUseCase({
      outbox,
      remoteBookings,
      connectivity: { isOnline: async () => true, subscribe: () => () => undefined },
      now: () => new Date(2_000),
      backoffBaseMs: 1_000,
    });

    const transient = await useCase.execute();
    expect(transient.deferred).toBe(2);
    expect(remoteBookings.update).not.toHaveBeenCalled();

    remoteBookings.add.mockRejectedValueOnce(new BookingConflictError('overlap'));
    const permanent = await useCase.execute({ force: true });
    expect(permanent.conflicts).toBe(1);
    expect(remoteBookings.update).not.toHaveBeenCalled();
    expect((await outbox.getAll()).map((m) => [m.action, m.status])).toEqual([['create_booking', 'conflict']]);
  });
});
