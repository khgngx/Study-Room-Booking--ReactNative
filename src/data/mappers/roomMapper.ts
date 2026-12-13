import type { Room } from '../../domain/types';
import { SEED_ROOMS } from '../seed';

export interface PersistedRoomsState {
  rooms: Room[];
}

export const ROOMS_STORAGE_KEY = 'vku-rooms';
export const ROOMS_STORAGE_VERSION = 2;

/**
 * Migrates rooms saved under older schemas:
 * v0 rooms had no `code` and used the door code as their name;
 * v1 rooms had no `description`.
 */
export function migratePersistedRooms(persisted: unknown): PersistedRoomsState {
  const saved = (persisted as { rooms?: (Omit<Room, 'code'> & { code?: string })[] } | null)?.rooms ?? SEED_ROOMS;
  const rooms = saved.map((room): Room => {
    const seed = SEED_ROOMS.find((candidate) => candidate.id === room.id);
    const description = room.description ?? seed?.description;
    if (room.code) return { ...room, code: room.code, description };
    return seed
      ? { ...room, code: seed.code, name: seed.name, type: seed.type, description }
      : { ...room, code: room.name };
  });
  return { rooms };
}
