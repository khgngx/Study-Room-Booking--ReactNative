import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Runtime settings, read once from the environment. Every model id can be swapped without a code
 * change, e.g. AI_ASR_MODEL=onnx-community/whisper-base for ~2x faster but much weaker Vietnamese.
 */
export interface ServiceConfig {
  port: number;
  allowedOrigin: string;
  asrModel: string;
  /** `finetuned`: the classifier trained by ml/train_intent_classifier.py; `zeroshot`: mDeBERTa NLI. */
  intentBackend: 'finetuned' | 'zeroshot';
  intentModel: string;
  /** Folder name of the fine-tuned model inside `localModelsDir`. */
  fineTunedIntentModel: string;
  localModelsDir: string;
  embeddingModel: string;
  /** Largest request body accepted, in bytes. Ten seconds of 16 kHz mono WAV is ~320 KB. */
  maxAudioBytes: number;
  /** ffmpeg binary used to decode non-WAV audio (Android AAC/MP4). Missing → those requests get 415. */
  ffmpegPath: string;
  maxJsonBytes: number;
}

function readInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Environment variable ${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

const DEFAULT_LOCAL_MODELS_DIR = fileURLToPath(new URL('../models/', import.meta.url));

function readIntentBackend(localModelsDir: string, fineTunedModel: string): ServiceConfig['intentBackend'] {
  const raw = process.env.AI_INTENT_BACKEND;
  if (raw === 'finetuned' || raw === 'zeroshot') return raw;
  if (raw) throw new Error(`AI_INTENT_BACKEND must be "finetuned" or "zeroshot", got "${raw}"`);
  // Prefer the trained classifier whenever its weights are present.
  return existsSync(`${localModelsDir}/${fineTunedModel}/onnx/model_quantized.onnx`) ? 'finetuned' : 'zeroshot';
}

export function loadConfig(): ServiceConfig {
  const localModelsDir = process.env.AI_LOCAL_MODELS_DIR ?? DEFAULT_LOCAL_MODELS_DIR;
  const fineTunedIntentModel = process.env.AI_FINETUNED_INTENT_MODEL ?? 'intent-classifier';
  return {
    // 7860 is the port Hugging Face Docker Spaces route traffic to.
    port: readInteger('PORT', 7860),
    allowedOrigin: process.env.AI_ALLOWED_ORIGIN ?? '*',
    asrModel: process.env.AI_ASR_MODEL ?? 'onnx-community/whisper-small',
    intentBackend: readIntentBackend(localModelsDir, fineTunedIntentModel),
    intentModel: process.env.AI_INTENT_MODEL ?? 'Xenova/mDeBERTa-v3-base-xnli-multilingual-nli-2mil7',
    fineTunedIntentModel,
    localModelsDir,
    embeddingModel: process.env.AI_EMBEDDING_MODEL ?? 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
    maxAudioBytes: readInteger('AI_MAX_AUDIO_BYTES', 4 * 1024 * 1024),
    ffmpegPath: process.env.AI_FFMPEG_PATH ?? 'ffmpeg',
    maxJsonBytes: readInteger('AI_MAX_JSON_BYTES', 256 * 1024),
  };
}
