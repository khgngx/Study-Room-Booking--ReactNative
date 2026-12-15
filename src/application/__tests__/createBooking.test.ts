import { generateSlots } from '../../domain/slots';
import { addDays, toDateKey } from '../../domain/time';
import { CreateBookingUseCase } from '../useCases/createBooking';
import {
  FakeReminderService,
  InMemoryBookingRepository,
  InMemoryPolicyRepository,
  InMemoryRoomRepository,
  InMemoryUserRepository,
  SAMPLE_POLICY,
} from './fixtures';

const NOW = new Date(2026, 9, 12, 7, 20);
const today = toDateKey(NOW);
const tomorrow = toDateKey(addDays(NOW, 1));
const slots = generateSlots(SAMPLE_POLICY);

function setup() {
  const bookings = new InMemoryBookingRepository();
  const rooms = new InMemoryRoomRepository();
  const users = new InMemoryUserRepository();
  const policies = new InMemoryPolicyRepository();
  const reminders = new FakeReminderService();
  let seq = 0;
  const useCase = new CreateBookingUseCase({
    bookings,
    rooms,
    users,
    policies,
    reminders,
    now: () => NOW,
    createId: (prefix) => `${prefix}-${++seq}`,
    createCode: () => `CODE${String(seq).padStart(2, '0')}`,
  });
  return { bookings, rooms, users, policies, reminders, useCase };
}

describe('CreateBookingUseCase', () => {
  it('creates a confirmed booking and schedules a reminder for an online student', async () => {
    const { bookings, reminders, useCase } = setup();
    const result = await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] });

    expect(result).toEqual({
      ok: true,
      booking: {
        id: 'booking-1',
        code: 'CODE01',
        roomId: 'room-a',
        userId: 'student-1',
        dateKey: tomorrow,
        startMinutes: slots[0].startMinutes,
        endMinutes: slots[0].endMinutes,
        status: 'confirmed',
        createdAt: NOW.getTime(),
        notificationId: 'notif-1',
      },
    });
    expect(await bookings.getAll()).toHaveLength(1);
    expect(reminders.scheduled).toHaveLength(1);
  });

  it('skips scheduling reminders when the student is busy', async () => {
    const { users, reminders, useCase } = setup();
    await users.update('student-1', { presence: 'busy' });

    const result = await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] });
    expect(result.ok).toBe(true);
    expect(result.ok && result.booking.notificationId).toBeUndefined();
    expect(reminders.scheduled).toHaveLength(0);
  });

  it('rejects unauthenticated, non-student, inactive, and unknown rooms', async () => {
    const { users, useCase } = setup();
    expect(await useCase.execute({ userId: null, roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(await useCase.execute({ userId: 'staff-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(await useCase.execute({ userId: 'manager-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'forbidden',
    });

    await users.update('student-1', { presence: 'inactive' });
    expect(await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'inactive',
    });

    await users.update('student-1', { presence: 'online' });
    expect(await useCase.execute({ userId: 'student-1', roomId: 'missing', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'room_not_found',
    });
  });

  it('enforces horizon, range validation, maintenance, conflict, and daily limit', async () => {
    const { policies, useCase } = setup();
    expect(
      await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: toDateKey(addDays(NOW, 31)), slot: slots[0] }),
    ).toEqual({ ok: false, reason: 'too_far' });
    expect(
      await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: { startMinutes: 14 * 60, endMinutes: 14 * 60 + 5 } }),
    ).toEqual({ ok: false, reason: 'too_short' });
    expect(
      await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: { startMinutes: 11 * 60, endMinutes: 13 * 60 + 30 } }),
    ).toEqual({ ok: false, reason: 'too_long' });
    expect(
      await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: today, slot: { startMinutes: 7 * 60, endMinutes: 8 * 60 } }),
    ).toEqual({ ok: false, reason: 'outside_hours' });
    expect(await useCase.execute({ userId: 'student-1', roomId: 'room-maint', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'maintenance',
    });

    await policies.update({ maxBookingsPerDay: 2 });
    expect((await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).ok).toBe(true);
    expect(await useCase.execute({ userId: 'student-2', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] })).toEqual({
      ok: false,
      reason: 'booked',
    });
    expect((await useCase.execute({ userId: 'student-1', roomId: 'room-b', dateKey: tomorrow, slot: slots[1] })).ok).toBe(true);
    expect(await useCase.execute({ userId: 'student-1', roomId: 'room-b', dateKey: tomorrow, slot: slots[2] })).toEqual({
      ok: false,
      reason: 'daily_limit',
    });
  });

  it('lets only one of two simultaneous booking requests succeed', async () => {
    const { bookings, useCase } = setup();
    const results = await Promise.all([
      useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] }),
      useCase.execute({ userId: 'student-2', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] }),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([{ ok: false, reason: 'booked' }]);
    expect(await bookings.getAll()).toHaveLength(1);
  });

  it('cancels an orphaned reminder if the booking is cancelled while reminder scheduling is pending', async () => {
    const { bookings, reminders, useCase } = setup();
    let finishSchedule!: (id: string | null) => void;
    reminders.scheduleCheckInReminder = jest.fn(
      () =>
        new Promise<string | null>((resolve) => {
          finishSchedule = resolve;
        }),
    );

    const pending = useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] });
    // Wait until the critical section adds the booking and enters scheduleCheckInReminder.
    while ((await bookings.getAll()).length === 0) {
      await Promise.resolve();
    }
    const [created] = await bookings.getAll();
    await bookings.update(created.id, { status: 'cancelled' });

    finishSchedule('notif-late');
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(reminders.cancelled).toEqual(['notif-late']);
    expect((await bookings.findById(created.id))?.notificationId).toBeUndefined();
  });

  it('still returns ok when the OS reminder scheduler throws after persisting the booking', async () => {
    const { bookings, reminders, useCase } = setup();
    reminders.scheduleCheckInReminder = jest.fn(async () => {
      throw new Error('OS notification channel unavailable');
    });

    const result = await useCase.execute({ userId: 'student-1', roomId: 'room-a', dateKey: tomorrow, slot: slots[0] });
    expect(result.ok).toBe(true);
    expect(await bookings.getAll()).toHaveLength(1);
    if (result.ok) expect(result.booking.notificationId).toBeUndefined();
  });
});
