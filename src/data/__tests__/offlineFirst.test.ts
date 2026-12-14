import { SyncOutboxUseCase } from '../../application/useCases/syncOutbox';
import { BookingConflictError } from '../../domain/errors';
import type { OutboxMutation } from '../../domain/outbox';
import type { ConnectivityService } from '../../domain/repositories';
import type { Booking } from '../../domain/types';
import { CachedPolicyRepository, CachedRoomRepository } from '../offline/CachedRepositories';
import { LocalOutboxRepository } from '../offline/LocalOutboxRepository';
import { OfflineBookingRepository } from '../offline/OfflineBookingRepository';
import type { LocalDatabase } from '../offline/types';
import type { PersistedBookingsState } from '../repositories/AsyncStorageBookingRepository';
import { ReactiveBox } from '../repositories/reactiveBox';
import type {
  ManagedBookingRepository,
  ManagedPolicyRepository,
  ManagedRoomRepository,
} from '../repositories/types';
import { DEFAULT_POLICY, SEED_ROOMS } from '../seed';

class MemoryLocalDatabase implements LocalDatabase {
  private readonly cache = new Map<string, string>();
  private readonly outbox = new Map<string, OutboxMutation>();

  async getCache<T>(key: string): Promise<T | null> {
    const raw = this.cache.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async setCache<T>(key: string, value: T): Promise<void> {
    this.cache.set(key, JSON.stringify(value));
  }

  async getOutboxMutations(): Promise<OutboxMutation[]> {
    return [...this.outbox.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  async upsertOutboxMutation(mutation: OutboxMutation): Promise<void> {
    this.outbox.set(mutation.id, mutation);
  }

  async deleteOutboxMutation(id: string): Promise<void> {
    this.outbox.delete(id);
  }
}

function createFakeRemoteBookings(failWithConflict = false) {
  const box = new ReactiveBox<PersistedBookingsState>({ session: { userId: 'u-1' }, bookings: [] });
  const repo: ManagedBookingRepository = {
    getSnapshot: () => box.getSnapshot(),
    hasHydrated: () => box.hasHydrated(),
    rehydrate: jest.fn(async () => {
      box.markHydrated();
    }),
    subscribe: (l) => box.subscribe(l),
    onFinishHydration: (l) => box.onFinishHydration(l),
    replaceSnapshot: async (next) => box.setState(next),
    getAll: async () => box.getSnapshot().bookings,
    findById: async (id) => box.getSnapshot().bookings.find((b) => b.id === id),
    add: jest.fn(async (booking: Booking) => {
      if (failWithConflict) throw new BookingConflictError('overlap');
      const cur = box.getSnapshot();
      box.setState({ ...cur, bookings: [...cur.bookings, booking] });
    }),
    update: jest.fn(async (id: string, changes: Partial<Booking>) => {
      const cur = box.getSnapshot();
      let updated: Booking | undefined;
      const bookings = cur.bookings.map((b) => {
        if (b.id !== id) return b;
        updated = { ...b, ...changes };
        return updated;
      });
      if (updated) box.setState({ ...cur, bookings });
      return updated;
    }),
    saveAll: async (bookings) => box.setState({ ...box.getSnapshot(), bookings }),
    getSession: async () => box.getSnapshot().session,
    setSession: async (session) => box.setState({ ...box.getSnapshot(), session }),
  };
  return { repo, box };
}

describe('Offline-first repositories (SQLite cache + Outbox)', () => {
  const booking: Booking = {
    id: 'b-air-1',
    code: 'AIR001',
    roomId: SEED_ROOMS[0].id,
    userId: 'u-1',
    dateKey: '2026-12-20',
    startMinutes: 450,
    endMinutes: 570,
    status: 'confirmed',
    createdAt: 1_000,
  };

  it('queues booking in Airplane Mode, keeps it visible across rehydrate, and syncs once back online', async () => {
    const db = new MemoryLocalDatabase();
    const outbox = new LocalOutboxRepository(db);
    const { repo: remote } = createFakeRemoteBookings(false);
    let online = false;
    const connectivity: ConnectivityService = {
      isOnline: async () => online,
      subscribe: () => () => undefined,
    };

    const offlineRepo = new OfflineBookingRepository(db, outbox, remote, connectivity);
    await offlineRepo.rehydrate();
    await offlineRepo.add(booking);

    expect((await offlineRepo.getAll()).map((b) => b.id)).toEqual(['b-air-1']);
    expect(await outbox.getAll()).toHaveLength(1);
    expect(remote.add).not.toHaveBeenCalled();

    // Restarting while still offline still shows cached booking & pending outbox entry.
    const restartedOutbox = new LocalOutboxRepository(db);
    const restartedRepo = new OfflineBookingRepository(db, restartedOutbox, remote, connectivity);
    await restartedRepo.rehydrate();
    expect((await restartedRepo.getAll()).map((b) => b.id)).toEqual(['b-air-1']);
    expect(await restartedOutbox.getAll()).toHaveLength(1);

    // Back online: SyncOutbox delivers to remote and empties outbox.
    online = true;
    const sync = new SyncOutboxUseCase({
      outbox: restartedOutbox,
      remoteBookings: remote,
      connectivity,
    });
    const summary = await sync.execute({ force: true });
    expect(summary.synced).toBe(1);
    expect(remote.add).toHaveBeenCalledWith(booking);
    expect(await restartedOutbox.getAll()).toEqual([]);
  });

  it('rolls back optimistic local booking when remote rejects offline booking for conflict', async () => {
    const db = new MemoryLocalDatabase();
    const outbox = new LocalOutboxRepository(db);
    const { repo: remote } = createFakeRemoteBookings(true);
    let online = false;
    const connectivity: ConnectivityService = {
      isOnline: async () => online,
      subscribe: () => () => undefined,
    };

    const offlineRepo = new OfflineBookingRepository(db, outbox, remote, connectivity);
    await offlineRepo.rehydrate();
    await offlineRepo.add(booking);
    expect(await offlineRepo.getAll()).toHaveLength(1);

    online = true;
    const sync = new SyncOutboxUseCase({
      outbox,
      remoteBookings: remote,
      connectivity,
      onConflict: (m) => offlineRepo.rollbackMutation(m),
    });
    const summary = await sync.execute({ force: true });
    expect(summary.conflicts).toBe(1);
    expect(await offlineRepo.getAll()).toEqual([]);
    expect((await outbox.getAll())[0].status).toBe('conflict');
  });

  it('serves cached rooms and policy when offline', async () => {
    const db = new MemoryLocalDatabase();
    let online = true;
    const connectivity: ConnectivityService = {
      isOnline: async () => online,
      subscribe: () => () => undefined,
    };

    const roomBox = new ReactiveBox({ rooms: [SEED_ROOMS[0]] });
    const remoteRooms: ManagedRoomRepository = {
      getSnapshot: () => roomBox.getSnapshot(),
      hasHydrated: () => true,
      rehydrate: async () => {
        roomBox.setState({ rooms: [SEED_ROOMS[0], SEED_ROOMS[1]] });
      },
      subscribe: (l) => roomBox.subscribe(l),
      onFinishHydration: (l) => roomBox.onFinishHydration(l),
      replaceSnapshot: async (next) => roomBox.setState(next),
      getAll: async () => roomBox.getSnapshot().rooms,
      findById: async (id) => roomBox.getSnapshot().rooms.find((r) => r.id === id),
      add: async () => undefined,
      update: async () => undefined,
      remove: async () => undefined,
    };

    const cachedRooms = new CachedRoomRepository(db, remoteRooms, connectivity);
    await cachedRooms.rehydrate();
    expect(await cachedRooms.getAll()).toHaveLength(2);

    // Go offline and instantiate a fresh CachedRoomRepository reading from SQLite cache.
    online = false;
    const freshRemoteRooms: ManagedRoomRepository = {
      ...remoteRooms,
      getSnapshot: () => ({ rooms: [] }),
      rehydrate: jest.fn(async () => undefined),
    };
    const offlineRooms = new CachedRoomRepository(db, freshRemoteRooms, connectivity);
    await offlineRooms.rehydrate();
    expect(await offlineRooms.getAll()).toHaveLength(2);
    expect(freshRemoteRooms.rehydrate).not.toHaveBeenCalled();

    const policyBox = new ReactiveBox({ policy: DEFAULT_POLICY });
    const remotePolicy: ManagedPolicyRepository = {
      getSnapshot: () => policyBox.getSnapshot(),
      hasHydrated: () => true,
      rehydrate: async () => {
        policyBox.setState({ policy: { ...DEFAULT_POLICY, maxBookingsPerDay: 6 } });
      },
      subscribe: (l) => policyBox.subscribe(l),
      onFinishHydration: (l) => policyBox.onFinishHydration(l),
      replaceSnapshot: async (next) => policyBox.setState(next),
      get: async () => policyBox.getSnapshot().policy,
      update: async (changes) => ({ ...policyBox.getSnapshot().policy, ...changes }),
    };

    online = true;
    const cachedPolicy = new CachedPolicyRepository(db, remotePolicy, connectivity);
    await cachedPolicy.rehydrate();
    expect((await cachedPolicy.get()).maxBookingsPerDay).toBe(6);
  });

  it('clears cached session cleanly on sign-out without restoring stale session from remote', async () => {
    const db = new MemoryLocalDatabase();
    const outbox = new LocalOutboxRepository(db);
    const { repo: remote } = createFakeRemoteBookings(false);
    const connectivity: ConnectivityService = {
      isOnline: async () => true,
      subscribe: () => () => undefined,
    };

    const offlineRepo = new OfflineBookingRepository(db, outbox, remote, connectivity);
    await offlineRepo.rehydrate();
    expect(await offlineRepo.getSession()).toEqual({ userId: 'u-1' });

    await offlineRepo.setSession(null);
    // Allow any async remote subscription callbacks to settle.
    await Promise.resolve();
    await Promise.resolve();
    expect(await offlineRepo.getSession()).toBeNull();
    expect(await remote.getSession()).toBeNull();
  });
});
