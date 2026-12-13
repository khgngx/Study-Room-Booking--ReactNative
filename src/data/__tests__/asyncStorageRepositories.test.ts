import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Booking } from '../../domain/types';
import { AsyncStorageBookingRepository, BOOKINGS_STORAGE_KEY } from '../repositories/AsyncStorageBookingRepository';
import { AsyncStoragePolicyRepository } from '../repositories/AsyncStoragePolicyRepository';
import { AsyncStorageRoomRepository } from '../repositories/AsyncStorageRoomRepository';
import { POLICY_STORAGE_KEY } from '../mappers/policyMapper';
import { ROOMS_STORAGE_KEY } from '../mappers/roomMapper';
import { DEFAULT_POLICY, SEED_ROOMS } from '../seed';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('AsyncStorage repositories compatibility', () => {
  it('hydrates and writes bookings & session under the existing vku-bookings key format', async () => {
    const savedBooking: Booking = {
      id: 'b-legacy',
      code: 'LEG001',
      roomId: 'room-1',
      userId: 'user-student',
      dateKey: '2026-10-13',
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed',
      createdAt: 1000,
    };
    await AsyncStorage.setItem(
      BOOKINGS_STORAGE_KEY,
      JSON.stringify({ state: { session: { userId: 'user-student' }, bookings: [savedBooking] }, version: 0 }),
    );

    const repo = new AsyncStorageBookingRepository();
    await repo.rehydrate();

    expect(await repo.getSession()).toEqual({ userId: 'user-student' });
    expect(await repo.getAll()).toEqual([savedBooking]);

    await repo.update('b-legacy', { status: 'checked_in', checkedInAt: 2000 });
    const raw = await AsyncStorage.getItem(BOOKINGS_STORAGE_KEY);
    expect(JSON.parse(raw ?? '{}')).toEqual({
      state: {
        session: { userId: 'user-student' },
        bookings: [{ ...savedBooking, status: 'checked_in', checkedInAt: 2000 }],
      },
      version: 0,
    });
  });

  it('migrates v0 rooms without code/description to v2', async () => {
    const legacyRoom = { ...SEED_ROOMS[0], code: undefined, description: undefined, name: 'A-101' };
    await AsyncStorage.setItem(ROOMS_STORAGE_KEY, JSON.stringify({ state: { rooms: [legacyRoom] }, version: 0 }));

    const repo = new AsyncStorageRoomRepository();
    await repo.rehydrate();

    const [migrated] = await repo.getAll();
    expect(migrated.code).toBe(SEED_ROOMS[0].code);
    expect(migrated.name).toBe(SEED_ROOMS[0].name);
    expect(migrated.description).toBe(SEED_ROOMS[0].description);
  });

  it('migrates v0 policy daily limit 2 to the current default', async () => {
    await AsyncStorage.setItem(
      POLICY_STORAGE_KEY,
      JSON.stringify({ state: { policy: { ...DEFAULT_POLICY, maxBookingsPerDay: 2 } }, version: 0 }),
    );

    const repo = new AsyncStoragePolicyRepository();
    await repo.rehydrate();

    expect((await repo.get()).maxBookingsPerDay).toBe(DEFAULT_POLICY.maxBookingsPerDay);
  });

  it('does not let an in-flight rehydrate overwrite a concurrent newer write', async () => {
    await AsyncStorage.setItem(
      POLICY_STORAGE_KEY,
      JSON.stringify({ state: { policy: { ...DEFAULT_POLICY, slotMinutes: 60 } }, version: 1 }),
    );
    const repo = new AsyncStoragePolicyRepository();
    await repo.rehydrate();

    let resolveRead!: (value: string | null) => void;
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveRead = resolve;
        }),
    );

    const rehydrating = repo.rehydrate();
    await repo.update({ slotMinutes: 90 });
    resolveRead(JSON.stringify({ state: { policy: { ...DEFAULT_POLICY, slotMinutes: 60 } }, version: 1 }));
    await rehydrating;

    expect((await repo.get()).slotMinutes).toBe(90);
    getItemSpy.mockRestore();
  });
});
