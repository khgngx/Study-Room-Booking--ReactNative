import { foldVietnamese } from './slotExtractor';
import type { BookingSlots, RankedRoom } from './types';
import type { Equipment, Room, RoomType } from '../types';

const EQUIPMENT_TEXT: Record<Equipment, string> = {
  projector: 'máy chiếu',
  whiteboard: 'bảng trắng',
  high_spec_pc: 'máy tính cấu hình cao',
  ac: 'điều hoà',
};
const TYPE_TEXT: Record<RoomType, string> = { study: 'phòng học nhóm', lab: 'phòng lab thực hành', seminar: 'phòng hội thảo' };

/** The text the embedding model sees for a room: everything a student might describe it by. */
export function describeRoomForSearch(room: Room): string {
  return [
    `${room.name} (${room.code}), ${TYPE_TEXT[room.type]} toà ${room.building} tầng ${room.floor}, ${room.capacity} chỗ.`,
    room.equipment.length > 0 ? `Có ${room.equipment.map((item) => EQUIPMENT_TEXT[item]).join(', ')}.` : '',
    room.description ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Hard constraints from the command. A room that cannot seat the group or lacks a requested device
 * is never suggested, however well its description matches; ranking only orders what is left.
 */
export function filterRoomsBySlots(rooms: readonly Room[], slots: BookingSlots): Room[] {
  if (slots.roomCode) return rooms.filter((room) => room.code === slots.roomCode && !room.underMaintenance);
  return rooms.filter(
    (room) =>
      !room.underMaintenance &&
      (slots.partySize === undefined || room.capacity >= slots.partySize) &&
      (slots.building === undefined || room.building === slots.building) &&
      (slots.roomType === undefined || room.type === slots.roomType) &&
      slots.equipment.every((item) => room.equipment.includes(item)),
  );
}

const STOP_WORDS = new Set(['phong', 'cho', 'minh', 'toi', 'em', 'co', 'khong', 'mot', 'the', 'a', 'room', 'de', 'va', 'o', 'nao']);

const tokens = (text: string) =>
  foldVietnamese(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));

/**
 * Offline stand-in for the embedding ranker: share of query words found in the room text, plus a
 * small bonus for rooms that fit the group snugly so a pair is not sent to a 20-seat lab.
 */
export function rankRoomsLexically(query: string, rooms: readonly Room[], slots: BookingSlots): RankedRoom[] {
  const queryTokens = new Set(tokens(query));
  return rooms
    .map((room) => {
      const roomTokens = new Set(tokens(describeRoomForSearch(room)));
      const overlap = queryTokens.size === 0 ? 0 : [...queryTokens].filter((token) => roomTokens.has(token)).length / queryTokens.size;
      return { roomId: room.id, score: Math.round((overlap + capacityFit(room, slots)) * 1000) / 1000 };
    })
    .sort((a, b) => b.score - a.score);
}

/** 0.1 for an exact fit, falling towards 0 as the room gets bigger than the group needs. */
export function capacityFit(room: Room, slots: BookingSlots): number {
  if (slots.partySize === undefined) return 0;
  return 0.1 * (slots.partySize / room.capacity);
}
