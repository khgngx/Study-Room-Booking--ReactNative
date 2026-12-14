import type { IntentPrediction, RankedRoom, VoiceClip } from './types';

export interface SearchDocument {
  id: string;
  text: string;
}

/**
 * The three Hugging Face models the assistant uses, behind one boundary so the pipeline can run
 * against the HTTP service, a fake in tests, or nothing at all (rule baseline only).
 */
export interface AiService {
  /** Speech-to-text (Whisper). */
  transcribe(clip: VoiceClip): Promise<string>;
  /** Intent from the service's model (fine-tuned XLM-R, or zero-shot mDeBERTa). This is the plan's `IntentParser`. */
  classifyIntent(text: string): Promise<IntentPrediction>;
  /** Semantic similarity of `query` to each document (multilingual MiniLM embeddings), best first. */
  rankDocuments(query: string, documents: SearchDocument[]): Promise<RankedRoom[]>;
}
