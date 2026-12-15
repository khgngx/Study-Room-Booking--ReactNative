import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

import { translate } from '../presentation/i18n';
import { dateFromKey, formatRange } from '../domain/time';
import type { Booking, Room } from '../domain/types';

const CHANNEL_ID = 'check-in-reminders';
const supported = Platform.OS !== 'web';

export function configureNotifications(): void {
  if (!supported) return;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensurePermission(): Promise<boolean> {
  if (!supported) return false;
  if (Platform.OS === 'android') {
    await setNotificationChannelAsync(CHANNEL_ID, {
      name: translate('Nhắc giờ check-in'),
      importance: AndroidImportance.HIGH,
    });
  }
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await requestPermissionsAsync()).granted;
}

/**
 * Schedules the check-in reminder. Returns null when there is nothing to schedule:
 * permission denied, unsupported platform, or the reminder time has already passed.
 */
export async function scheduleCheckInReminder(
  booking: Pick<Booking, 'id' | 'dateKey' | 'startMinutes' | 'endMinutes'>,
  room: Pick<Room, 'code'>,
  minutesBefore: number,
): Promise<string | null> {
  try {
    const fireAt = dateFromKey(booking.dateKey, booking.startMinutes - minutesBefore);
    if (fireAt.getTime() <= Date.now()) return null;
    if (!(await ensurePermission())) return null;
    return await scheduleNotificationAsync({
      content: {
        title: translate(`Sắp đến giờ check-in phòng ${room.code}`),
        body: translate(`Ca ${formatRange(booking.startMinutes, booking.endMinutes)} bắt đầu sau ${minutesBefore} phút. Mở mã QR để check-in.`),
        data: { bookingId: booking.id },
      },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: fireAt, channelId: CHANNEL_ID },
    });
  } catch {
    return null;
  }
}

export async function cancelReminder(notificationId: string | undefined): Promise<void> {
  if (!supported || !notificationId) return;
  try {
    await cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Notification may already have fired or been dismissed by the OS.
  }
}

/** Dev helper for demos: fires a sample reminder after a few seconds. */
export async function sendTestReminder(seconds = 10): Promise<boolean> {
  try {
    if (!(await ensurePermission())) return false;
    await scheduleNotificationAsync({
      content: { title: translate('Sắp đến giờ check-in phòng A101'), body: translate('Đây là thông báo thử.') },
      trigger: { type: SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: CHANNEL_ID },
    });
    return true;
  } catch {
    return false;
  }
}
