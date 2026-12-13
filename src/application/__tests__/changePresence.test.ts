import type { Booking } from '../../domain/types';
import { ChangePresenceUseCase } from '../useCases/changePresence';
import {
  FakeReminderService,
  InMemoryBookingRepository,
  InMemoryPolicyRepository,
  InMemoryRoomRepository,
  InMemoryUserRepository,
} from './fixtures';

const studentBooking: Booking = {
  id: 'booking-1',
  code: 'PR0001',
  roomId: 'room-a',
  userId: 'student-1',
  dateKey: '2026-10-13',
  startMinutes: 450,
  endMinutes: 570,
  status: 'confirmed',
  createdAt: 1000,
  notificationId: 'notif-initial',
};

const otherStudentBooking: Booking = {
  ...studentBooking,
  id: 'booking-2',
  userId: 'student-2',
  notificationId: 'notif-other',
};

describe('ChangePresenceUseCase', () => {
  it('pulls only the signed-in user’s reminders when busy/inactive and restores them when online', async () => {
    const bookings = new InMemoryBookingRepository([studentBooking, otherStudentBooking]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const policies = new InMemoryPolicyRepository();
    const reminders = new FakeReminderService();
    const useCase = new ChangePresenceUseCase({ bookings, rooms, users, policies, reminders });

    await useCase.execute({ userId: 'student-1', presence: 'busy' });
    expect((await users.findById('student-1'))?.presence).toBe('busy');
    expect((await users.findById('student-2'))?.presence).toBeUndefined();
    expect((await bookings.findById('booking-1'))?.notificationId).toBeUndefined();
    expect((await bookings.findById('booking-2'))?.notificationId).toBe('notif-other');
    expect(reminders.cancelled).toEqual(['notif-initial']);

    await useCase.execute({ userId: 'student-1', presence: 'online' });
    expect((await users.findById('student-1'))?.presence).toBe('online');
    expect((await bookings.findById('booking-1'))?.notificationId).toBe('notif-1');
    expect(reminders.scheduled).toEqual([
      { bookingId: 'booking-1', roomCode: 'A-101', minutesBefore: 15, notificationId: 'notif-1' },
    ]);
  });

  it('ignores calls with no signed-in user', async () => {
    const bookings = new InMemoryBookingRepository([studentBooking]);
    const rooms = new InMemoryRoomRepository();
    const users = new InMemoryUserRepository();
    const policies = new InMemoryPolicyRepository();
    const reminders = new FakeReminderService();
    const useCase = new ChangePresenceUseCase({ bookings, rooms, users, policies, reminders });

    await useCase.execute({ userId: null, presence: 'inactive' });
    expect(reminders.cancelled).toHaveLength(0);
    expect((await bookings.findById('booking-1'))?.notificationId).toBe('notif-initial');
  });
});
