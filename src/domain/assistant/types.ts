import type { Building, Equipment, RoomType } from '../types';

export const ASSISTANT_INTENTS = ['book_room', 'find_room', 'cancel_booking', 'view_bookings', 'other'] as const;
export type AssistantIntent = (typeof ASSISTANT_INTENTS)[number];

/** Where an answer came from: a Hugging Face model, or the offline rule baseline. */
export type InferenceSource = 'model' | 'rules';

export interface IntentPrediction {
  intent: AssistantIntent;
  /** 0–1. For the rule baseline this is a fixed confidence per matched keyword family. */
  confidence: number;
}

/** What the command says about the booking. Every field is optional: people rarely say all of it. */
export interface BookingSlots {
  dateKey?: string;
  startMinutes?: number;
  endMinutes?: number;
  /** "trong 2 tiếng" without an end time. */
  durationMinutes?: number;
  partySize?: number;
  building?: Building;
  roomType?: RoomType;
  roomCode?: string;
  equipment: Equipment[];
}

export interface RankedRoom {
  roomId: string;
  /** Cosine similarity from the embedding model, or a 0–1 keyword overlap from the fallback. */
  score: number;
}

/** Audio formats the AI service accepts: WAV everywhere; AAC/MP4 (Android) when it has ffmpeg. */
export type VoiceMimeType = 'audio/wav' | 'audio/mp4';

/** A recorded voice command. */
export interface VoiceClip {
  bytes: Uint8Array;
  mimeType: VoiceMimeType;
}
