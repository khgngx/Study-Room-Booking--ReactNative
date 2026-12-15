import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import { AudioFormatError, decodeWav, loudestFrameRms, resampleLinear } from './audio.ts';
import type { ServiceConfig } from './config.ts';
import { classifyIntentFineTuned } from './intent.ts';
import type { ModelRegistry } from './models.ts';
import { EmbeddingCache, rankDocuments } from './rank.ts';
import { createAiServer } from './server.ts';
import { collapseRepeatedPhrases } from './transcript.ts';
import { parseRankRequest, parseTranscribeLanguage, RequestError } from './validation.ts';

function wav(samples: number[], sampleRate: number, channels = 1): Uint8Array {
  const data = new Int16Array(samples.map((value) => Math.round(value * 32767)));
  const buffer = new ArrayBuffer(44 + data.byteLength);
  const view = new DataView(buffer);
  const tag = (offset: number, text: string) => [...text].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + data.byteLength, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2 * channels, true);
  view.setUint16(32, 2 * channels, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, data.byteLength, true);
  new Int16Array(buffer, 44).set(data);
  return new Uint8Array(buffer);
}

describe('decodeWav', () => {
  it('reads 16 kHz mono PCM as floats', () => {
    const samples = decodeWav(wav([0, 0.5, -0.5], 16_000));
    assert.deepEqual([...samples].map((value) => Math.round(value * 100) / 100), [0, 0.5, -0.5]);
  });

  it('averages stereo channels and resamples 48 kHz down to 16 kHz', () => {
    const stereo = Array.from({ length: 4_800 * 2 }, (_, i) => (i % 2 === 0 ? 0.2 : 0.4));
    const samples = decodeWav(wav(stereo, 48_000, 2));
    assert.equal(samples.length, 1_600);
    assert.ok(Math.abs(samples[100] - 0.3) < 0.001);
  });

  it('reads streamed WAV data chunks whose declared size is 0', () => {
    const streamed = wav([0, 0.5, -0.5], 16_000);
    new DataView(streamed.buffer, streamed.byteOffset, streamed.byteLength).setUint32(40, 0, true);
    const samples = decodeWav(streamed);
    assert.deepEqual([...samples].map((value) => Math.round(value * 100) / 100), [0, 0.5, -0.5]);
  });

  it('rejects anything that is not WAV', () => {
    assert.throws(() => decodeWav(new TextEncoder().encode('OggS not a wav file')), AudioFormatError);
  });
});

describe('rankDocuments', () => {
  it('succeeds even when the embedding cache capacity is smaller than the batch', async () => {
    const cache = new EmbeddingCache(2);
    const fakeEmbedder = (async (texts: string[]) => ({
      dims: [texts.length, 2],
      data: new Float32Array(texts.flatMap((text) => (text.includes('projector') ? [1, 0] : [0, 1]))),
    })) as unknown as Parameters<typeof rankDocuments>[0];

    const ranked = await rankDocuments(fakeEmbedder, cache, 'projector', [
      { id: 'r1', text: 'quiet room' },
      { id: 'r2', text: 'room with projector' },
      { id: 'r3', text: 'seminar hall' },
    ]);
    assert.equal(ranked[0].id, 'r2');
    assert.equal(ranked[0].score, 1);
  });
});

describe('resampleLinear', () => {
  it('keeps the signal untouched when rates match', () => {
    const input = new Float32Array([1, 2, 3]);
    assert.equal(resampleLinear(input, 16_000, 16_000), input);
  });
});

describe('classifyIntentFineTuned', () => {
  const fake = (labels: { label: string; score: number }[]) =>
    (async () => labels) as unknown as Parameters<typeof classifyIntentFineTuned>[0];

  it('picks the highest-scoring label and reports every score', async () => {
    const result = await classifyIntentFineTuned(
      fake([
        { label: 'cancel_booking', score: 0.91 },
        { label: 'view_bookings', score: 0.05 },
        { label: 'book_room', score: 0.02 },
        { label: 'find_room', score: 0.01 },
        { label: 'other', score: 0.01 },
      ]),
      'huỷ lịch',
    );
    assert.equal(result.intent, 'cancel_booking');
    assert.equal(result.confidence, 0.91);
    assert.equal(result.scores.view_bookings, 0.05);
  });

  it('fails loudly when the model was trained with other labels', async () => {
    await assert.rejects(classifyIntentFineTuned(fake([{ label: 'LABEL_0', score: 1 }]), 'x'), /unknown label "LABEL_0"/);
  });
});

describe('validation', () => {
  it('rejects oversized document lists and empty fields', () => {
    const documents = Array.from({ length: 201 }, (_, i) => ({ id: String(i), text: 'x' }));
    assert.throws(() => parseRankRequest({ query: 'q', documents }), RequestError);
    assert.throws(() => parseRankRequest({ query: '  ', documents: [] }), /must not be empty/);
  });

  it('maps language codes to Whisper names', () => {
    assert.equal(parseTranscribeLanguage(null), 'vietnamese');
    assert.equal(parseTranscribeLanguage('auto'), undefined);
    assert.throws(() => parseTranscribeLanguage('fr'), RequestError);
  });
});

describe('HTTP API (fake models)', () => {
  const config: ServiceConfig = {
    port: 0,
    allowedOrigin: '*',
    asrModel: 'asr',
    intentBackend: 'zeroshot',
    intentModel: 'intent',
    fineTunedIntentModel: 'intent-classifier',
    localModelsDir: '/nonexistent',
    embeddingModel: 'embedding',
    maxAudioBytes: 1_000_000,
    ffmpegPath: '/nonexistent/ffmpeg',
    maxJsonBytes: 10_000,
  };
  const speech = { text: ' xin chào ', calls: 0 };
  const fakeModels = {
    intentClassifier: async () => async (_text: string, labels: string[]) => ({
      sequence: _text,
      labels: [labels[2], ...labels.filter((_, i) => i !== 2)],
      scores: [0.7, 0.1, 0.1, 0.05, 0.05],
    }),
    // Two-dimensional "embeddings": documents mentioning "quiet" point the same way as the query.
    embedder: async () => async (texts: string[]) => ({
      dims: [texts.length, 2],
      data: new Float32Array(texts.flatMap((text) => (/quiet|query/.test(text) ? [1, 0] : [0, 1]))),
    }),
    speechRecognizer: async () => async () => {
      speech.calls++;
      return { text: speech.text };
    },
  } as unknown as ModelRegistry;

  let baseUrl = '';
  const server = createAiServer(config, fakeModels);
  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => server.close());

  const post = (path: string, body: BodyInit, contentType = 'application/json') =>
    fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': contentType }, body });

  it('reports health and model ids', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).models, { asr: 'asr', intent: 'intent', embedding: 'embedding' });
  });

  it('classifies intent and maps the hypothesis back to an intent id', async () => {
    const response = await post('/v1/intent', JSON.stringify({ text: 'huỷ lịch' }));
    const body = await response.json();
    assert.equal(body.intent, 'cancel_booking');
    assert.equal(body.confidence, 0.7);
  });

  it('ranks documents by cosine similarity', async () => {
    const response = await post(
      '/v1/rank',
      JSON.stringify({ query: 'query', documents: [{ id: 'loud', text: 'noisy hall' }, { id: 'calm', text: 'quiet room' }] }),
    );
    assert.deepEqual((await response.json()).results, [
      { id: 'calm', score: 1 },
      { id: 'loud', score: 0 },
    ]);
  });

  const tone = (seconds: number, amplitude: number) =>
    Buffer.from(wav(Array.from({ length: seconds * 16_000 }, (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / 16_000)), 16_000));

  it('transcribes WAV audio and trims the text', async () => {
    speech.text = ' xin chào ';
    const response = await post('/v1/transcribe', tone(1, 0.3), 'audio/wav');
    assert.deepEqual(await response.json(), { text: 'xin chào', durationSeconds: 1 });
  });

  it('answers an empty transcript for silence without running Whisper', async () => {
    const before = speech.calls;
    const response = await post('/v1/transcribe', Buffer.from(wav(new Array(16_000).fill(0), 16_000)), 'audio/wav');
    assert.deepEqual(await response.json(), { text: '', durationSeconds: 1 });
    assert.equal(speech.calls, before);
  });

  it('collapses a phrase Whisper got stuck repeating', async () => {
    speech.text = ' Một mục tiêu, một mục tiêu, một mục tiêu, một mục tiêu, một mục tiêu';
    const response = await post('/v1/transcribe', tone(1, 0.3), 'audio/wav');
    assert.equal(((await response.json()) as { text: string }).text, 'Một mục tiêu');
  });

  it('answers 415 for audio it cannot decode, 400 for bad JSON, 413 for oversized bodies, 404 for unknown routes', async () => {
    assert.equal((await post('/v1/transcribe', 'x', 'text/plain')).status, 415);
    // Compressed audio needs ffmpeg; without it the client is told to send WAV.
    const mp4 = await post('/v1/transcribe', 'x', 'audio/mp4');
    assert.equal(mp4.status, 415);
    assert.match(((await mp4.json()) as { error: string }).error, /only accepts audio\/wav/);
    assert.equal((await post('/v1/intent', '{not json')).status, 400);
    assert.equal((await post('/v1/intent', JSON.stringify({ text: 'x'.repeat(20_000) }))).status, 413);
    assert.equal((await fetch(`${baseUrl}/nope`)).status, 404);
  });

  it('allows cross-origin calls from the web app', async () => {
    const response = await fetch(`${baseUrl}/v1/intent`, { method: 'OPTIONS' });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
  });
});

describe('loudestFrameRms', () => {
  it('is 0 for silence and finds a short loud burst inside a quiet clip', () => {
    assert.equal(loudestFrameRms(new Float32Array(16_000)), 0);
    // One 30 ms frame (480 samples, aligned to the frame grid) of a full-scale square wave at half volume.
    const clip = new Float32Array(16_000);
    for (let i = 9_600; i < 10_080; i++) clip[i] = i % 2 ? 0.5 : -0.5;
    assert.ok(Math.abs(loudestFrameRms(clip) - 0.5) < 1e-6);
  });
});

describe('collapseRepeatedPhrases', () => {
  it('keeps ordinary sentences, including a word said twice', () => {
    const sentence = 'Đặt phòng cho bốn người sáng mai lúc 9 giờ, có máy chiếu.';
    assert.equal(collapseRepeatedPhrases(sentence), sentence);
    assert.equal(collapseRepeatedPhrases('rất rất yên tĩnh'), 'rất rất yên tĩnh');
  });

  it('collapses 3+ back-to-back copies of a phrase, ignoring case and punctuation', () => {
    assert.equal(collapseRepeatedPhrases('Một mục tiêu, một mục tiêu, một mục tiêu,'), 'Một mục tiêu');
    assert.equal(collapseRepeatedPhrases('đặt phòng A-101 cảm ơn cảm ơn cảm ơn'), 'đặt phòng A-101 cảm ơn');
    assert.equal(collapseRepeatedPhrases(''), '');
  });
});
