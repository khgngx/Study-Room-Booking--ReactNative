import {
  getSlotAvailability,
  isWithinBookingHorizon,
  validateBookingRange,
  type MinuteRange,
} from '../../domain/conflict';
import { BookingConflictError, PermissionDeniedError } from '../../domain/errors';
import { can, getPresence, receivesNotifications } from '../../domain/permissions';
import { normalizeGroupMembers } from '../../domain/recurrence';
import type {
  BookingRepository,
  PolicyRepository,
  ReminderService,
  RoomRepository,
  UserRepository,
} from '../../domain/repositories';
import type { Booking, Room, User } from '../../domain/types';
import {
  defaultClock,
  defaultCodeGenerator,
  defaultIdGenerator,
  type Clock,
  type CodeGenerator,
  type CreateBookingResult,
  type IdGenerator,
} from './types';

export interface CreateBookingDeps {
  bookings: BookingRepository;
  rooms: RoomRepository;
  users: UserRepository;
  policies: PolicyRepository;
  reminders: ReminderService;
  now?: Clock;
  createId?: IdGenerator;
  createCode?: CodeGenerator;
}

export interface CreateBookingInput {
  userId: string | null;
  roomId: string;
  dateKey: string;
  slot: MinuteRange;
  groupMembers?: string[];
  recurrenceGroupId?: string;
}

export class CreateBookingUseCase {
  private readonly now: Clock;
  private readonly createId: IdGenerator;
  private readonly createCode: CodeGenerator;
  private lock: Promise<void> = Promise.resolve();

  constructor(private readonly deps: CreateBookingDeps) {
    this.now = deps.now ?? defaultClock;
    this.createId = deps.createId ?? defaultIdGenerator;
    this.createCode = deps.createCode ?? defaultCodeGenerator;
  }

  async execute({
    userId,
    roomId,
    dateKey,
    slot,
    groupMembers,
    recurrenceGroupId,
  }: CreateBookingInput): Promise<CreateBookingResult> {
    const reserved = await this.runExclusive(async (): Promise<
      | { ok: true; booking: Booking; user: User; room: Room; reminderMinutes: number }
      | { ok: false; reason: Extract<CreateBookingResult, { ok: false }>['reason'] }
    > => {
      const user = userId ? await this.deps.users.findById(userId) : undefined;
      if (!user || !can(user.role, 'booking.create')) return { ok: false, reason: 'forbidden' };
      if (getPresence(user) === 'inactive') return { ok: false, reason: 'inactive' };

      const room = await this.deps.rooms.findById(roomId);
      if (!room) return { ok: false, reason: 'room_not_found' };

      const policy = await this.deps.policies.get();
      const currentTime = this.now();
      if (!isWithinBookingHorizon(dateKey, currentTime)) return { ok: false, reason: 'too_far' };
      const rangeRejection = validateBookingRange(slot, policy);
      if (rangeRejection) return { ok: false, reason: rangeRejection };

      // Re-checked inside the critical section so simultaneous or stale requests cannot double-book.
      const allBookings = await this.deps.bookings.getAll();
      const availability = getSlotAvailability({
        room,
        dateKey,
        slot,
        bookings: allBookings,
        userId: user.id,
        policy,
        now: currentTime,
      });
      if (availability !== 'available') return { ok: false, reason: availability };

      const normalizedMembers = normalizeGroupMembers(groupMembers);
      const booking: Booking = {
        id: this.createId('booking'),
        code: this.createCode(),
        roomId,
        userId: user.id,
        dateKey,
        startMinutes: slot.startMinutes,
        endMinutes: slot.endMinutes,
        status: 'confirmed',
        createdAt: currentTime.getTime(),
        groupMembers: normalizedMembers.length > 0 ? normalizedMembers : undefined,
        recurrenceGroupId: recurrenceGroupId || undefined,
      };
      try {
        await this.deps.bookings.add(booking);
      } catch (error) {
        if (error instanceof BookingConflictError) return { ok: false, reason: 'booked' };
        if (error instanceof PermissionDeniedError) return { ok: false, reason: 'forbidden' };
        throw error;
      }
      return { ok: true, booking, user, room, reminderMinutes: policy.reminderMinutes };
    });

    if (!reserved.ok) return reserved;

    const { booking, user, room, reminderMinutes } = reserved;
    let notificationId: string | null = null;
    if (receivesNotifications(user)) {
      try {
        notificationId = await this.deps.reminders.scheduleCheckInReminder(booking, room, reminderMinutes);
      } catch {
        // OS reminder failure must not fail an already-persisted booking.
        notificationId = null;
      }
    }
    if (!notificationId) return { ok: true, booking };

    // Guard against concurrent cancellation or presence change while scheduling the OS notification.
    const [latestBooking, latestUser] = await Promise.all([
      this.deps.bookings.findById(booking.id),
      this.deps.users.findById(user.id),
    ]);
    if (!latestBooking || latestBooking.status !== 'confirmed' || !latestUser || !receivesNotifications(latestUser)) {
      await this.deps.reminders.cancelReminder(notificationId).catch(() => undefined);
      return { ok: true, booking: latestBooking ?? booking };
    }

    const withReminder: Booking = { ...latestBooking, notificationId };
    await this.deps.bookings.update(booking.id, { notificationId });
    return { ok: true, booking: withReminder };
  }

  private async runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.lock;
    let release!: () => void;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  }
}

export { CreateBookingUseCase as CreateBooking };
