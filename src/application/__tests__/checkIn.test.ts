import { toDateKey } from '../../domain/time';
import type { Booking } from '../../domain/types';
import { CheckInUseCase } from '../useCases/checkIn';
import { InMemoryBookingRepository, InMemoryRoomRepository, InMemoryUserRepository } from './fixtures';

const NOW = new Date(2026, 9, 12, 7, 20);
const today = toDateKey(NOW);

const makeBooking = (overrides: Partial<Booking> = {}): Booking => ({
  id: 'booking-1',
  code: 'CHK001',
  roomId: 'room-a',
  userId: 'student-1',
  dateKey: today,
  startMinutes: 7 * 60 + 30,
  endMinutes: 9 * 60 + 30,
  status: 'confirmed',
  createdAt: NOW.getTime() - 1000,
  ...overrides,
});

describe('CheckInUseCase', () => {
  it('checks in a valid booking inside the staff member’s building once', async () => {
    const bookings = new InMemoryBookingRepository([makeBooking()]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const useCase = new CheckInUseCase({ bookings, rooms, users, now: () => NOW });

    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({ ok: true });
    expect(await bookings.findById('booking-1')).toMatchObject({ status: 'checked_in', checkedInAt: NOW.getTime() });
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({
      ok: false,
      reason: 'already_checked_in',
    });
  });

  it('rejects students, inactive staff, and lab staff outside their building', async () => {
    const bookings = new InMemoryBookingRepository([makeBooking({ roomId: 'room-v' })]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const useCase = new CheckInUseCase({ bookings, rooms, users, now: () => NOW });

    expect(await useCase.execute({ staffUserId: null, bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await useCase.execute({ staffUserId: 'student-1', bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'forbidden' });
    expect(await useCase.execute({ staffUserId: 'staff-1', bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'out_of_area' });

    await users.update('manager-1', { presence: 'inactive' });
    expect(await useCase.execute({ staffUserId: 'manager-1', bookingId: 'booking-1' })).toEqual({ ok: false, reason: 'inactive' });

    await users.update('manager-1', { presence: 'online' });
    expect(await useCase.execute({ staffUserId: 'manager-1', bookingId: 'booking-1' })).toEqual({ ok: true });
  });
});
