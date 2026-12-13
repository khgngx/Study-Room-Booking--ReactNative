import type { MinuteRange } from '../../domain/conflict';
import { buildWeeklyDateKeys } from '../../domain/recurrence';
import type { Booking } from '../../domain/types';
import type { CreateBookingUseCase } from './createBooking';
import { defaultIdGenerator, type BookingFailure, type IdGenerator } from './types';

export interface CreateRecurringBookingInput {
  userId: string | null;
  roomId: string;
  startDateKey: string;
  slot: MinuteRange;
  weeks: number;
  groupMembers?: string[];
}

export interface CreateRecurringBookingResult {
  recurrenceGroupId: string;
  created: Booking[];
  skipped: { dateKey: string; reason: BookingFailure }[];
}

/**
 * Books the same room & time range across consecutive weekly occurrences (up to 4 weeks),
 * skipping any week that violates horizon or conflict rules and reporting each outcome.
 */
export class CreateRecurringBookingUseCase {
  private readonly createId: IdGenerator;

  constructor(
    private readonly createBooking: CreateBookingUseCase,
    createId?: IdGenerator,
  ) {
    this.createId = createId ?? defaultIdGenerator;
  }

  async execute(input: CreateRecurringBookingInput): Promise<CreateRecurringBookingResult> {
    const recurrenceGroupId = this.createId('series');
    const dateKeys = buildWeeklyDateKeys(input.startDateKey, input.weeks);
    const created: Booking[] = [];
    const skipped: { dateKey: string; reason: BookingFailure }[] = [];

    for (const dateKey of dateKeys) {
      const result = await this.createBooking.execute({
        userId: input.userId,
        roomId: input.roomId,
        dateKey,
        slot: input.slot,
        groupMembers: input.groupMembers,
        recurrenceGroupId: dateKeys.length > 1 ? recurrenceGroupId : undefined,
      });
      if (result.ok) created.push(result.booking);
      else skipped.push({ dateKey, reason: result.reason });
    }

    return { recurrenceGroupId, created, skipped };
  }
}
