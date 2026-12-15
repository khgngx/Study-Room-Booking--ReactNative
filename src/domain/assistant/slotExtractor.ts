import { addDays, toDateKey } from '../time';
import type { Building, Equipment, RoomType } from '../types';
import type { BookingSlots } from './types';

/**
 * Lower-cases and strips Vietnamese diacritics ("Tòa A, chiều" -> "toa a, chieu") so one pattern
 * matches typed text with or without accents, and Whisper output in either style.
 */
export function foldVietnamese(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_WORDS: Record<string, number> = {
  mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
// "mười hai" (12) must be tried before "mười" and "hai" on their own.
const NUM = String.raw`(?:\d{1,2}|muoi (?:mot|hai|ba|bon|lam|nam|sau|bay|tam|chin)|${Object.keys(NUMBER_WORDS).join('|')})`;

function parseNumber(token: string): number | undefined {
  if (/^\d+$/.test(token)) return Number(token);
  const teen = /^muoi (\w+)$/.exec(token);
  if (teen) return 10 + (teen[1] === 'lam' ? 5 : (NUMBER_WORDS[teen[1]] ?? 0));
  return NUMBER_WORDS[token];
}

const regex = (source: string, flags = '') => new RegExp(source, flags);

// ---------------------------------------------------------------- date

const WEEKDAY_BY_WORD: Record<string, number> = {
  '2': 1, hai: 1, '3': 2, ba: 2, '4': 3, tu: 3, '5': 4, nam: 4, '6': 5, sau: 5, '7': 6, bay: 6,
};
const ENGLISH_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function extractDate(folded: string, now: Date): string | undefined {
  if (/\b(ngay kia|ngay mot|day after tomorrow)\b/.test(folded)) return toDateKey(addDays(now, 2));
  if (/\b(ngay mai|mai|tomorrow)\b/.test(folded)) return toDateKey(addDays(now, 1));
  if (/\b(hom nay|sang nay|trua nay|chieu nay|toi nay|dem nay|today|tonight)\b/.test(folded)) return toDateKey(now);

  const nextWeek = /\b(tuan sau|tuan toi|next week|next)\b/.test(folded);
  let weekday: number | undefined;
  const vietnamese = /\bthu (2|3|4|5|6|7|hai|ba|tu|nam|sau|bay)\b/.exec(folded);
  if (vietnamese) weekday = WEEKDAY_BY_WORD[vietnamese[1]];
  else if (/\b(chu nhat|cn)\b/.test(folded)) weekday = 0;
  else {
    const english = ENGLISH_WEEKDAYS.findIndex((day) => folded.includes(day));
    if (english >= 0) weekday = english;
  }
  if (weekday !== undefined) {
    if (nextWeek) {
      const mondayOffset = (now.getDay() + 6) % 7;
      const nextMonday = addDays(now, 7 - mondayOffset);
      return toDateKey(addDays(nextMonday, (weekday + 6) % 7));
    }
    return toDateKey(addDays(now, (weekday - now.getDay() + 7) % 7));
  }

  // Day before month, as written in Vietnam: 15/12, 15/12/2026.
  const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(folded);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) return undefined;
    let year = numeric[3] ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]) : now.getFullYear();
    let candidate = new Date(year, month - 1, day);
    if (candidate.getMonth() !== month - 1) return undefined; // 31/2 and the like.
    if (!numeric[3] && toDateKey(candidate) < toDateKey(now)) {
      year += 1;
      candidate = new Date(year, month - 1, day);
      if (candidate.getMonth() !== month - 1) return undefined; // e.g. 29/2 rolled into a non-leap year.
    }
    return toDateKey(candidate);
  }
  return undefined;
}

// ---------------------------------------------------------------- time

type DayPart = 'morning' | 'noon' | 'afternoon' | 'evening';

/**
 * Accents tell "tối" (evening) from "tôi" (me) and "tới" (until), so day parts are read from the
 * accented text when it has accents. Unaccented input falls back to the folded words.
 */
function detectDayPart(lower: string, folded: string, accented: boolean): DayPart | undefined {
  if (accented) {
    if (/(chiều|afternoon)/.test(lower)) return 'afternoon';
    if (/(tối|đêm|evening|tonight)/.test(lower)) return 'evening';
    if (/trưa|noon/.test(lower)) return 'noon';
    if (/(sáng|morning)/.test(lower)) return 'morning';
    return undefined;
  }
  // "may chieu" is a projector, not the afternoon.
  const text = folded.replace(/\b(may|man) chieu\b/g, ' ');
  if (/\b(chieu|afternoon|pm)\b/.test(text)) return 'afternoon';
  if (/\b(buoi toi|toi nay|dem|evening|tonight)\b/.test(text)) return 'evening';
  if (/\b(trua|noon)\b/.test(text)) return 'noon';
  if (/\b(sang|morning|am)\b/.test(text)) return 'morning';
  return undefined;
}

interface ClockReading {
  hour: number;
  minute: number;
  meridiem?: 'am' | 'pm';
}

function toMinutes({ hour, minute, meridiem }: ClockReading, dayPart: DayPart | undefined): number | undefined {
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59 || (hour === 24 && minute > 0)) return undefined;
  let hours = hour;
  if (meridiem === 'pm' && hours < 12) hours += 12;
  else if (meridiem === 'am' && hours === 12) hours = 0;
  else if (!meridiem) {
    if ((dayPart === 'afternoon' || dayPart === 'evening') && hours < 12) hours += 12;
    else if (dayPart === 'noon' && hours <= 3) hours += 12;
    // Rooms open 07:30–21:00, so a bare "2 giờ" means 14:00, never 02:00.
    else if (!dayPart && hours >= 1 && hours <= 6) hours += 12;
  }
  const total = hours * 60 + minute;
  return total <= 24 * 60 ? total : undefined;
}

const MARKER = String.raw`(?::|h(?![a-z])|g(?![a-z])|gio(?![a-z])|o'?clock)`;
const MINUTE = String.raw`(\d{1,2}|ruoi|kem)`;
const MERIDIEM = String.raw`(am|pm|a\.m\.|p\.m\.)`;
/** A clock time whose marker is optional; only used inside a range, where "đến" carries the meaning. */
const LOOSE_CLOCK = String.raw`(${NUM})(?:\s*${MARKER}\s*${MINUTE}?)?\s*${MERIDIEM}?`;
const RANGE = regex(
  String.raw`(?:\b(?:tu|from)\s+)?\b${LOOSE_CLOCK}\s*(?:-|–|\bden\b|\btoi\b|\bto\b|\buntil\b)\s*${LOOSE_CLOCK}(?!\s*(?:nguoi|ban|cho|people|persons?))`,
);
const SINGLE = regex(String.raw`\b(${NUM})\s*(?:${MARKER}\s*${MINUTE}?\s*${MERIDIEM}?|${MERIDIEM})`);

function readClock(hourToken: string, minuteToken: string | undefined, meridiemToken: string | undefined): ClockReading | undefined {
  const hour = parseNumber(hourToken);
  if (hour === undefined) return undefined;
  const minute = minuteToken === 'ruoi' ? 30 : minuteToken === 'kem' ? -15 : minuteToken ? Number(minuteToken) : 0;
  const meridiem = meridiemToken ? (meridiemToken.startsWith('p') ? 'pm' : 'am') : undefined;
  // "3 giờ kém 15" is 2:45.
  if (minute < 0) return { hour: hour - 1, minute: 60 + minute, meridiem };
  return { hour, minute, meridiem };
}

const DURATION_HOURS = regex(String.raw`\b(?:(?:trong|khoang|for|in|about)\s+)?(${NUM})\s*(?:tieng|hours?|hrs?)(\s*ruoi)?\b`);
const DURATION_HOURS_GIO = regex(String.raw`\b(?:trong|khoang|for|in)\s+(${NUM})\s*(?:gio|h)\b(\s*ruoi)?`);
const DURATION_MINUTES = regex(String.raw`\b(?:(?:trong|khoang|for|in)\s+)?(\d{2,3})\s*(?:phut|minutes?|mins?)\b`);

/** Pulls a duration out of the text and blanks it, so "trong 2 giờ" is not read as 02:00. */
function extractDuration(folded: string): { durationMinutes?: number; rest: string } {
  for (const pattern of [DURATION_HOURS, DURATION_HOURS_GIO]) {
    const match = pattern.exec(folded);
    const hours = match ? parseNumber(match[1]) : undefined;
    if (match && hours !== undefined) {
      return { durationMinutes: hours * 60 + (match[2] ? 30 : 0), rest: folded.replace(match[0], ' ') };
    }
  }
  const minutes = DURATION_MINUTES.exec(folded);
  if (minutes) return { durationMinutes: Number(minutes[1]), rest: folded.replace(minutes[0], ' ') };
  return { rest: folded };
}

function extractTimes(text: string, dayPart: DayPart | undefined): Pick<BookingSlots, 'startMinutes' | 'endMinutes'> {
  const range = RANGE.exec(text);
  if (range) {
    const start = readClock(range[1], range[2], range[3]);
    const end = readClock(range[4], range[5], range[6]);
    // "từ 2 đến 4 giờ chiều": the trailing am/pm applies to both ends.
    if (start && end && !start.meridiem && end.meridiem) start.meridiem = end.meridiem;
    const startMinutes = start ? toMinutes(start, dayPart) : undefined;
    let endMinutes = end ? toMinutes(end, dayPart) : undefined;
    if (startMinutes !== undefined && endMinutes !== undefined && endMinutes <= startMinutes && endMinutes + 720 > startMinutes) {
      endMinutes += 720; // "9 đến 1 giờ" crosses noon.
    }
    const hasMarker = /(?::|h|g|gio|am|pm|o'?clock)/.test(range[0]) || dayPart !== undefined;
    if (startMinutes !== undefined && endMinutes !== undefined && endMinutes > startMinutes && hasMarker) {
      return { startMinutes, endMinutes };
    }
  }
  const single = SINGLE.exec(text);
  if (single) {
    const clock = readClock(single[1], single[2], single[3] ?? single[4]);
    const startMinutes = clock ? toMinutes(clock, dayPart) : undefined;
    if (startMinutes !== undefined) return { startMinutes };
  }
  return {};
}

// ---------------------------------------------------------------- room attributes

const EQUIPMENT_PATTERNS: [Equipment, RegExp][] = [
  ['projector', /\b(may chieu|man chieu|projector|trinh chieu)\b/],
  ['whiteboard', /\b(bang trang|bang|whiteboard|board)\b/],
  ['high_spec_pc', /\b(may tinh|cau hinh cao|gpu|pc|may manh|may tram|workstation|computers?)\b/],
  ['ac', /\b(dieu hoa|may lanh|ac|air ?con(ditioning)?)\b/],
];

const ROOM_TYPE_PATTERNS: [RoomType, RegExp][] = [
  ['lab', /\b(lab|phong may|thuc hanh|phong thi nghiem|laboratory)\b/],
  ['seminar', /\b(hoi thao|seminar|bao ve|workshop|conference)\b/],
  ['study', /\b(hoc nhom|tu hoc|on bai|hoc bai|study room)\b/],
];

const PARTY_SIZE = [
  regex(String.raw`\b(${NUM})\s*(?:nguoi|ban|thanh vien|sinh vien|cho ngoi|cho|people|persons?|students?|pax|members?)\b`),
  regex(String.raw`\b(?:nhom|group of|team of)\s+(${NUM})\b`),
];

function extractPartySize(folded: string): number | undefined {
  // "thứ 6 cho 4 người": the weekday number must not be read as the group size.
  const text = folded.replace(/\bthu (2|3|4|5|6|7|hai|ba|tu|nam|sau|bay)\b/g, ' ');
  for (const pattern of PARTY_SIZE) {
    const match = pattern.exec(text);
    const size = match ? parseNumber(match[1]) : undefined;
    if (size !== undefined && size > 0 && size <= 200) return size;
  }
  return undefined;
}

function extractRoomCode(folded: string): string | undefined {
  const match = /\b([abcv])\s*-?\s*(\d{3})\b/.exec(folded);
  return match ? `${match[1].toUpperCase()}-${match[2]}` : undefined;
}

function extractBuilding(folded: string, roomCode: string | undefined): Building | undefined {
  const match = /\b(?:toa|nha|khu|day|building|block)\s*([abcv])\b/.exec(folded);
  if (match) return match[1].toUpperCase() as Building;
  return roomCode ? (roomCode[0] as Building) : undefined;
}

// ---------------------------------------------------------------- entry point

/**
 * Rule-based slot filling for a booking command in Vietnamese or English. It is both the offline
 * fallback and the baseline the NLU model is compared against (PLAN Phase 6).
 */
export function extractBookingSlots(text: string, now: Date): BookingSlots {
  const lower = text.toLowerCase().normalize('NFC');
  const folded = foldVietnamese(text);
  const accented = folded !== lower.replace(/\s+/g, ' ').trim();

  const roomCode = extractRoomCode(folded);
  const { durationMinutes, rest } = extractDuration(roomCode ? folded.replace(/\b[abcv]\s*-?\s*\d{3}\b/, ' ') : folded);
  const dayPart = detectDayPart(lower, folded, accented);
  // Dates like 15/12 would otherwise read as clock times.
  const timeText = rest.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ');
  const { startMinutes, endMinutes } = extractTimes(timeText, dayPart);

  const slots: BookingSlots = {
    equipment: EQUIPMENT_PATTERNS.filter(([, pattern]) => pattern.test(folded)).map(([equipment]) => equipment),
  };
  const dateKey = extractDate(folded, now);
  if (dateKey) slots.dateKey = dateKey;
  if (startMinutes !== undefined) slots.startMinutes = startMinutes;
  if (endMinutes !== undefined) slots.endMinutes = endMinutes;
  if (durationMinutes !== undefined && endMinutes === undefined) slots.durationMinutes = durationMinutes;
  const partySize = extractPartySize(folded);
  if (partySize !== undefined) slots.partySize = partySize;
  if (roomCode) slots.roomCode = roomCode;
  const building = extractBuilding(folded, roomCode);
  if (building) slots.building = building;
  const roomType = ROOM_TYPE_PATTERNS.find(([, pattern]) => pattern.test(folded))?.[0];
  if (roomType) slots.roomType = roomType;
  return slots;
}
