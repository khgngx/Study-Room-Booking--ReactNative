import { validateCheckIn } from '../../domain/checkin';
import { can, getPresence } from '../../domain/permissions';
import type { BookingRepository, RoomRepository, UserRepository } from '../../domain/repositories';
import { defaultClock, type Clock, type StaffActionResult } from './types';

export interface CheckInDeps {
  bookings: BookingRepository;
  rooms: RoomRepository;
  users: UserRepository;
  now?: Clock;
}

export interface CheckInInput {
  staffUserId: string | null;
  bookingId: string;
}

export class CheckInUseCase {
  private readonly now: Clock;

  constructor(private readonly deps: CheckInDeps) {
    this.now = deps.now ?? defaultClock;
  }

  async execute({ staffUserId, bookingId }: CheckInInput): Promise<StaffActionResult> {
    const staff = staffUserId ? await this.deps.users.findById(staffUserId) : undefined;
    if (!staff || !can(staff.role, 'checkin.verify')) return { ok: false, reason: 'forbidden' };
    if (getPresence(staff) === 'inactive') return { ok: false, reason: 'inactive' };

    const booking = await this.deps.bookings.findById(bookingId);
    const room = booking ? await this.deps.rooms.findById(booking.roomId) : undefined;
    const currentTime = this.now();
    const result = validateCheckIn(booking, room, staff, currentTime);
    if (!result.ok) return result;

    await this.deps.bookings.update(bookingId, { status: 'checked_in', checkedInAt: currentTime.getTime() });
    return { ok: true };
  }
}
