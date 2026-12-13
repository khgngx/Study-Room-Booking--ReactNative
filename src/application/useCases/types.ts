import type { CheckInRejection } from '../../domain/checkin';
import type { RangeRejection, SlotAvailability } from '../../domain/conflict';
import type { Booking } from '../../domain/types';

export type BookingFailure =
  | Exclude<SlotAvailability, 'available'>
  | RangeRejection
  | 'too_far'
  | 'forbidden'
  | 'inactive'
  | 'room_not_found';

export type CreateBookingResult = { ok: true; booking: Booking } | { ok: false; reason: BookingFailure };

export type CancelBookingFailure = 'unauthenticated' | 'inactive' | 'not_found' | 'forbidden' | 'not_confirmed';
export type CancelBookingResult = { ok: true } | { ok: false; reason: CancelBookingFailure };

export type StaffActionResult =
  | { ok: true }
  | { ok: false; reason: CheckInRejection | 'forbidden' | 'inactive' | 'not_started' };

export type Clock = () => Date;
export type IdGenerator = (prefix: string) => string;
export type CodeGenerator = () => string;

export const defaultClock: Clock = () => new Date();

export const defaultIdGenerator: IdGenerator = (prefix) =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const defaultCodeGenerator: CodeGenerator = () =>
  Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, '0');
