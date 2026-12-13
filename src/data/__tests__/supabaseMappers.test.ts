import { BookingConflictError, PermissionDeniedError } from '../../domain/errors';
import { getSupabaseConfig, isSupabaseConfigured } from '../supabase/config';
import { PG_EXCLUSION_VIOLATION, PG_INSUFFICIENT_PRIVILEGE, toDomainError } from '../supabase/errors';
import {
  bookingFromRow,
  bookingPatchToRow,
  bookingToInsertRow,
  policyFromRow,
  policyToUpsertRow,
  profileFromRow,
  profilePatchToRow,
  roomFromRow,
  roomPatchToRow,
  roomToInsertRow,
} from '../supabase/mappers';

describe('Supabase config & error mapping', () => {
  it('returns null when env vars are missing', () => {
    expect(getSupabaseConfig({})).toBeNull();
    expect(isSupabaseConfigured({})).toBe(false);
  });

  it('reads EXPO_PUBLIC_SUPABASE_URL and ANON_KEY', () => {
    const env = {
      EXPO_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-123',
    };
    expect(getSupabaseConfig(env)).toEqual({ url: 'https://demo.supabase.co', anonKey: 'anon-key-123' });
    expect(isSupabaseConfigured(env)).toBe(true);
  });

  it('supports EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY fallback', () => {
    const env = {
      EXPO_PUBLIC_SUPABASE_URL: 'https://demo.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_123',
    };
    expect(getSupabaseConfig(env)).toEqual({ url: 'https://demo.supabase.co', anonKey: 'sb_publishable_123' });
  });

  it('maps Postgres 23P01 and 42501 to domain errors', () => {
    expect(toDomainError({ code: PG_EXCLUSION_VIOLATION, message: 'overlap' })).toBeInstanceOf(BookingConflictError);
    expect(toDomainError({ code: PG_INSUFFICIENT_PRIVILEGE, message: 'rls' })).toBeInstanceOf(PermissionDeniedError);
    expect(toDomainError({ code: '99999', message: 'boom' }).message).toBe('boom');
  });
});

describe('Supabase row mappers', () => {
  it('maps profile rows without storing plain-text passwords', () => {
    const user = profileFromRow({
      id: 'u-1',
      name: 'Lê Minh Cường',
      email: 'staff@vku.udn.vn',
      role: 'lab_staff',
      presence: 'busy',
      student_id: null,
      avatar_url: 'https://demo.supabase.co/storage/v1/object/public/avatars/u-1/a.jpg',
      assigned_buildings: ['A', 'B'],
    });

    expect(user).toEqual({
      id: 'u-1',
      name: 'Lê Minh Cường',
      email: 'staff@vku.udn.vn',
      role: 'lab_staff',
      presence: 'busy',
      studentId: undefined,
      avatarUrl: 'https://demo.supabase.co/storage/v1/object/public/avatars/u-1/a.jpg',
      assignedBuildings: ['A', 'B'],
    });
    expect(user.password).toBeUndefined();

    expect(profilePatchToRow({ name: 'New Name', avatarUrl: undefined, assignedBuildings: ['C'] })).toEqual({
      name: 'New Name',
      avatar_url: null,
      assigned_buildings: ['C'],
    });
  });

  it('round-trips room rows and patches', () => {
    const room = roomFromRow({
      id: 'room-1',
      code: 'A-101',
      name: 'Study 1',
      type: 'study',
      building: 'A',
      floor: 1,
      capacity: 6,
      equipment: ['whiteboard', 'ac'],
      description: 'Quiet room',
      image_url: 'https://example.com/room.jpg',
      under_maintenance: true,
      maintenance_note: 'Fixing AC',
    });

    expect(roomToInsertRow(room)).toEqual({
      id: 'room-1',
      code: 'A-101',
      name: 'Study 1',
      type: 'study',
      building: 'A',
      floor: 1,
      capacity: 6,
      equipment: ['whiteboard', 'ac'],
      description: 'Quiet room',
      image_url: 'https://example.com/room.jpg',
      under_maintenance: true,
      maintenance_note: 'Fixing AC',
    });

    expect(roomPatchToRow({ underMaintenance: false, maintenanceNote: undefined })).toEqual({
      under_maintenance: false,
      maintenance_note: null,
    });
  });

  it('round-trips booking rows with ISO start_at/end_at and preserves device notificationId', () => {
    const booking = {
      id: 'b-1',
      code: 'ABC123',
      roomId: 'room-1',
      userId: 'u-1',
      dateKey: '2026-12-20',
      startMinutes: 450,
      endMinutes: 570,
      status: 'confirmed' as const,
      createdAt: Date.UTC(2026, 11, 14, 1, 0, 0),
      notificationId: 'local-notif-1',
    };

    const row = bookingToInsertRow(booking);
    expect(row.room_id).toBe('room-1');
    expect(Date.parse(row.end_at) - Date.parse(row.start_at)).toBe(120 * 60 * 1000);

    const mapped = bookingFromRow(row, 'local-notif-1');
    expect(mapped).toEqual(booking);
    expect(bookingPatchToRow({ status: 'checked_in', checkedInAt: 1700000000000 })).toEqual({
      status: 'checked_in',
      checked_in_at: new Date(1700000000000).toISOString(),
    });
  });

  it('round-trips singleton policy row', () => {
    const policy = policyFromRow({
      id: 1,
      opening_windows: [{ start: '07:30', end: '11:30' }],
      slot_minutes: 120,
      max_bookings_per_day: 4,
      reminder_minutes: 15,
    });
    expect(policyToUpsertRow(policy)).toEqual({
      id: 1,
      opening_windows: [{ start: '07:30', end: '11:30' }],
      slot_minutes: 120,
      max_bookings_per_day: 4,
      reminder_minutes: 15,
    });
  });
});
