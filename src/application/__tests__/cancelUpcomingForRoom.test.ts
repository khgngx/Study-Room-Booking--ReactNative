import { addDays, toDateKey } from '../../domain/time';
import type { Booking } from '../../domain/types';
import { CancelUpcomingForRoomUseCase } from '../useCases/cancelUpcomingForRoom';
import { FakeReminderService, InMemoryBookingRepository } from './fixtures';

const NOW = new Date(2026, 9, 12, 10, 0);
const yesterday = toDateKey(addDays(NOW, -1));
const tomorrow = toDateKey(addDays(NOW, 1));

describe('CancelUpcomingForRoomUseCase', () => {
  it('cancels only upcoming confirmed bookings for the target room and drops their reminders', async () => {
    const items: Booking[] = [
      {
        id: 'upcoming-a',
        code: 'AAA111',
        roomId: 'room-a',
        userId: 'student-1',
        dateKey: tomorrow,
        startMinutes: 450,
        endMinutes: 570,
        status: 'confirmed',
        createdAt: 1,
        notificationId: 'notif-a',
      },
      {
        id: 'past-a',
        code: 'AAA222',
        roomId: 'room-a',
        userId: 'student-1',
        dateKey: yesterday,
        startMinutes: 450,
        endMinutes: 570,
        status: 'confirmed',
        createdAt: 1,
      },
      {
        id: 'upcoming-b',
        code: 'BBB111',
        roomId: 'room-b',
        userId: 'student-1',
        dateKey: tomorrow,
        startMinutes: 450,
        endMinutes: 570,
        status: 'confirmed',
        createdAt: 1,
        notificationId: 'notif-b',
      },
    ];
    const bookings = new InMemoryBookingRepository(items);
    const reminders = new FakeReminderService();
    const useCase = new CancelUpcomingForRoomUseCase({ bookings, reminders, now: () => NOW });

    await useCase.execute({ roomId: 'room-a' });

    expect((await bookings.findById('upcoming-a'))?.status).toBe('cancelled');
    expect((await bookings.findById('upcoming-a'))?.notificationId).toBeUndefined();
    expect((await bookings.findById('past-a'))?.status).toBe('confirmed');
    expect((await bookings.findById('upcoming-b'))?.status).toBe('confirmed');
    expect(reminders.cancelled).toEqual(['notif-a']);
  });
});
