import type { AiService, SearchDocument } from '../../domain/assistant/ports';
import { ASSISTANT_INTENTS, type AssistantIntent, type IntentPrediction, type RankedRoom, type VoiceClip } from '../../domain/assistant/types';

export class AiServiceError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiServiceError';
  }
}

export interface HttpAiServiceOptions {
  /** Text endpoints answer in well under a second once warm; this covers a cold Space. */
  textTimeoutMs?: number;
  /** Whisper-small on CPU needs about 1 s per 5 s of speech, plus upload. */
  speechTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIntent = (value: unknown): value is AssistantIntent =>
  typeof value === 'string' && (ASSISTANT_INTENTS as readonly string[]).includes(value);

/** Talks to ai-service/ over HTTP. Every call is bounded by a timeout and its response is validated. */
export class HttpAiService implements AiService {
  private readonly textTimeoutMs: number;
  private readonly speechTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly baseUrl: string,
    options: HttpAiServiceOptions = {},
  ) {
    this.textTimeoutMs = options.textTimeoutMs ?? 15_000;
    this.speechTimeoutMs = options.speechTimeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async transcribe(clip: VoiceClip): Promise<string> {
    // A standalone ArrayBuffer: the Uint8Array may be a view into a larger buffer.
    const body = clip.bytes.buffer.slice(clip.bytes.byteOffset, clip.bytes.byteOffset + clip.bytes.byteLength) as ArrayBuffer;
    const payload = await this.request('/v1/transcribe?language=vi', { 'Content-Type': clip.mimeType }, body, this.speechTimeoutMs);
    if (!isRecord(payload) || typeof payload.text !== 'string') throw new AiServiceError('Malformed transcription response.');
    return payload.text;
  }

  async classifyIntent(text: string): Promise<IntentPrediction> {
    const payload = await this.postJson('/v1/intent', { text });
    if (!isRecord(payload) || !isIntent(payload.intent) || typeof payload.confidence !== 'number') {
      throw new AiServiceError('Malformed intent response.');
    }
    return { intent: payload.intent, confidence: payload.confidence };
  }

  async rankDocuments(query: string, documents: SearchDocument[]): Promise<RankedRoom[]> {
    const payload = await this.postJson('/v1/rank', { query, documents });
    if (!isRecord(payload) || !Array.isArray(payload.results)) throw new AiServiceError('Malformed ranking response.');
    return payload.results.map((item): RankedRoom => {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.score !== 'number') {
        throw new AiServiceError('Malformed ranking entry.');
      }
      return { roomId: item.id, score: item.score };
    });
  }

  private postJson(path: string, body: unknown): Promise<unknown> {
    return this.request(path, { 'Content-Type': 'application/json' }, JSON.stringify(body), this.textTimeoutMs);
  }

  private async request(path: string, headers: Record<string, string>, body: BodyInit, timeoutMs: number): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, { method: 'POST', headers, body, signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) throw new AiServiceError(`AI service did not answer ${path} within ${timeoutMs} ms.`);
      throw new AiServiceError(`AI service unreachable at ${this.baseUrl}: ${(error as Error).message}`);
    } finally {
      clearTimeout(timer);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AiServiceError(`AI service returned non-JSON for ${path} (HTTP ${response.status}).`, response.status);
    }
    if (!response.ok) {
      const detail = isRecord(payload) && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`;
      throw new AiServiceError(detail, response.status);
    }
    return payload;
  }
}
