import { getAiServiceUrl } from '../ai/config';
import { AiServiceError, HttpAiService } from '../ai/HttpAiService';
import { encodeWav } from '../ai/wav';

type FetchCall = { url: string; init: RequestInit };

function fakeFetch(respond: (call: FetchCall) => Response | Promise<Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return respond(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('HttpAiService', () => {
  it('posts the text and validates the intent answer', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json({ intent: 'book_room', confidence: 0.81, scores: {} }));
    const service = new HttpAiService('https://ai.example', { fetchImpl });

    await expect(service.classifyIntent('đặt phòng')).resolves.toEqual({ intent: 'book_room', confidence: 0.81 });
    expect(calls[0].url).toBe('https://ai.example/v1/intent');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ text: 'đặt phòng' });
  });

  it('maps ranked ids back to room ids', async () => {
    const { fetchImpl } = fakeFetch(() => json({ results: [{ id: 'room-b', score: 0.7 }, { id: 'room-a', score: 0.2 }] }));
    const service = new HttpAiService('https://ai.example', { fetchImpl });

    await expect(service.rankDocuments('q', [{ id: 'room-a', text: 'a' }, { id: 'room-b', text: 'b' }])).resolves.toEqual([
      { roomId: 'room-b', score: 0.7 },
      { roomId: 'room-a', score: 0.2 },
    ]);
  });

  it('sends audio as audio/wav and returns the transcript', async () => {
    const { calls, fetchImpl } = fakeFetch(() => json({ text: 'xin chào', durationSeconds: 1.2 }));
    const service = new HttpAiService('https://ai.example', { fetchImpl });

    await expect(service.transcribe({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'audio/wav' })).resolves.toBe('xin chào');
    expect(calls[0].url).toBe('https://ai.example/v1/transcribe?language=vi');
    expect((calls[0].init.headers as Record<string, string>)['Content-Type']).toBe('audio/wav');
  });

  it('surfaces the server error message and status', async () => {
    const { fetchImpl } = fakeFetch(() => json({ error: 'Audio is too short to contain speech.' }, 400));
    const service = new HttpAiService('https://ai.example', { fetchImpl });

    await expect(service.transcribe({ bytes: new Uint8Array([1]), mimeType: 'audio/wav' })).rejects.toEqual(
      new AiServiceError('Audio is too short to contain speech.', 400),
    );
  });

  it('rejects a response with an unknown intent instead of trusting it', async () => {
    const { fetchImpl } = fakeFetch(() => json({ intent: 'drop_tables', confidence: 1 }));
    await expect(new HttpAiService('https://ai.example', { fetchImpl }).classifyIntent('x')).rejects.toThrow('Malformed intent');
  });

  it('gives up after the timeout', async () => {
    const fetchImpl = ((_: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      })) as typeof fetch;
    const service = new HttpAiService('https://ai.example', { fetchImpl, textTimeoutMs: 10 });

    await expect(service.classifyIntent('x')).rejects.toThrow('did not answer /v1/intent within 10 ms');
  });
});

describe('getAiServiceUrl', () => {
  it('treats unset or blank as no service and trims trailing slashes', () => {
    expect(getAiServiceUrl(undefined)).toBeNull();
    expect(getAiServiceUrl('  ')).toBeNull();
    expect(getAiServiceUrl('https://x.hf.space/')).toBe('https://x.hf.space');
  });

  it('fails fast on a URL without a scheme', () => {
    expect(() => getAiServiceUrl('localhost:7860')).toThrow('must start with http');
  });
});

describe('encodeWav', () => {
  it('writes a 44-byte PCM header followed by clamped 16-bit samples', () => {
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 16_000);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((index) => view.getInt16(44 + index * 2, true))).toEqual([0, 32767, -32768, 32767]);
  });
});
