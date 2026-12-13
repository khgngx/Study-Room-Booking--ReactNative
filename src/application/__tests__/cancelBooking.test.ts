import type { Booking } from '../../domain/types';
import { CancelBookingUseCase } from '../useCases/cancelBooking';
import { FakeReminderService, InMemoryBookingRepository, InMemoryUserRepository } from './fixtures';

const existingBooking: Booking = {
  id: 'booking-1',
  code: 'ABC123',
  roomId: 'room-a',
  userId: 'student-1',
  dateKey: '2026-10-13',
  startMinutes: 450,
  endMinutes: 570,
  status: 'confirmed',
  createdAt: 1000,
  notificationId: 'notif-9',
};

describe('CancelBookingUseCase', () => {
  it('cancels the owner booking and cancels its scheduled reminder', async () => {
    const bookings = new InMemoryBookingRepository([existingBooking]);
    const users = new InMemoryUserRepository();
    const reminders = new FakeReminderService();
    const useCase = new CancelBookingUseCase({ bookings, users, reminders });

    expect(await useCase.execute({ userId: 'student-1', bookingId: 'booking-1' })).toEqual({ ok: true });
    expect(await bookings.findById('booking-1')).toMatchObject({ status: 'cancelled', notificationId: undefined });
    expect(reminders.cancelled).toEqual(['notif-9']);
  });

  it('blocks cancelling someone else’s booking, inactive users, or non-confirmed bookings', async () => {
    const bookings = new InMemoryBookingRepository([
      existingBooking,
      { ...existingBooking, id: 'booking-2', status: 'checked_in' },
    ]);
    const users = new InMemoryUserRepository();
    const reminders = new FakeReminderService();
    const useCase = new CancelBookingUseCase({ bookings, users, reminders });

    expect(await useCase.execute({ userId: null, bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'unauthenticated' });
    expect(await useCase.execute({ userId: 'student-2', bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await useCase.execute({ userId: 'student-1', bookingId: 'missing' })).toEqual({ ok: false, reason: 'not_found' });
    expect(await useCase.execute({ userId: 'student-1', bookingId: 'booking-2' })).toEqual({ ok: false, reason: 'not_confirmed' });

    await users.update('student-1', { presence: 'inactive' });
    expect(await useCase.execute({ userId: 'student-1', bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'inactive' });
    expect((await bookings.findById('booking-1'))?.status).toBe('confirmed');
    expect(reminders.cancelled).toHaveLength(0);
  });
});
