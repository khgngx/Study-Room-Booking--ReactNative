import { dateFromKey } from '../../domain/time';
import type {
  Booking,
  BookingStatus,
  Building,
  Equipment,
  Policy,
  Presence,
  Room,
  RoomType,
  TimeWindow,
  User,
  UserRole,
} from '../../domain/types';

export interface DbProfileRow {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  presence: Presence | null;
  student_id: string | null;
  avatar_url: string | null;
  assigned_buildings: Building[] | null;
}

export interface DbRoomRow {
  id: string;
  code: string;
  name: string;
  type: RoomType;
  building: Building;
  floor: number;
  capacity: number;
  equipment: Equipment[] | null;
  description: string | null;
  image_url: string;
  under_maintenance: boolean;
  maintenance_note: string | null;
}

export interface DbBookingRow {
  id: string;
  code: string;
  room_id: string;
  user_id: string;
  date_key: string;
  start_minutes: number;
  end_minutes: number;
  start_at: string;
  end_at: string;
  status: BookingStatus;
  created_at: string;
  checked_in_at: string | null;
  group_members?: string[] | null;
  recurrence_group_id?: string | null;
}

export interface DbPolicyRow {
  id: number;
  opening_windows: TimeWindow[];
  slot_minutes: number;
  max_bookings_per_day: number;
  reminder_minutes: number;
}

export function profileFromRow(row: DbProfileRow): User {
  const assigned = row.assigned_buildings ?? [];
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    presence: row.presence ?? 'online',
    studentId: row.student_id ?? undefined,
    avatarUrl: row.avatar_url ?? undefined,
    assignedBuildings: row.role === 'lab_staff' ? assigned : assigned.length > 0 ? assigned : undefined,
  };
}

export function profilePatchToRow(changes: Partial<User>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if ('name' in changes) patch.name = changes.name;
  if ('role' in changes) patch.role = changes.role;
  if ('presence' in changes) patch.presence = changes.presence ?? 'online';
  if ('studentId' in changes) patch.student_id = changes.studentId ?? null;
  if ('avatarUrl' in changes) patch.avatar_url = changes.avatarUrl ?? null;
  if ('assignedBuildings' in changes) patch.assigned_buildings = changes.assignedBuildings ?? [];
  return patch;
}

export function roomFromRow(row: DbRoomRow): Room {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    building: row.building,
    floor: row.floor,
    capacity: row.capacity,
    equipment: row.equipment ?? [],
    description: row.description ?? undefined,
    imageUrl: row.image_url,
    underMaintenance: row.under_maintenance,
    maintenanceNote: row.maintenance_note ?? undefined,
  };
}

export function roomToInsertRow(room: Room): DbRoomRow {
  return {
    id: room.id,
    code: room.code,
    name: room.name,
    type: room.type,
    building: room.building,
    floor: room.floor,
    capacity: room.capacity,
    equipment: room.equipment,
    description: room.description ?? null,
    image_url: room.imageUrl,
    under_maintenance: room.underMaintenance,
    maintenance_note: room.maintenanceNote ?? null,
  };
}

export function roomPatchToRow(changes: Partial<Room>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if ('code' in changes) patch.code = changes.code;
  if ('name' in changes) patch.name = changes.name;
  if ('type' in changes) patch.type = changes.type;
  if ('building' in changes) patch.building = changes.building;
  if ('floor' in changes) patch.floor = changes.floor;
  if ('capacity' in changes) patch.capacity = changes.capacity;
  if ('equipment' in changes) patch.equipment = changes.equipment;
  if ('description' in changes) patch.description = changes.description ?? null;
  if ('imageUrl' in changes) patch.image_url = changes.imageUrl;
  if ('underMaintenance' in changes) patch.under_maintenance = changes.underMaintenance;
  if ('maintenanceNote' in changes) patch.maintenance_note = changes.maintenanceNote ?? null;
  return patch;
}

export function bookingFromRow(row: DbBookingRow, localNotificationId?: string): Booking {
  return {
    id: row.id,
    code: row.code,
    roomId: row.room_id,
    userId: row.user_id,
    dateKey: row.date_key,
    startMinutes: row.start_minutes,
    endMinutes: row.end_minutes,
    status: row.status,
    createdAt: Date.parse(row.created_at),
    checkedInAt: row.checked_in_at ? Date.parse(row.checked_in_at) : undefined,
    notificationId: localNotificationId,
    groupMembers: row.group_members && row.group_members.length > 0 ? row.group_members : undefined,
    recurrenceGroupId: row.recurrence_group_id ?? undefined,
  };
}

export function bookingToInsertRow(booking: Booking): DbBookingRow {
  const row: DbBookingRow = {
    id: booking.id,
    code: booking.code,
    room_id: booking.roomId,
    user_id: booking.userId,
    date_key: booking.dateKey,
    start_minutes: booking.startMinutes,
    end_minutes: booking.endMinutes,
    start_at: dateFromKey(booking.dateKey, booking.startMinutes).toISOString(),
    end_at: dateFromKey(booking.dateKey, booking.endMinutes).toISOString(),
    status: booking.status,
    created_at: new Date(booking.createdAt).toISOString(),
    checked_in_at: booking.checkedInAt ? new Date(booking.checkedInAt).toISOString() : null,
  };
  if (booking.groupMembers && booking.groupMembers.length > 0) {
    row.group_members = booking.groupMembers;
  }
  if (booking.recurrenceGroupId) {
    row.recurrence_group_id = booking.recurrenceGroupId;
  }
  return row;
}

export function bookingPatchToRow(changes: Partial<Booking>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  if ('status' in changes) patch.status = changes.status;
  if ('checkedInAt' in changes) {
    patch.checked_in_at = changes.checkedInAt ? new Date(changes.checkedInAt).toISOString() : null;
  }
  return patch;
}

export function policyFromRow(row: DbPolicyRow): Policy {
  return {
    openingWindows: row.opening_windows,
    slotMinutes: row.slot_minutes,
    maxBookingsPerDay: row.max_bookings_per_day,
    reminderMinutes: row.reminder_minutes,
  };
}

export function policyToUpsertRow(policy: Policy): DbPolicyRow {
  return {
    id: 1,
    opening_windows: policy.openingWindows,
    slot_minutes: policy.slotMinutes,
    max_bookings_per_day: policy.maxBookingsPerDay,
    reminder_minutes: policy.reminderMinutes,
  };
}
