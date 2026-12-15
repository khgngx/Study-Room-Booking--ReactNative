import {
  classifyIntentByRules,
  combineIntent,
  extractBookingSlots,
  filterRoomsBySlots,
  foldVietnamese,
  rankRoomsLexically,
} from '../assistant';
import type { Room } from '../types';

// Monday 14 Dec 2026, 08:00.
const NOW = new Date(2026, 11, 14, 8, 0);
const at = (hours: number, minutes = 0) => hours * 60 + minutes;

describe('foldVietnamese', () => {
  it('strips accents and đ so accented and plain input match the same patterns', () => {
    expect(foldVietnamese('Tòa  A, CHIỀU mai đặt phòng')).toBe('toa a, chieu mai dat phong');
  });
});

describe('extractBookingSlots', () => {
  it('reads a full Vietnamese command: date, afternoon range, party size, equipment', () => {
    expect(extractBookingSlots('Đặt cho mình phòng 6 người chiều mai từ 2 giờ đến 4 giờ, có máy chiếu', NOW)).toEqual({
      dateKey: '2026-12-15',
      startMinutes: at(14),
      endMinutes: at(16),
      partySize: 6,
      equipment: ['projector'],
    });
  });

  it('understands spelled-out numbers as Whisper often writes them', () => {
    const slots = extractBookingSlots('đặt phòng sáu người lúc hai giờ chiều', NOW);
    expect(slots.partySize).toBe(6);
    expect(slots.startMinutes).toBe(at(14));
  });

  it('reads unaccented input, "h" times, minutes and buildings', () => {
    expect(extractBookingSlots('dat phong toa B 9h30 sang thu 6 cho 4 nguoi', NOW)).toEqual({
      dateKey: '2026-12-18',
      startMinutes: at(9, 30),
      partySize: 4,
      building: 'B',
      equipment: [],
    });
  });

  it('does not take "tôi" (me) for "tối" (evening)', () => {
    expect(extractBookingSlots('cho tôi phòng lúc 9h', NOW).startMinutes).toBe(at(9));
    expect(extractBookingSlots('cho tôi phòng lúc 7h tối', NOW).startMinutes).toBe(at(19));
  });

  it('does not take "máy chiếu" (projector) for the afternoon in unaccented text', () => {
    expect(extractBookingSlots('can phong co may chieu luc 9h', NOW).startMinutes).toBe(at(9));
  });

  it('reads a bare afternoon hour as PM because rooms are closed at night', () => {
    expect(extractBookingSlots('book a room at 3 o\'clock', NOW).startMinutes).toBe(at(15));
  });

  it('separates a duration from a start time', () => {
    expect(extractBookingSlots('đặt phòng lúc 14h trong 2 tiếng rưỡi', NOW)).toMatchObject({
      startMinutes: at(14),
      durationMinutes: 150,
    });
    expect(extractBookingSlots('need a room for 90 minutes at 10am', NOW)).toMatchObject({
      startMinutes: at(10),
      durationMinutes: 90,
    });
  });

  it('reads English commands', () => {
    expect(extractBookingSlots('Book a lab for 4 people tomorrow from 9am to 11am with a projector', NOW)).toEqual({
      dateKey: '2026-12-15',
      startMinutes: at(9),
      endMinutes: at(11),
      partySize: 4,
      roomType: 'lab',
      equipment: ['projector'],
    });
  });

  it('reads day/month dates and rolls a past date to next year', () => {
    expect(extractBookingSlots('đặt phòng ngày 20/12 lúc 8h', NOW).dateKey).toBe('2026-12-20');
    expect(extractBookingSlots('đặt phòng ngày 3/1 lúc 8h', NOW).dateKey).toBe('2027-01-03');
    expect(extractBookingSlots('đặt phòng ngày 31/2', NOW).dateKey).toBeUndefined();
  });

  it('resolves weekdays this week and next week', () => {
    expect(extractBookingSlots('thứ 4', NOW).dateKey).toBe('2026-12-16');
    expect(extractBookingSlots('thứ hai tuần sau', NOW).dateKey).toBe('2026-12-21');
    expect(extractBookingSlots('chủ nhật', NOW).dateKey).toBe('2026-12-20');
  });

  it('reads a room code and infers its building', () => {
    expect(extractBookingSlots('huỷ lịch phòng A-101 sáng nay', NOW)).toMatchObject({
      roomCode: 'A-101',
      building: 'A',
      dateKey: '2026-12-14',
    });
  });

  it('crosses noon in a range such as "9 đến 1 giờ"', () => {
    expect(extractBookingSlots('từ 9 đến 1 giờ', NOW)).toMatchObject({ startMinutes: at(9), endMinutes: at(13) });
  });

  it('rejects impossible 24:xx clock times, negative kem times, and non-leap 29/2 rollovers', () => {
    expect(extractBookingSlots('đặt phòng lúc 24:30', NOW).startMinutes).toBeUndefined();
    expect(extractBookingSlots('đặt phòng lúc 0 giờ kém', NOW).startMinutes).toBeUndefined();
    const afterLeapDay = new Date(2028, 2, 1, 8, 0); // 1 Mar 2028 (2029 is not a leap year)
    expect(extractBookingSlots('đặt phòng ngày 29/2', afterLeapDay).dateKey).toBeUndefined();
  });

  it('leaves everything unset for text with no booking details', () => {
    expect(extractBookingSlots('xin chào', NOW)).toEqual({ equipment: [] });
  });
});

describe('classifyIntentByRules', () => {
  const intentOf = (text: string) => classifyIntentByRules(text, extractBookingSlots(text, NOW)).intent;

  it.each([
    ['huỷ lịch đã đặt ngày mai', 'cancel_booking'],
    ['cancel my booking', 'cancel_booking'],
    ['tuần này mình đã đặt những phòng nào', 'view_bookings'],
    ['đặt phòng lab chiều nay', 'book_room'],
    ['còn phòng nào trống có máy chiếu không', 'find_room'],
    ['phòng 6 người lúc 2h chiều', 'book_room'],
    ['xin chào', 'other'],
  ])('%s -> %s', (text, intent) => {
    expect(intentOf(text)).toBe(intent);
  });
});

describe('combineIntent', () => {
  const rules = (intent: Parameters<typeof combineIntent>[1]['intent'], matched = true) => ({ intent, confidence: 0.9, matched });

  it('uses the rules when there is no model answer', () => {
    expect(combineIntent(undefined, rules('book_room')).source).toBe('rules');
  });

  it('keeps a keyword match over a disagreeing model that is not near-certain', () => {
    const result = combineIntent({ intent: 'view_bookings', confidence: 0.8 }, rules('cancel_booking'));
    expect(result).toEqual({ prediction: rules('cancel_booking'), source: 'rules' });
  });

  it('lets a near-certain model overrule a keyword match', () => {
    expect(combineIntent({ intent: 'book_room', confidence: 0.95 }, rules('find_room')).source).toBe('model');
  });

  it('trusts a confident model for paraphrases the keywords miss', () => {
    const result = combineIntent({ intent: 'book_room', confidence: 0.7 }, rules('other', false));
    expect(result.source).toBe('model');
    expect(result.prediction.intent).toBe('book_room');
  });

  it('keeps the rules guess when no keyword matched and the model is unsure', () => {
    expect(combineIntent({ intent: 'other', confidence: 0.3 }, rules('book_room', false)).source).toBe('rules');
  });
});

describe('room matching', () => {
  const room = (overrides: Partial<Room>): Room => ({
    id: 'r',
    code: 'A-101',
    name: 'Phòng',
    type: 'study',
    building: 'A',
    floor: 1,
    capacity: 4,
    equipment: [],
    imageUrl: '',
    underMaintenance: false,
    ...overrides,
  });

  it('drops rooms that are too small, lack equipment or are under maintenance', () => {
    const rooms = [
      room({ id: 'small', capacity: 2, equipment: ['projector'] }),
      room({ id: 'no-projector', capacity: 8 }),
      room({ id: 'broken', capacity: 8, equipment: ['projector'], underMaintenance: true }),
      room({ id: 'fits', capacity: 8, equipment: ['projector', 'ac'] }),
    ];
    const kept = filterRoomsBySlots(rooms, { partySize: 6, equipment: ['projector'] });
    expect(kept.map((r) => r.id)).toEqual(['fits']);
  });

  it('ranks by description words when the embedding model is unavailable', () => {
    const rooms = [
      room({ id: 'loud', description: 'Phòng thảo luận nhóm sôi nổi' }),
      room({ id: 'quiet', description: 'Phòng tự học yên tĩnh' }),
    ];
    expect(rankRoomsLexically('cần chỗ yên tĩnh', rooms, { equipment: [] })[0].roomId).toBe('quiet');
  });
});
