import { receivesNotifications } from '../../domain/permissions';
import type {
  BookingRepository,
  PolicyRepository,
  ReminderService,
  RoomRepository,
  UserRepository,
} from '../../domain/repositories';
import type { Presence } from '../../domain/types';

export interface ChangePresenceDeps {
  bookings: BookingRepository;
  rooms: RoomRepository;
  users: UserRepository;
  policies: PolicyRepository;
  reminders: ReminderService;
}

export interface ChangePresenceInput {
  userId: string | null;
  presence: Presence;
}

export class ChangePresenceUseCase {
  constructor(private readonly deps: ChangePresenceDeps) {}

  async execute({ userId, presence }: ChangePresenceInput): Promise<void> {
    const user = userId ? await this.deps.users.findById(userId) : undefined;
    if (!user) return;

    await this.deps.users.update(user.id, { presence });

    const allBookings = await this.deps.bookings.getAll();
    const upcoming = allBookings.filter((item) => item.userId === user.id && item.status === 'confirmed');

    if (!receivesNotifications({ presence })) {
      // Busy or inactive: pull every pending reminder so the app stays silent.
      for (const booking of upcoming.filter((item) => item.notificationId)) {
        await this.deps.bookings.update(booking.id, { notificationId: undefined });
        await this.deps.reminders.cancelReminder(booking.notificationId);
      }
      return;
    }

    // Back online: restore reminders that were pulled or never scheduled.
    const rooms = await this.deps.rooms.getAll();
    const { reminderMinutes } = await this.deps.policies.get();
    for (const booking of upcoming.filter((item) => !item.notificationId)) {
      const room = rooms.find((candidate) => candidate.id === booking.roomId);
      if (!room) continue;
      const notificationId = await this.deps.reminders.scheduleCheckInReminder(booking, room, reminderMinutes);
      if (notificationId) {
        await this.deps.bookings.update(booking.id, { notificationId });
      }
    }
  }
}
