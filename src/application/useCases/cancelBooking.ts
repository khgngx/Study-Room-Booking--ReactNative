import { getPresence } from '../../domain/permissions';
import type { BookingRepository, ReminderService, UserRepository } from '../../domain/repositories';
import type { CancelBookingResult } from './types';

export interface CancelBookingDeps {
  bookings: BookingRepository;
  users: UserRepository;
  reminders: ReminderService;
}

export interface CancelBookingInput {
  userId: string | null;
  bookingId: string;
}

export class CancelBookingUseCase {
  constructor(private readonly deps: CancelBookingDeps) {}

  async execute({ userId, bookingId }: CancelBookingInput): Promise<CancelBookingResult> {
    const user = userId ? await this.deps.users.findById(userId) : undefined;
    if (!user) return { ok: false, reason: 'unauthenticated' };
    if (getPresence(user) === 'inactive') return { ok: false, reason: 'inactive' };

    const booking = await this.deps.bookings.findById(bookingId);
    if (!booking) return { ok: false, reason: 'not_found' };
    if (booking.userId !== user.id) return { ok: false, reason: 'forbidden' };
    if (booking.status !== 'confirmed') return { ok: false, reason: 'not_confirmed' };

    await this.deps.bookings.update(bookingId, { status: 'cancelled', notificationId: undefined });
    await this.deps.reminders.cancelReminder(booking.notificationId).catch(() => undefined);
    return { ok: true };
  }
}
