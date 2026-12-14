/**
 * Downloads and initialises the Hub models (Whisper, MiniLM, zero-shot mDeBERTa), then exits. Run at
 * image build time so a container starts with the weights on disk. The fine-tuned intent classifier
 * is local (models/) and needs no download.
 */
import { loadConfig } from './config.ts';
import { ModelRegistry } from './models.ts';

const models = new ModelRegistry(loadConfig());
const started = performance.now();
await Promise.all([models.intentClassifier(), models.embedder(), models.speechRecognizer()]);
console.log(JSON.stringify({ level: 'info', message: 'hub models cached', ms: Math.round(performance.now() - started) }));
