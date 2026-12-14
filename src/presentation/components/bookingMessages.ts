import { BOOKING_HORIZON_DAYS, MIN_BOOKING_MINUTES } from '../../domain/conflict';
import { formatDuration } from '../../domain/time';
import type { Policy } from '../../domain/types';
import type { CreateBookingResult } from '../store/useBookingStore';
import { READ_ONLY_MESSAGE } from './labels';

export type BookingFailure = Extract<CreateBookingResult, { ok: false }>['reason'];

export const formatOpeningHours = (policy: Policy) => policy.openingWindows.map((window) => `${window.start} – ${window.end}`).join(', ');

/** Why a booking was refused, in words a student can act on. Shared by room detail and the assistant. */
export function bookingFailureMessage(reason: BookingFailure, policy: Policy): string {
  switch (reason) {
    case 'maintenance':
      return 'Phòng đang bảo trì nên chưa thể đặt.';
    case 'past':
      return 'Giờ bắt đầu đã qua. Vui lòng chọn giờ muộn hơn.';
    case 'mine':
      return 'Bạn đã đặt phòng này trong khoảng giờ đó rồi.';
    case 'booked':
      return 'Khoảng giờ này trùng với lượt đặt của người khác.';
    case 'user_overlap':
      return 'Bạn đã có phòng khác trong khoảng giờ này.';
    case 'daily_limit':
      return `Bạn đã đặt đủ ${policy.maxBookingsPerDay} ca cho ngày này.`;
    case 'too_short':
      return `Mỗi ca cần ít nhất ${MIN_BOOKING_MINUTES} phút và giờ kết thúc phải sau giờ bắt đầu.`;
    case 'too_long':
      return `Mỗi ca tối đa ${formatDuration(policy.slotMinutes)}.`;
    case 'too_far':
      return `Chỉ đặt trước được tối đa ${BOOKING_HORIZON_DAYS} ngày.`;
    case 'outside_hours':
      return `Chỉ đặt được trọn trong một khoảng mở cửa: ${formatOpeningHours(policy)}.`;
    case 'forbidden':
      return 'Chỉ tài khoản sinh viên mới đặt được phòng.';
    case 'inactive':
      return READ_ONLY_MESSAGE;
    case 'room_not_found':
      return 'Phòng này không còn tồn tại.';
  }
}

