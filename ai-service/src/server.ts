import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { AudioFormatError, decodeWav, loudestFrameRms, WHISPER_SAMPLE_RATE } from './audio.ts';
import { collapseRepeatedPhrases } from './transcript.ts';
import { TranscoderUnavailableError, transcodeToPcm } from './transcode.ts';
import { loadConfig, type ServiceConfig } from './config.ts';
import { classifyIntent, classifyIntentFineTuned } from './intent.ts';
import { ModelRegistry } from './models.ts';
import { EmbeddingCache, rankDocuments } from './rank.ts';
import { parseIntentRequest, parseRankRequest, parseTranscribeLanguage, RequestError } from './validation.ts';

/** Voice commands are short; 30 s is also Whisper's native window, so no chunking is needed. */
const MAX_AUDIO_SECONDS = 30;
/**
 * About -50 dBFS for the loudest 30 ms frame. Deliberately low: it only catches a muted or blocked
 * microphone (which measures ~0), and leaves anything louder, quiet speech included, to Whisper.
 */
const SILENCE_RMS = 0.003;

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function readBody(request: IncomingMessage, limit: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    request.on('data', (chunk: Buffer) => {
      if (tooLarge) return; // Drain the rest without buffering it, so the 413 can still be sent.
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, `Request body exceeds ${limit} bytes.`));
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!tooLarge) resolve(new Uint8Array(Buffer.concat(chunks)));
    });
    request.on('error', reject);
  });
}

async function readJson(request: IncomingMessage, limit: number): Promise<unknown> {
  const body = await readBody(request, limit);
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
}

function send(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

export function createAiServer(config: ServiceConfig, models = new ModelRegistry(config)) {
  const embeddingCache = new EmbeddingCache();

  async function route(request: IncomingMessage, url: URL): Promise<unknown> {
    const key = `${request.method} ${url.pathname}`;
    switch (key) {
      case 'GET /health':
        return {
          status: 'ok',
          models: {
            asr: config.asrModel,
            intent: config.intentBackend === 'finetuned' ? `local:${config.fineTunedIntentModel}` : config.intentModel,
            embedding: config.embeddingModel,
          },
        };
      case 'POST /v1/intent': {
        const { text } = parseIntentRequest(await readJson(request, config.maxJsonBytes));
        return config.intentBackend === 'finetuned'
          ? classifyIntentFineTuned(await models.fineTunedIntentClassifier(), text)
          : classifyIntent(await models.intentClassifier(), text);
      }
      case 'POST /v1/rank': {
        const { query, documents } = parseRankRequest(await readJson(request, config.maxJsonBytes));
        return { results: await rankDocuments(await models.embedder(), embeddingCache, query, documents) };
      }
      case 'POST /v1/transcribe': {
        const contentType = request.headers['content-type'] ?? '';
        const isWav = /^audio\/(wav|wave|x-wav)\b/.test(contentType);
        const isCompressed = /^audio\/(mp4|m4a|x-m4a|aac|mpeg|webm|ogg)\b/.test(contentType);
        if (!isWav && !isCompressed) {
          throw new HttpError(415, 'Send audio as Content-Type: audio/wav (16-bit PCM or 32-bit float), or audio/mp4 (AAC).');
        }
        const language = parseTranscribeLanguage(url.searchParams.get('language'));
        const body = await readBody(request, config.maxAudioBytes);
        const samples = isWav ? decodeWav(body) : await transcodeOrRefuse(body);
        const seconds = samples.length / WHISPER_SAMPLE_RATE;
        if (seconds > MAX_AUDIO_SECONDS) throw new HttpError(413, `Audio is ${seconds.toFixed(1)} s; the limit is ${MAX_AUDIO_SECONDS} s.`);
        if (seconds < 0.3) throw new HttpError(400, 'Audio is too short to contain speech.');
        const durationSeconds = Math.round(seconds * 10) / 10;
        // Whisper invents text for silence (often one phrase on repeat), so a muted or dead
        // microphone is answered with an empty transcript instead of running the model.
        if (loudestFrameRms(samples) < SILENCE_RMS) return { text: '', durationSeconds };
        const recognizer = await models.speechRecognizer();
        const output = await recognizer(samples, language ? { language, task: 'transcribe' } : { task: 'transcribe' });
        const text = collapseRepeatedPhrases((Array.isArray(output) ? output[0] : output).text.trim());
        return { text, durationSeconds };
      }
      default:
        throw new HttpError(404, `No route for ${key}.`);
    }
  }

  async function transcodeOrRefuse(body: Uint8Array): Promise<Float32Array> {
    try {
      return await transcodeToPcm(body, config.ffmpegPath);
    } catch (error) {
      if (error instanceof TranscoderUnavailableError) {
        throw new HttpError(415, 'This server has no ffmpeg, so it only accepts audio/wav.');
      }
      throw error;
    }
  }

  return createServer((request, response) => {
    const startedAt = performance.now();
    const url = new URL(request.url ?? '/', 'http://localhost');
    response.setHeader('Access-Control-Allow-Origin', config.allowedOrigin);
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }

    route(request, url)
      .then((payload) => {
        send(response, 200, payload);
        log(request, url, 200, startedAt);
      })
      .catch((error: unknown) => {
        const status =
          error instanceof HttpError ? error.status
          : error instanceof RequestError || error instanceof AudioFormatError ? 400
          : 500;
        // Request bodies (voice, typed commands) are user content: never logged, only the failure.
        const message = status === 500 ? 'Model inference failed. Try again shortly.' : (error as Error).message;
        if (!response.headersSent) send(response, status, { error: message });
        log(request, url, status, startedAt, status === 500 ? (error as Error) : undefined);
      });
  });
}

function log(request: IncomingMessage, url: URL, status: number, startedAt: number, error?: Error): void {
  const entry = {
    level: error ? 'error' : 'info',
    method: request.method,
    path: url.pathname,
    status,
    ms: Math.round(performance.now() - startedAt),
    ...(error ? { error: error.message } : {}),
  };
  (error ? console.error : console.log)(JSON.stringify(entry));
}

/** Loads every model in the background so the first user request does not pay the download. */
export function warmUp(models: ModelRegistry, config: ServiceConfig): Promise<void> {
  const started = performance.now();
  const loads = [
    ['intent', () => (config.intentBackend === 'finetuned' ? models.fineTunedIntentClassifier() : models.intentClassifier())],
    ['embedding', () => models.embedder()],
    ['asr', () => models.speechRecognizer()],
  ] as const;
  return Promise.all(
    loads.map(([name, load]) =>
      load().then(
        () => console.log(JSON.stringify({ level: 'info', message: `model ready: ${name}`, ms: Math.round(performance.now() - started) })),
        (error: Error) => console.error(JSON.stringify({ level: 'error', message: `model failed to load: ${name}`, error: error.message })),
      ),
    ),
  ).then(() => undefined);
}

if (import.meta.main) {
  const config = loadConfig();
  const models = new ModelRegistry(config);
  createAiServer(config, models).listen(config.port, () => {
    console.log(JSON.stringify({ level: 'info', message: `AI service listening on :${config.port}` }));
    void warmUp(models, config);
  });
}
