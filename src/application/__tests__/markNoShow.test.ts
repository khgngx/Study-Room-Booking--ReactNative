import { toDateKey } from '../../domain/time';
import type { Booking } from '../../domain/types';
import { MarkNoShowUseCase } from '../useCases/markNoShow';
import { InMemoryBookingRepository, InMemoryRoomRepository, InMemoryUserRepository } from './fixtures';

const BEFORE_START = new Date(2026, 9, 12, 7, 20);
const AFTER_START = new Date(2026, 9, 12, 7, 45);
const today = toDateKey(BEFORE_START);

const booking: Booking = {
  id: 'booking-1',
  code: 'NS0001',
  roomId: 'room-a',
  userId: 'student-1',
  dateKey: today,
  startMinutes: 7 * 60 + 30,
  endMinutes: 9 * 60 + 30,
  status: 'confirmed',
  createdAt: BEFORE_START.getTime() - 1000,
};

describe('MarkNoShowUseCase', () => {
  it('marks a confirmed booking as no-show only after it starts', async () => {
    let now = BEFORE_START;
    const bookings = new InMemoryBookingRepository([booking]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const useCase = new MarkNoShowUseCase({ bookings, rooms, users, now: () => now });

    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({
      ok: false,
      reason: 'not_started',
    });

    now = AFTER_START;
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({ ok: true });
    expect((await bookings.findById('booking-1'))?.status).toBe('no_show');
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({
      ok: false,
      reason: 'no_show',
    });
  });

  it('rejects lab staff marking bookings outside their assigned buildings while allowing managers', async () => {
    const outOfAreaBooking: Booking = { ...booking, id: 'booking-v', roomId: 'room-v' };
    const bookings = new InMemoryBookingRepository([outOfAreaBooking]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const useCase = new MarkNoShowUseCase({ bookings, rooms, users, now: () => AFTER_START });

    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-v' })).toEqual({
      ok: false,
      reason: 'out_of_area',
    });
    expect((await bookings.findById('booking-v'))?.status).toBe('confirmed');

    expect(await useCase.execute({ staffUserId: 'manager-1', bookingId: 'booking-v' })).toEqual({ ok: true });
    expect((await bookings.findById('booking-v'))?.status).toBe('no_show');
  });

  it('rejects students, inactive staff, missing bookings, and already checked-in bookings', async () => {
    const bookings = new InMemoryBookingRepository([{ ...booking, id: 'checked', status: 'checked_in' }]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const useCase = new MarkNoShowUseCase({ bookings, rooms, users, now: () => AFTER_START });

    expect(await useCase.execute({ staffUserId: 'student-1', bookingId: 'checked' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'missing' })).toEqual({ ok: false, reason: 'not_found' });
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'checked' })).toEqual({
      ok: false,
      reason: 'already_checked_in',
    });

    await users.update('staff-1', { presence: 'inactive' });
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'checked' })).toEqual({ ok: false, reason: 'inactive' });
  });
});
