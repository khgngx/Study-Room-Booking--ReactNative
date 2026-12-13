import type { ReminderService } from '../../domain/repositories';
import type { Booking, Room } from '../../domain/types';
import { cancelReminder, scheduleCheckInReminder } from '../../services/notifications';

export class ExpoReminderService implements ReminderService {
  scheduleCheckInReminder(
    booking: Pick<Booking, 'id' | 'dateKey' | 'startMinutes' | 'endMinutes'>,
    room: Pick<Room, 'code'>,
    minutesBefore: number,
  ): Promise<string | null> {
    return scheduleCheckInReminder(booking, room, minutesBefore);
  }

  cancelReminder(notificationId: string | undefined): Promise<void> {
    return cancelReminder(notificationId);
  }
}
