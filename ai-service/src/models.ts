import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
  type FeatureExtractionPipeline,
  type TextClassificationPipeline,
  type ZeroShotClassificationPipeline,
} from '@huggingface/transformers';

import type { ServiceConfig } from './config.ts';

// Containers (Hugging Face Spaces) may not allow writes inside node_modules, the library default.
if (process.env.AI_MODEL_CACHE_DIR) env.cacheDir = process.env.AI_MODEL_CACHE_DIR;

/**
 * Lazily created model pipelines. Each model is downloaded from the Hugging Face Hub on first use
 * and cached on disk, so the first request per model is slow (download + ONNX session) and later
 * ones are not. The promise is cached, not the result, so concurrent first requests share one load.
 */
export class ModelRegistry {
  private asr?: Promise<AutomaticSpeechRecognitionPipeline>;
  private intent?: Promise<ZeroShotClassificationPipeline>;
  private embedding?: Promise<FeatureExtractionPipeline>;
  private fineTuned?: Promise<TextClassificationPipeline>;

  private readonly config: ServiceConfig;

  constructor(config: ServiceConfig) {
    this.config = config;
    env.localModelPath = config.localModelsDir;
  }

  speechRecognizer(): Promise<AutomaticSpeechRecognitionPipeline> {
    this.asr ??= this.load(() =>
      pipeline('automatic-speech-recognition', this.config.asrModel, {
        // Quantising the encoder hurts Whisper accuracy noticeably; the merged decoder tolerates q8.
        dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
      }),
    () => { this.asr = undefined; });
    return this.asr;
  }

  intentClassifier(): Promise<ZeroShotClassificationPipeline> {
    this.intent ??= this.load(
      () => pipeline('zero-shot-classification', this.config.intentModel, { dtype: 'q8' }),
      () => { this.intent = undefined; },
    );
    return this.intent;
  }

  /** The classifier fine-tuned in ml/ and exported to `<localModelsDir>/<fineTunedIntentModel>`. */
  fineTunedIntentClassifier(): Promise<TextClassificationPipeline> {
    this.fineTuned ??= this.load(
      () => pipeline('text-classification', this.config.fineTunedIntentModel, { dtype: 'q8', local_files_only: true }),
      () => { this.fineTuned = undefined; },
    );
    return this.fineTuned;
  }

  embedder(): Promise<FeatureExtractionPipeline> {
    this.embedding ??= this.load(
      () => pipeline('feature-extraction', this.config.embeddingModel, { dtype: 'q8' }),
      () => { this.embedding = undefined; },
    );
    return this.embedding;
  }

  /** A failed load (e.g. the Hub was unreachable) is forgotten so the next request retries it. */
  private load<T>(create: () => Promise<T>, reset: () => void): Promise<T> {
    return create().catch((error: unknown) => {
      reset();
      throw error;
    });
  }
}
