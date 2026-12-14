import {
  classifyIntentByRules,
  combineIntent,
  describeRoomForSearch,
  extractBookingSlots,
  filterRoomsBySlots,
  rankRoomsLexically,
  type AiService,
  type BookingSlots,
  type InferenceSource,
  type IntentPrediction,
  type RankedRoom,
  type VoiceClip,
} from '../../domain/assistant';
import { getSlotAvailability, validateBookingRange, type MinuteRange, type RangeRejection, type SlotAvailability } from '../../domain/conflict';
import { can } from '../../domain/permissions';
import type { BookingRepository, PolicyRepository, RoomRepository, UserRepository } from '../../domain/repositories';
import { generateSlots } from '../../domain/slots';
import { addDays, minutesOfDay, toDateKey } from '../../domain/time';
import type { Booking, Policy, Room } from '../../domain/types';
import { defaultClock, type Clock } from './types';

export type AssistantStepName = 'transcribe' | 'intent' | 'slots' | 'ranking';

/** One stage of the pipeline, kept so the UI and the report can show which model answered and how fast. */
export interface AssistantStep {
  name: AssistantStepName;
  source: InferenceSource;
  ms: number;
  /** Why the model was skipped and the rules answered instead. */
  fallbackReason?: string;
}

export interface RoomSuggestion {
  room: Room;
  dateKey: string;
  /** Null when no time was asked for and the room has no free slot left that day. */
  slot: MinuteRange | null;
  availability: SlotAvailability | RangeRejection | 'no_free_slot';
  score: number;
}

export type AssistantFailure = 'empty' | 'forbidden' | 'voice_unavailable' | 'transcription_failed' | 'no_speech';

export type AssistantResult =
  | { ok: false; reason: AssistantFailure; steps: AssistantStep[] }
  | {
      ok: true;
      text: string;
      intent: IntentPrediction;
      slots: BookingSlots;
      /** Best rooms for book/find intents, bookable ones first. */
      suggestions: RoomSuggestion[];
      /** The user's matching upcoming bookings, for cancel/view intents. */
      bookings: Booking[];
      steps: AssistantStep[];
    };

export interface RunAssistantDeps {
  /** Null when no AI service is configured: the pipeline then runs on rules alone. */
  ai: AiService | null;
  rooms: RoomRepository;
  bookings: BookingRepository;
  users: UserRepository;
  policies: PolicyRepository;
  now?: Clock;
  /** Monotonic-enough timer for step latencies; injectable for deterministic tests. */
  elapsed?: () => number;
}

export type RunAssistantInput = { userId: string | null } & ({ text: string } | { voice: VoiceClip });

const MAX_SUGGESTIONS = 3;
/** Ranking more rooms than this adds latency without changing the top three. */
const MAX_RANKED_ROOMS = 50;
const DEFAULT_DURATION_MINUTES = 120;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The assistant pipeline: voice -> Whisper -> text -> (intent model ‖ rule slots) -> hard
 * filters -> MiniLM semantic ranking -> availability check -> suggestions the user confirms.
 * Every model stage has a rule-based fallback, so the assistant still works offline; it never
 * books on its own: the screen calls CreateBooking only after the user confirms a suggestion.
 */
export class RunAssistantUseCase {
  private readonly now: Clock;
  private readonly elapsed: () => number;

  constructor(private readonly deps: RunAssistantDeps) {
    this.now = deps.now ?? defaultClock;
    this.elapsed = deps.elapsed ?? (() => Date.now());
  }

  get hasModels(): boolean {
    return this.deps.ai !== null;
  }

  async execute(input: RunAssistantInput): Promise<AssistantResult> {
    const steps: AssistantStep[] = [];
    const user = input.userId ? await this.deps.users.findById(input.userId) : undefined;
    if (!user || !can(user.role, 'booking.create')) return { ok: false, reason: 'forbidden', steps };

    let text: string;
    if ('voice' in input) {
      if (!this.deps.ai) return { ok: false, reason: 'voice_unavailable', steps };
      const started = this.elapsed();
      try {
        text = (await this.deps.ai.transcribe(input.voice)).trim();
      } catch (error) {
        steps.push({ name: 'transcribe', source: 'model', ms: this.elapsed() - started, fallbackReason: errorMessage(error) });
        return { ok: false, reason: 'transcription_failed', steps };
      }
      steps.push({ name: 'transcribe', source: 'model', ms: this.elapsed() - started });
      // The service answers silence (a muted microphone) with an empty transcript.
      if (text.length === 0) return { ok: false, reason: 'no_speech', steps };
    } else {
      text = input.text.trim();
    }
    if (text.length === 0) return { ok: false, reason: 'empty', steps };

    const now = this.now();
    const slotsStarted = this.elapsed();
    const slots = extractBookingSlots(text, now);
    steps.push({ name: 'slots', source: 'rules', ms: this.elapsed() - slotsStarted });

    const [intent, rooms, policy, allBookings] = await Promise.all([
      this.resolveIntent(text, slots, steps),
      this.deps.rooms.getAll(),
      this.deps.policies.get(),
      this.deps.bookings.getAll(),
    ]);

    if (intent.intent === 'cancel_booking' || intent.intent === 'view_bookings') {
      const today = toDateKey(now);
      const bookings = allBookings
        .filter((booking) => booking.userId === user.id && booking.status === 'confirmed' && booking.dateKey >= today)
        .filter((booking) => intent.intent === 'view_bookings' || matchesCancelTarget(booking, slots, rooms))
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.startMinutes - b.startMinutes);
      return { ok: true, text, intent, slots, suggestions: [], bookings, steps };
    }
    if (intent.intent === 'other') return { ok: true, text, intent, slots, suggestions: [], bookings: [], steps };

    const candidates = filterRoomsBySlots(rooms, slots);
    const ranked = await this.rankRooms(text, candidates.slice(0, MAX_RANKED_ROOMS), slots, steps);
    const roomsById = new Map(candidates.map((room) => [room.id, room]));
    const dateKey = resolveDateKey(slots, now);
    const suggestions = ranked
      .map(({ roomId, score }) => {
        const room = roomsById.get(roomId);
        return room ? proposeSlot({ room, score, dateKey, slots, policy, bookings: allBookings, userId: user.id, now }) : undefined;
      })
      .filter((suggestion): suggestion is RoomSuggestion => suggestion !== undefined)
      // Stable sort: bookable rooms first, each group keeping the ranker's order.
      .sort((a, b) => Number(b.availability === 'available') - Number(a.availability === 'available'))
      .slice(0, MAX_SUGGESTIONS);

    return { ok: true, text, intent, slots, suggestions, bookings: [], steps };
  }

  private async resolveIntent(text: string, slots: BookingSlots, steps: AssistantStep[]): Promise<IntentPrediction> {
    const rules = classifyIntentByRules(text, slots);
    const started = this.elapsed();
    let model: IntentPrediction | undefined;
    let fallbackReason: string | undefined;
    if (this.deps.ai) {
      try {
        model = await this.deps.ai.classifyIntent(text);
      } catch (error) {
        fallbackReason = errorMessage(error);
      }
    } else {
      fallbackReason = 'AI service not configured';
    }
    const { prediction, source } = combineIntent(model, rules);
    steps.push({ name: 'intent', source, ms: this.elapsed() - started, ...(fallbackReason ? { fallbackReason } : {}) });
    return prediction;
  }

  private async rankRooms(text: string, rooms: Room[], slots: BookingSlots, steps: AssistantStep[]): Promise<RankedRoom[]> {
    const started = this.elapsed();
    if (this.deps.ai && rooms.length > 0) {
      try {
        const ranked = await this.deps.ai.rankDocuments(
          text,
          rooms.map((room) => ({ id: room.id, text: describeRoomForSearch(room) })),
        );
        steps.push({ name: 'ranking', source: 'model', ms: this.elapsed() - started });
        return ranked;
      } catch (error) {
        const ranked = rankRoomsLexically(text, rooms, slots);
        steps.push({ name: 'ranking', source: 'rules', ms: this.elapsed() - started, fallbackReason: errorMessage(error) });
        return ranked;
      }
    }
    const ranked = rankRoomsLexically(text, rooms, slots);
    steps.push({
      name: 'ranking',
      source: 'rules',
      ms: this.elapsed() - started,
      ...(this.deps.ai ? {} : { fallbackReason: 'AI service not configured' }),
    });
    return ranked;
  }
}

/** No date said: today, unless the time asked for has already passed today. */
function resolveDateKey(slots: BookingSlots, now: Date): string {
  if (slots.dateKey) return slots.dateKey;
  if (slots.startMinutes !== undefined && slots.startMinutes <= minutesOfDay(now)) return toDateKey(addDays(now, 1));
  return toDateKey(now);
}

function matchesCancelTarget(booking: Booking, slots: BookingSlots, rooms: readonly Room[]): boolean {
  if (slots.dateKey && booking.dateKey !== slots.dateKey) return false;
  if (slots.roomCode && rooms.find((room) => room.id === booking.roomId)?.code !== slots.roomCode) return false;
  if (slots.startMinutes !== undefined && booking.startMinutes !== slots.startMinutes) return false;
  return true;
}

interface ProposeInput {
  room: Room;
  score: number;
  dateKey: string;
  slots: BookingSlots;
  policy: Policy;
  bookings: Booking[];
  userId: string;
  now: Date;
}

/** The asked-for time if there is one, else the room's first free generated slot that day. */
function proposeSlot({ room, score, dateKey, slots, policy, bookings, userId, now }: ProposeInput): RoomSuggestion {
  const check = (slot: MinuteRange) =>
    validateBookingRange(slot, policy) ?? getSlotAvailability({ room, dateKey, slot, bookings, userId, policy, now });

  if (slots.startMinutes !== undefined) {
    const duration = slots.durationMinutes ?? Math.min(DEFAULT_DURATION_MINUTES, policy.slotMinutes);
    const slot = { startMinutes: slots.startMinutes, endMinutes: slots.endMinutes ?? slots.startMinutes + duration };
    return { room, dateKey, slot, availability: check(slot), score };
  }
  const free = generateSlots(policy).find((slot) => check(slot) === 'available');
  return free
    ? { room, dateKey, slot: { startMinutes: free.startMinutes, endMinutes: free.endMinutes }, availability: 'available', score }
    : { room, dateKey, slot: null, availability: 'no_free_slot', score };
}

export { RunAssistantUseCase as RunAssistant };
