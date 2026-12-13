import type { BookingRepository, ReminderService } from '../../domain/repositories';
import { dateFromKey } from '../../domain/time';
import { defaultClock, type Clock } from './types';

export interface CancelUpcomingForRoomDeps {
  bookings: BookingRepository;
  reminders?: ReminderService;
  now?: Clock;
}

export interface CancelUpcomingForRoomInput {
  roomId: string;
}

export class CancelUpcomingForRoomUseCase {
  private readonly now: Clock;

  constructor(private readonly deps: CancelUpcomingForRoomDeps) {
    this.now = deps.now ?? defaultClock;
  }

  async execute({ roomId }: CancelUpcomingForRoomInput): Promise<void> {
    const nowMs = this.now().getTime();
    const allBookings = await this.deps.bookings.getAll();
    const cancelledNotificationIds: string[] = [];

    const next = allBookings.map((item) => {
      const shouldCancel =
        item.roomId === roomId &&
        item.status === 'confirmed' &&
        dateFromKey(item.dateKey, item.endMinutes).getTime() > nowMs;
      if (!shouldCancel) return item;
      if (item.notificationId) cancelledNotificationIds.push(item.notificationId);
      return { ...item, status: 'cancelled' as const, notificationId: undefined };
    });

    await this.deps.bookings.saveAll(next);
    if (this.deps.reminders) {
      for (const notificationId of cancelledNotificationIds) {
        await this.deps.reminders.cancelReminder(notificationId);
      }
    }
  }
}
