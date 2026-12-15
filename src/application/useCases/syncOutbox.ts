import { AlreadySyncedError, BookingConflictError, PermissionDeniedError } from '../../domain/errors';
import {
  computeRetryBackoffMs,
  type CreateBookingOutboxPayload,
  type OutboxMutation,
  type UpdateBookingStatusOutboxPayload,
} from '../../domain/outbox';
import type { BookingRepository, ConnectivityService, OutboxRepository } from '../../domain/repositories';
import { defaultClock, type Clock } from './types';

export interface SyncOutboxDeps {
  outbox: OutboxRepository;
  remoteBookings: Pick<BookingRepository, 'add' | 'update'>;
  connectivity: ConnectivityService;
  onConflict?: (mutation: OutboxMutation) => Promise<void> | void;
  onPermissionDenied?: (mutation: OutboxMutation) => Promise<void> | void;
  onSynced?: (mutation: OutboxMutation) => Promise<void> | void;
  now?: Clock;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
}

export interface SyncOutboxSummary {
  synced: number;
  conflicts: number;
  failed: number;
  deferred: number;
  skippedOffline: boolean;
}

export class SyncOutboxUseCase {
  private readonly now: Clock;
  private inflight: Promise<SyncOutboxSummary> | null = null;

  constructor(private readonly deps: SyncOutboxDeps) {
    this.now = deps.now ?? defaultClock;
  }

  execute(options?: { force?: boolean }): Promise<SyncOutboxSummary> {
    if (this.inflight) return this.inflight;
    this.inflight = this.run(options?.force ?? false).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async run(force: boolean): Promise<SyncOutboxSummary> {
    const summary: SyncOutboxSummary = {
      synced: 0,
      conflicts: 0,
      failed: 0,
      deferred: 0,
      skippedOffline: false,
    };

    const online = await this.deps.connectivity.isOnline();
    const all = await this.deps.outbox.getAll();
    const pending = all
      .filter((item) => item.status === 'pending' || item.status === 'syncing')
      .sort((a, b) => a.createdAt - b.createdAt);

    if (!online) {
      summary.skippedOffline = true;
      summary.deferred = pending.length;
      return summary;
    }

    const blockedBookingIds = new Set<string>();
    const abortedCreateBookingIds = new Set<string>();

    for (const mutation of pending) {
      // If the booking creation permanently failed, drop any dependent follow-up status mutations.
      if (abortedCreateBookingIds.has(mutation.bookingId)) {
        await this.deps.outbox.remove(mutation.id);
        continue;
      }

      // Preserve per-booking causal ordering: wait if an earlier mutation for this booking is deferred.
      if (blockedBookingIds.has(mutation.bookingId)) {
        summary.deferred += 1;
        continue;
      }

      const currentMs = this.now().getTime();
      if (!force && mutation.nextRetryAt > currentMs) {
        blockedBookingIds.add(mutation.bookingId);
        summary.deferred += 1;
        continue;
      }

      await this.deps.outbox.update(mutation.id, { status: 'syncing' });

      try {
        await this.applyMutation(mutation);
        await this.deps.outbox.remove(mutation.id);
        await this.deps.onSynced?.(mutation);
        summary.synced += 1;
      } catch (error) {
        if (error instanceof AlreadySyncedError) {
          // Idempotent replay: server already has this operation.
          await this.deps.outbox.remove(mutation.id);
          await this.deps.onSynced?.(mutation);
          summary.synced += 1;
          continue;
        }

        if (error instanceof BookingConflictError) {
          const updated: OutboxMutation = {
            ...mutation,
            status: 'conflict',
            attempts: mutation.attempts + 1,
            lastError: error.message,
          };
          await this.deps.outbox.update(mutation.id, {
            status: 'conflict',
            attempts: updated.attempts,
            lastError: updated.lastError,
          });
          if (mutation.action === 'create_booking') abortedCreateBookingIds.add(mutation.bookingId);
          else blockedBookingIds.add(mutation.bookingId);
          await this.deps.onConflict?.(updated);
          summary.conflicts += 1;
          continue;
        }

        if (error instanceof PermissionDeniedError) {
          const updated: OutboxMutation = {
            ...mutation,
            status: 'failed',
            attempts: mutation.attempts + 1,
            lastError: error.message,
          };
          await this.deps.outbox.update(mutation.id, {
            status: 'failed',
            attempts: updated.attempts,
            lastError: updated.lastError,
          });
          if (mutation.action === 'create_booking') abortedCreateBookingIds.add(mutation.bookingId);
          else blockedBookingIds.add(mutation.bookingId);
          await this.deps.onPermissionDenied?.(updated);
          summary.failed += 1;
          continue;
        }

        // Transient network / server failure: retry with exponential backoff.
        const attempts = mutation.attempts + 1;
        const delayMs = computeRetryBackoffMs(attempts, this.deps.backoffBaseMs, this.deps.backoffMaxMs);
        await this.deps.outbox.update(mutation.id, {
          status: 'pending',
          attempts,
          nextRetryAt: this.now().getTime() + delayMs,
          lastError: error instanceof Error ? error.message : 'Network error',
        });
        blockedBookingIds.add(mutation.bookingId);
        summary.deferred += 1;
      }
    }

    return summary;
  }

  private async applyMutation(mutation: OutboxMutation): Promise<void> {
    if (mutation.action === 'create_booking') {
      const payload = mutation.payload as CreateBookingOutboxPayload;
      await this.deps.remoteBookings.add(payload.booking);
      return;
    }

    const payload = mutation.payload as UpdateBookingStatusOutboxPayload;
    await this.deps.remoteBookings.update(mutation.bookingId, {
      status: payload.status,
      checkedInAt: payload.checkedInAt,
    });
  }
}

export { SyncOutboxUseCase as SyncOutbox };
