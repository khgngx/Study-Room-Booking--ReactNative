import type { SupabaseClient } from '@supabase/supabase-js';

import { CreateBookingUseCase } from '../../application/useCases/createBooking';
import { BookingConflictError, PermissionDeniedError } from '../../domain/errors';
import type { ReminderService } from '../../domain/repositories';
import { addDays, toDateKey } from '../../domain/time';
import type { Booking, Policy, Room, User } from '../../domain/types';
import { SupabaseBookingRepository } from '../repositories/SupabaseBookingRepository';
import { SupabasePolicyRepository } from '../repositories/SupabasePolicyRepository';
import { SupabaseRoomRepository } from '../repositories/SupabaseRoomRepository';
import { SupabaseUserRepository } from '../repositories/SupabaseUserRepository';
import { DEFAULT_POLICY, SEED_ROOMS } from '../seed';
import { SupabaseAuthService } from '../services/SupabaseAuthService';
import { parseSupabaseStorageUrl, SupabaseStorageService } from '../services/SupabaseStorageService';
import { PG_EXCLUSION_VIOLATION, PG_INSUFFICIENT_PRIVILEGE } from '../supabase/errors';
import { bookingToInsertRow, roomToInsertRow, type DbBookingRow, type DbProfileRow, type DbRoomRow } from '../supabase/mappers';

type RealtimeCallback = (payload: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new?: unknown; old?: unknown }) => void;

interface FakeState {
  sessionUserId: string | null;
  insertErrorByTable: Record<string, { code: string; message: string } | null>;
  updateErrorByTable: Record<string, { code: string; message: string } | null>;
  deleteErrorByTable: Record<string, { code: string; message: string } | null>;
  storageUploadError: { code: string; message: string } | null;
  bookings: DbBookingRow[];
  rooms: DbRoomRow[];
  profiles: DbProfileRow[];
  policy: Policy;
  realtimeHandlers: Record<string, RealtimeCallback>;
  removedChannels: string[];
  uploadedFiles: { bucket: string; path: string; contentType?: string }[];
  removedFiles: { bucket: string; paths: string[] }[];
}

function createFakeSupabase(overrides: Partial<FakeState> = {}) {
  const state: FakeState = {
    sessionUserId: '11111111-1111-1111-1111-111111111111',
    insertErrorByTable: {},
    updateErrorByTable: {},
    deleteErrorByTable: {},
    storageUploadError: null,
    bookings: [],
    rooms: [roomToInsertRow(SEED_ROOMS[0])],
    profiles: [
      {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'Nguyễn Văn An',
        email: 'sv@vku.udn.vn',
        role: 'student',
        presence: 'online',
        student_id: '23IT001',
        avatar_url: null,
        assigned_buildings: [],
      },
    ],
    policy: DEFAULT_POLICY,
    realtimeHandlers: {},
    removedChannels: [],
    uploadedFiles: [],
    removedFiles: [],
    ...overrides,
  };

  let authListener: ((event: string, session: { user: { id: string } } | null) => void) | null = null;

  const client = {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: state.sessionUserId ? { user: { id: state.sessionUserId } } : null },
        error: null,
      })),
      signInWithPassword: jest.fn(async ({ email, password }: { email: string; password: string }) => {
        const match = state.profiles.find((p) => p.email === email);
        if (!match || password !== 'secret123') {
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        }
        state.sessionUserId = match.id;
        return { data: { user: { id: match.id, email: match.email, user_metadata: {} }, session: { user: { id: match.id } } }, error: null };
      }),
      signUp: jest.fn(async ({ email, options }: { email: string; password: string; options?: { data?: Record<string, unknown> } }) => {
        if (state.profiles.some((p) => p.email === email)) {
          return { data: { user: { id: 'dup', email, identities: [] }, session: null }, error: null };
        }
        const id = '99999999-9999-9999-9999-999999999999';
        const profile: DbProfileRow = {
          id,
          name: String(options?.data?.name ?? 'Student'),
          email,
          role: 'student',
          presence: 'online',
          student_id: (options?.data?.student_id as string | null) ?? null,
          avatar_url: null,
          assigned_buildings: [],
        };
        state.profiles.push(profile);
        state.sessionUserId = id;
        return { data: { user: { id, email, identities: [{ id: '1' }], user_metadata: options?.data ?? {} }, session: { user: { id } } }, error: null };
      }),
      signOut: jest.fn(async () => {
        state.sessionUserId = null;
        return { error: null };
      }),
      onAuthStateChange: jest.fn((cb: (event: string, session: { user: { id: string } } | null) => void) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: jest.fn() } } };
      }),
    },
    from: jest.fn((table: string) => ({
      select: jest.fn(() => {
        const makeResult = () => {
          if (table === 'bookings') return { data: state.bookings, error: null };
          if (table === 'rooms') return { data: state.rooms, error: null };
          if (table === 'profiles') return { data: state.profiles, error: null };
          return { data: [], error: null };
        };
        const chain: Record<string, unknown> = {
          eq: jest.fn((col: string, val: unknown) => ({
            maybeSingle: jest.fn(async () => {
              if (table === 'policy') {
                return {
                  data: {
                    id: 1,
                    opening_windows: state.policy.openingWindows,
                    slot_minutes: state.policy.slotMinutes,
                    max_bookings_per_day: state.policy.maxBookingsPerDay,
                    reminder_minutes: state.policy.reminderMinutes,
                  },
                  error: null,
                };
              }
              if (table === 'profiles') {
                const found = state.profiles.find((p) => (col === 'id' ? p.id === val : p.email === val)) ?? null;
                return { data: found, error: null };
              }
              return { data: null, error: null };
            }),
          })),
          then: (resolve: (value: unknown) => void) => resolve(makeResult()),
        };
        chain.order = jest.fn(() => chain);
        return chain;
      }),
      insert: jest.fn((row: unknown) => ({
        select: jest.fn(() => ({
          single: jest.fn(async () => {
            const err = state.insertErrorByTable[table];
            if (err) return { data: null, error: err };
            if (table === 'bookings') state.bookings.push(row as DbBookingRow);
            if (table === 'rooms') state.rooms.push(row as DbRoomRow);
            return { data: row, error: null };
          }),
        })),
      })),
      update: jest.fn((patch: Record<string, unknown>) => ({
        eq: jest.fn((_col: string, id: string) => ({
          select: jest.fn(() => ({
            single: jest.fn(async () => {
              const err = state.updateErrorByTable[table];
              if (err) return { data: null, error: err };
              if (table === 'bookings') {
                const idx = state.bookings.findIndex((b) => b.id === id);
                state.bookings[idx] = { ...state.bookings[idx], ...patch } as DbBookingRow;
                return { data: state.bookings[idx], error: null };
              }
              if (table === 'rooms') {
                const idx = state.rooms.findIndex((r) => r.id === id);
                state.rooms[idx] = { ...state.rooms[idx], ...patch } as DbRoomRow;
                return { data: state.rooms[idx], error: null };
              }
              if (table === 'profiles') {
                const idx = state.profiles.findIndex((p) => p.id === id);
                state.profiles[idx] = { ...state.profiles[idx], ...patch } as DbProfileRow;
                return { data: state.profiles[idx], error: null };
              }
              return { data: null, error: null };
            }),
          })),
          then: (resolve: (value: unknown) => void) => {
            const err = state.updateErrorByTable[table];
            resolve({ error: err ?? null });
          },
        })),
      })),
      upsert: jest.fn((row: Record<string, unknown>) => ({
        select: jest.fn(() => ({
          single: jest.fn(async () => {
            const err = state.updateErrorByTable[table];
            if (err) return { data: null, error: err };
            return { data: row, error: null };
          }),
        })),
      })),
      delete: jest.fn(() => ({
        eq: jest.fn(async (_col: string, id: string) => {
          const err = state.deleteErrorByTable[table];
          if (err) return { error: err };
          if (table === 'rooms') state.rooms = state.rooms.filter((r) => r.id !== id);
          return { error: null };
        }),
      })),
    })),
    channel: jest.fn((name: string) => {
      const channelObj: Record<string, unknown> = { name };
      channelObj.on = jest.fn((_event: string, filter: { table: string }, cb: RealtimeCallback) => {
        state.realtimeHandlers[filter.table] = cb;
        return channelObj;
      });
      channelObj.subscribe = jest.fn(() => channelObj);
      return channelObj;
    }),
    removeChannel: jest.fn(async (channel: { name: string }) => {
      state.removedChannels.push(channel.name);
      return 'ok';
    }),
    storage: {
      from: jest.fn((bucket: string) => ({
        upload: jest.fn(async (path: string, _body: ArrayBuffer, opts?: { contentType?: string }) => {
          if (state.storageUploadError) return { data: null, error: state.storageUploadError };
          state.uploadedFiles.push({ bucket, path, contentType: opts?.contentType });
          return { data: { path }, error: null };
        }),
        getPublicUrl: jest.fn((path: string) => ({
          data: { publicUrl: `https://demo.supabase.co/storage/v1/object/public/${bucket}/${path}` },
        })),
        remove: jest.fn(async (paths: string[]) => {
          state.removedFiles.push({ bucket, paths });
          return { data: [], error: null };
        }),
      })),
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    state,
    emitAuth: (userId: string | null) => authListener?.('SIGNED_IN', userId ? { user: { id: userId } } : null),
  };
}

describe('Supabase repositories, conflict handling, RLS errors, and Realtime', () => {
  const now = new Date(2026, 11, 14, 7, 0);
  const tomorrow = toDateKey(addDays(now, 1));
  const reminderStub: ReminderService = {
    scheduleCheckInReminder: jest.fn(async () => 'notif-1'),
    cancelReminder: jest.fn(async () => undefined),
  };

  it('returns booked when CreateBookingUseCase hits DB btree_gist overlap (23P01)', async () => {
    const { client, state } = createFakeSupabase({
      insertErrorByTable: { bookings: { code: PG_EXCLUSION_VIOLATION, message: 'bookings_no_overlap' } },
    });
    const bookings = new SupabaseBookingRepository(client);
    const rooms = new SupabaseRoomRepository(client);
    const users = new SupabaseUserRepository(client);
    const policies = new SupabasePolicyRepository(client);
    await Promise.all([bookings.rehydrate(), rooms.rehydrate(), users.rehydrate(), policies.rehydrate()]);

    const useCase = new CreateBookingUseCase({
      bookings,
      rooms,
      users,
      policies,
      reminders: reminderStub,
      now: () => now,
    });

    const result = await useCase.execute({
      userId: state.sessionUserId,
      roomId: SEED_ROOMS[0].id,
      dateKey: tomorrow,
      slot: { startMinutes: 450, endMinutes: 570 },
    });

    expect(result).toEqual({ ok: false, reason: 'booked' });
  });

  it('returns forbidden when RLS rejects a booking insert (42501)', async () => {
    const { client, state } = createFakeSupabase({
      insertErrorByTable: { bookings: { code: PG_INSUFFICIENT_PRIVILEGE, message: 'new row violates row-level security policy' } },
    });
    const bookings = new SupabaseBookingRepository(client);
    const rooms = new SupabaseRoomRepository(client);
    const users = new SupabaseUserRepository(client);
    const policies = new SupabasePolicyRepository(client);
    await Promise.all([bookings.rehydrate(), rooms.rehydrate(), users.rehydrate(), policies.rehydrate()]);

    const useCase = new CreateBookingUseCase({
      bookings,
      rooms,
      users,
      policies,
      reminders: reminderStub,
      now: () => now,
    });

    const result = await useCase.execute({
      userId: state.sessionUserId,
      roomId: SEED_ROOMS[0].id,
      dateKey: tomorrow,
      slot: { startMinutes: 450, endMinutes: 570 },
    });

    expect(result).toEqual({ ok: false, reason: 'forbidden' });
  });

  it('throws BookingConflictError directly from SupabaseBookingRepository on 23P01', async () => {
    const { client } = createFakeSupabase({
      insertErrorByTable: { bookings: { code: PG_EXCLUSION_VIOLATION, message: 'overlap' } },
    });
    const bookings = new SupabaseBookingRepository(client);
    const sample: Booking = {
      id: 'b-conflict',
      code: 'CON001',
      roomId: SEED_ROOMS[0].id,
      userId: '11111111-1111-1111-1111-111111111111',
      dateKey: tomorrow,
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed',
      createdAt: now.getTime(),
    };
    await expect(bookings.add(sample)).rejects.toBeInstanceOf(BookingConflictError);
  });

  it('syncs bookings in real time across devices and cleans up channels on unsubscribe', async () => {
    const { client, state } = createFakeSupabase();
    const bookings = new SupabaseBookingRepository(client);
    await bookings.rehydrate();

    const stop = bookings.startRealtime();
    const incoming: Booking = {
      id: 'b-live-1',
      code: 'LIVE01',
      roomId: SEED_ROOMS[0].id,
      userId: '22222222-2222-2222-2222-222222222222',
      dateKey: tomorrow,
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed',
      createdAt: now.getTime(),
    };

    state.realtimeHandlers.bookings({ eventType: 'INSERT', new: bookingToInsertRow(incoming) });
    expect((await bookings.getAll()).map((b) => b.id)).toEqual(['b-live-1']);

    await bookings.update('b-live-1', { notificationId: 'local-n1' });
    state.realtimeHandlers.bookings({
      eventType: 'UPDATE',
      new: bookingToInsertRow({ ...incoming, status: 'checked_in' }),
    });
    const updated = await bookings.findById('b-live-1');
    expect(updated?.status).toBe('checked_in');
    expect(updated?.notificationId).toBe('local-n1');

    state.realtimeHandlers.bookings({ eventType: 'DELETE', old: { id: 'b-live-1' } });
    expect(await bookings.getAll()).toEqual([]);

    stop();
    expect(state.removedChannels).toContain('public:bookings');
  });

  it('preserves concurrent realtime bookings during SupabaseBookingRepository.update', async () => {
    const first: Booking = {
      id: 'b-1',
      code: 'CONC01',
      roomId: SEED_ROOMS[0].id,
      userId: '11111111-1111-1111-1111-111111111111',
      dateKey: tomorrow,
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed',
      createdAt: now.getTime(),
    };
    const concurrent: Booking = {
      id: 'b-2',
      code: 'CONC02',
      roomId: SEED_ROOMS[0].id,
      userId: '22222222-2222-2222-2222-222222222222',
      dateKey: tomorrow,
      startMinutes: 570,
      endMinutes: 690,
      status: 'confirmed',
      createdAt: now.getTime() + 1,
    };

    const { client, state } = createFakeSupabase({ bookings: [bookingToInsertRow(first)] });
    const bookings = new SupabaseBookingRepository(client);
    await bookings.rehydrate();
    const stop = bookings.startRealtime();

    let resolveUpdate!: (res: { data: DbBookingRow; error: null }) => void;
    const origFrom = client.from as jest.Mock;
    origFrom.mockImplementationOnce(() => ({
      update: () => ({
        eq: () => ({
          select: () => ({
            single: () =>
              new Promise((resolve) => {
                resolveUpdate = resolve;
              }),
          }),
        }),
      }),
    }));

    const updatePromise = bookings.update('b-1', { status: 'cancelled' });
    // Another booking arrives via Realtime while the update request is still in flight.
    state.realtimeHandlers.bookings({ eventType: 'INSERT', new: bookingToInsertRow(concurrent) });
    resolveUpdate({ data: bookingToInsertRow({ ...first, status: 'cancelled' }), error: null });
    await updatePromise;

    const all = await bookings.getAll();
    expect(all.map((item) => item.id).sort()).toEqual(['b-1', 'b-2']);
    expect(all.find((item) => item.id === 'b-1')?.status).toBe('cancelled');
    stop();
  });

  it('throws PermissionDeniedError when RLS rejects room or policy writes', async () => {
    const { client } = createFakeSupabase({
      insertErrorByTable: { rooms: { code: PG_INSUFFICIENT_PRIVILEGE, message: 'denied' } },
      updateErrorByTable: { policy: { code: PG_INSUFFICIENT_PRIVILEGE, message: 'denied' } },
    });
    const rooms = new SupabaseRoomRepository(client);
    const policies = new SupabasePolicyRepository(client);

    const room: Room = { ...SEED_ROOMS[0], id: 'room-new', code: 'Z-999' };
    await expect(rooms.add(room)).rejects.toBeInstanceOf(PermissionDeniedError);
    await expect(policies.update({ maxBookingsPerDay: 9 })).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});

describe('SupabaseAuthService & SupabaseStorageService', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('signs in, rejects bad passwords, registers students, and rejects duplicate emails', async () => {
    const { client, emitAuth } = createFakeSupabase();
    const users = new SupabaseUserRepository(client);
    const auth = new SupabaseAuthService(client, users);

    const bad = await auth.signInWithPassword('sv@vku.udn.vn', 'wrong');
    expect(bad).toMatchObject({ ok: false, reason: 'invalid_credentials' });

    const ok = await auth.signInWithPassword('sv@vku.udn.vn', 'secret123');
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.user.role).toBe('student');

    const dup = await auth.signUpStudent({ name: 'Dup', email: 'sv@vku.udn.vn', password: 'password123' });
    expect(dup).toEqual({ ok: false, reason: 'email_taken' });

    const created = await auth.signUpStudent({
      name: 'Trần Văn Mới',
      email: 'moi@vku.udn.vn',
      password: 'password123',
      studentId: '23IT123',
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      const user: User = created.user;
      expect(user.role).toBe('student');
      expect(user.studentId).toBe('23IT123');
    }

    const seen: (string | null)[] = [];
    const unsubscribe = auth.onAuthStateChange((uid) => seen.push(uid));
    emitAuth('11111111-1111-1111-1111-111111111111');
    expect(seen).toEqual(['11111111-1111-1111-1111-111111111111']);
    unsubscribe();
  });

  it('persists fallback user in repository when profile lookup fails or returns empty, and handles network rejections', async () => {
    const { client, state } = createFakeSupabase({ profiles: [] });
    (client.auth.signInWithPassword as jest.Mock).mockResolvedValueOnce({
      data: {
        user: {
          id: '44444444-4444-4444-4444-444444444444',
          email: 'new@vku.udn.vn',
          user_metadata: { name: 'New Student', student_id: '24IT001' },
        },
        session: { user: { id: '44444444-4444-4444-4444-444444444444' } },
      },
      error: null,
    });
    state.sessionUserId = '44444444-4444-4444-4444-444444444444';

    const users = new SupabaseUserRepository(client);
    const auth = new SupabaseAuthService(client, users);

    const res = await auth.signInWithPassword('new@vku.udn.vn', 'secret123');
    expect(res.ok).toBe(true);
    expect(users.getSnapshot().users).toHaveLength(1);
    expect(users.getSnapshot().users[0]).toMatchObject({
      id: '44444444-4444-4444-4444-444444444444',
      name: 'New Student',
      email: 'new@vku.udn.vn',
      studentId: '24IT001',
    });

    // Rehydrating when profiles table has no row for this user must not kick them out.
    await users.rehydrate();
    expect(users.getSnapshot().users.some((u) => u.id === '44444444-4444-4444-4444-444444444444')).toBe(true);

    // Thrown fetch error returns network_error instead of unhandled rejection.
    (client.auth.signInWithPassword as jest.Mock).mockRejectedValueOnce(new TypeError('Network request failed'));
    const netErr = await auth.signInWithPassword('new@vku.udn.vn', 'secret123');
    expect(netErr).toMatchObject({ ok: false, reason: 'network_error' });
  });

  it('uploads avatars, room images, and issue photos to their buckets and cleans up Supabase URLs', async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      headers: { get: () => 'image/jpeg' },
    })) as unknown as typeof fetch;

    const { client, state } = createFakeSupabase();
    const storage = new SupabaseStorageService(client);

    const avatarUrl = await storage.uploadImage({
      kind: 'avatar',
      uri: 'file:///picked.jpg',
      ownerId: '11111111-1111-1111-1111-111111111111',
    });
    expect(avatarUrl).toContain('/storage/v1/object/public/avatars/11111111-1111-1111-1111-111111111111/');
    expect(state.uploadedFiles[0]).toMatchObject({ bucket: 'avatars', contentType: 'image/jpeg' });

    const roomUrl = await storage.uploadImage({ kind: 'room', uri: 'data:image/png;base64,AAA' });
    expect(roomUrl).toContain('/storage/v1/object/public/room-images/rooms/');

    const issueUrl = await storage.uploadImage({
      kind: 'issue',
      uri: 'file:///broken-ac.jpg',
      ownerId: '11111111-1111-1111-1111-111111111111',
    });
    expect(issueUrl).toContain('/storage/v1/object/public/issue-photos/issues/11111111-1111-1111-1111-111111111111/');
    expect(state.uploadedFiles[2]).toMatchObject({ bucket: 'issue-photos', contentType: 'image/jpeg' });

    expect(parseSupabaseStorageUrl('https://picsum.photos/seed/vku-A-101/800/800')).toBeNull();
    expect(parseSupabaseStorageUrl('https://demo.supabase.co/storage/v1/object/public/avatars/%E0%A4%A')).toBeNull();
    await storage.deleteImageByUrl(avatarUrl);
    expect(state.removedFiles).toHaveLength(1);
    expect(state.removedFiles[0].bucket).toBe('avatars');

    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0),
      headers: { get: () => 'text/html' },
    })) as unknown as typeof fetch;
    await expect(storage.uploadImage({ kind: 'issue', uri: 'https://example.com/missing.jpg' })).rejects.toThrow(
      'HTTP 404',
    );

    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
      headers: { get: () => 'image/jpeg' },
    })) as unknown as typeof fetch;

    state.storageUploadError = { code: PG_INSUFFICIENT_PRIVILEGE, message: 'rls denied' };
    await expect(storage.uploadImage({ kind: 'room', uri: 'file:///room.jpg' })).rejects.toBeInstanceOf(
      PermissionDeniedError,
    );
  });
});
