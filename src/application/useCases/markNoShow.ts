import { can, getPresence } from '../../domain/permissions';
import type { BookingRepository, UserRepository } from '../../domain/repositories';
import { dateFromKey } from '../../domain/time';
import { defaultClock, type Clock, type StaffActionResult } from './types';

export interface MarkNoShowDeps {
  bookings: BookingRepository;
  users: UserRepository;
  now?: Clock;
}

export interface MarkNoShowInput {
  staffUserId: string | null;
  bookingId: string;
}

export class MarkNoShowUseCase {
  private readonly now: Clock;

  constructor(private readonly deps: MarkNoShowDeps) {
    this.now = deps.now ?? defaultClock;
  }

  async execute({ staffUserId, bookingId }: MarkNoShowInput): Promise<StaffActionResult> {
    const staff = staffUserId ? await this.deps.users.findById(staffUserId) : undefined;
    if (!staff || !can(staff.role, 'checkin.verify')) return { ok: false, reason: 'forbidden' };
    if (getPresence(staff) === 'inactive') return { ok: false, reason: 'inactive' };

    const booking = await this.deps.bookings.findById(bookingId);
    if (!booking) return { ok: false, reason: 'not_found' };
    if (booking.status !== 'confirmed') {
      return { ok: false, reason: booking.status === 'checked_in' ? 'already_checked_in' : booking.status };
    }

    const currentTime = this.now();
    if (dateFromKey(booking.dateKey, booking.startMinutes).getTime() > currentTime.getTime()) {
      return { ok: false, reason: 'not_started' };
    }

    await this.deps.bookings.update(bookingId, { status: 'no_show' });
    return { ok: true };
  }
}
