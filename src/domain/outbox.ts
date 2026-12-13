import type { Booking, BookingStatus } from './types';

export type OutboxAction = 'create_booking' | 'cancel_booking' | 'check_in' | 'mark_no_show';
export type OutboxStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface CreateBookingOutboxPayload {
  booking: Booking;
}

export interface UpdateBookingStatusOutboxPayload {
  status: BookingStatus;
  checkedInAt?: number;
}

export type OutboxPayload = CreateBookingOutboxPayload | UpdateBookingStatusOutboxPayload;

export interface OutboxMutation {
  /** Deterministic idempotency key so retries never duplicate operations on the server. */
  id: string;
  action: OutboxAction;
  bookingId: string;
  payload: OutboxPayload;
  status: OutboxStatus;
  attempts: number;
  createdAt: number;
  nextRetryAt: number;
  lastError?: string;
}

export const DEFAULT_BACKOFF_BASE_MS = 1_500;
export const DEFAULT_BACKOFF_MAX_MS = 60_000;

/** Exponential backoff capped at `maxMs` (1.5s, 3s, 6s, 12s, 24s, 48s, 60s). */
export function computeRetryBackoffMs(
  attempts: number,
  baseMs = DEFAULT_BACKOFF_BASE_MS,
  maxMs = DEFAULT_BACKOFF_MAX_MS,
): number {
  const exponent = Math.max(0, attempts - 1);
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export function createOutboxId(action: OutboxAction, bookingId: string): string {
  return `${action}:${bookingId}`;
}
