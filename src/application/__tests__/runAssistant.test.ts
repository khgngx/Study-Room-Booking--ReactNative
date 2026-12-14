import type { AiService, IntentPrediction, SearchDocument } from '../../domain/assistant';
import { toDateKey } from '../../domain/time';
import type { Booking } from '../../domain/types';
import { RunAssistantUseCase } from '../useCases/runAssistant';
import { InMemoryBookingRepository, InMemoryPolicyRepository, InMemoryRoomRepository, InMemoryUserRepository } from './fixtures';

// Monday 14 Dec 2026, 08:00.
const NOW = new Date(2026, 11, 14, 8, 0);
const TOMORROW = '2026-12-15';

class FakeAiService implements AiService {
  transcribed = 'đặt phòng 6 người chiều mai lúc 2 giờ';
  intent: IntentPrediction = { intent: 'book_room', confidence: 0.8 };
  failRanking = false;
  rankedQueries: string[] = [];

  async transcribe() {
    return this.transcribed;
  }
  async classifyIntent() {
    return this.intent;
  }
  async rankDocuments(query: string, documents: SearchDocument[]) {
    this.rankedQueries.push(query);
    if (this.failRanking) throw new Error('timeout after 8000 ms');
    // Reverse order, so tests can tell model ranking from the lexical fallback.
    return documents.map((doc, index) => ({ roomId: doc.id, score: 1 - index / 10 })).reverse();
  }
}

function setup(ai: AiService | null, bookings: Booking[] = []) {
  let clock = 0;
  const useCase = new RunAssistantUseCase({
    ai,
    rooms: new InMemoryRoomRepository(),
    bookings: new InMemoryBookingRepository(bookings),
    users: new InMemoryUserRepository(),
    policies: new InMemoryPolicyRepository(),
    now: () => NOW,
    elapsed: () => (clock += 5),
  });
  return useCase;
}

const booking = (overrides: Partial<Booking>): Booking => ({
  id: 'b1',
  code: 'ABC123',
  roomId: 'room-a',
  userId: 'student-1',
  dateKey: TOMORROW,
  startMinutes: 13 * 60,
  endMinutes: 15 * 60,
  status: 'confirmed',
  createdAt: 0,
  ...overrides,
});

describe('RunAssistantUseCase', () => {
  it('runs voice -> transcript -> intent -> slots -> ranking and proposes bookable rooms', async () => {
    const ai = new FakeAiService();
    const result = await setup(ai).execute({ userId: 'student-1', voice: { bytes: new Uint8Array([1]), mimeType: 'audio/wav' as const } });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toBe(ai.transcribed);
    expect(result.intent.intent).toBe('book_room');
    expect(result.slots).toMatchObject({ dateKey: TOMORROW, startMinutes: 14 * 60, partySize: 6 });
    // A-101 (6), B-201 (10) and V-301 (20) seat six; the fake ranker returns them in reverse order.
    expect(result.suggestions.map((s) => s.room.code)).toEqual(['V-301', 'B-201', 'A-101']);
    expect(result.suggestions[0]).toMatchObject({
      dateKey: TOMORROW,
      slot: { startMinutes: 14 * 60, endMinutes: 16 * 60 },
      availability: 'available',
    });
    expect(result.steps.map((step) => `${step.name}:${step.source}`)).toEqual([
      'transcribe:model',
      'slots:rules',
      'intent:model',
      'ranking:model',
    ]);
  });

  it('puts rooms that are free at the asked time ahead of better matches that are taken', async () => {
    const taken = booking({ roomId: 'room-v', userId: 'student-2', startMinutes: 14 * 60, endMinutes: 16 * 60 });
    const result = await setup(new FakeAiService(), [taken]).execute({ userId: 'student-1', text: 'đặt phòng 6 người chiều mai lúc 2 giờ' });

    if (!result.ok) throw new Error('expected ok');
    expect(result.suggestions.map((s) => [s.room.code, s.availability])).toEqual([
      ['B-201', 'available'],
      ['A-101', 'available'],
      ['V-301', 'booked'],
    ]);
  });

  it('falls back to keyword ranking and says why when the ranking model fails', async () => {
    const ai = new FakeAiService();
    ai.failRanking = true;
    const result = await setup(ai).execute({ userId: 'student-1', text: 'đặt phòng hội thảo có máy chiếu chiều mai' });

    if (!result.ok) throw new Error('expected ok');
    expect(result.suggestions.map((s) => s.room.code)).toEqual(['B-201']);
    expect(result.steps.find((step) => step.name === 'ranking')).toMatchObject({
      source: 'rules',
      fallbackReason: 'timeout after 8000 ms',
    });
  });

  it('works without any AI service, using rules only, and offers the first free slot when no time is given', async () => {
    const result = await setup(null).execute({ userId: 'student-1', text: 'tìm phòng lab ngày mai' });

    if (!result.ok) throw new Error('expected ok');
    expect(result.intent.intent).toBe('find_room');
    expect(result.suggestions).toHaveLength(1);
    expect(result.suggestions[0]).toMatchObject({
      dateKey: TOMORROW,
      slot: { startMinutes: 7 * 60 + 30, endMinutes: 9 * 60 + 30 },
      availability: 'available',
    });
    expect(result.steps.every((step) => step.source === 'rules')).toBe(true);
  });

  it('refuses voice input when no speech model is configured', async () => {
    const result = await setup(null).execute({ userId: 'student-1', voice: { bytes: new Uint8Array([1]), mimeType: 'audio/wav' as const } });
    expect(result).toMatchObject({ ok: false, reason: 'voice_unavailable' });
  });

  it('lists only the matching upcoming bookings for a cancel request, even if the model says otherwise', async () => {
    const ai = new FakeAiService();
    ai.intent = { intent: 'view_bookings', confidence: 0.6 };
    const bookings = [
      booking({ id: 'keep', roomId: 'room-b' }),
      booking({ id: 'target', roomId: 'room-a' }),
      booking({ id: 'past', roomId: 'room-a', dateKey: toDateKey(new Date(2026, 11, 1)) }),
      booking({ id: 'other-user', roomId: 'room-a', userId: 'student-2' }),
    ];
    const result = await setup(ai, bookings).execute({ userId: 'student-1', text: 'huỷ lịch phòng A-101 ngày mai' });

    if (!result.ok) throw new Error('expected ok');
    expect(result.intent.intent).toBe('cancel_booking');
    expect(result.bookings.map((b) => b.id)).toEqual(['target']);
  });

  it('rejects staff, who cannot book, and empty text', async () => {
    expect(await setup(null).execute({ userId: 'staff-1', text: 'đặt phòng' })).toMatchObject({ ok: false, reason: 'forbidden' });
    expect(await setup(null).execute({ userId: 'student-1', text: '   ' })).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('reports no_speech when the recording was silent', async () => {
    const ai = new FakeAiService();
    ai.transcribed = '';
    const result = await setup(ai).execute({ userId: 'student-1', voice: { bytes: new Uint8Array([1]), mimeType: 'audio/wav' as const } });
    expect(result).toMatchObject({ ok: false, reason: 'no_speech' });
    expect(result.steps.map((step) => step.name)).toEqual(['transcribe']);
  });
});
