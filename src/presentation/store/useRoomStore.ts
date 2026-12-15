import { create } from 'zustand';

import { repositories } from '../../di/container';
import { getMaintenanceAccess, type MaintenanceAccess } from '../../domain/permissions';
import type { RoomDraft } from '../../domain/repositories';
import type { Room, User } from '../../domain/types';
import { createId } from './storage';

export type { RoomDraft };
export type MaintenanceResult = { ok: true } | { ok: false; reason: Exclude<MaintenanceAccess, 'allowed'> | 'room_not_found' };

interface RoomState {
  rooms: Room[];
  addRoom: (draft: RoomDraft) => Room;
  updateRoom: (id: string, changes: Partial<RoomDraft>) => void;
  deleteRoom: (id: string) => void;
  /** Checked against `actor` here as well as in the UI, so a stale screen cannot switch a room outside its area. */
  setMaintenance: (input: { id: string; underMaintenance: boolean; actor: User; note?: string }) => MaintenanceResult;
}

const initial = repositories.rooms.getSnapshot();
let syncingFromRepo = false;

export const useRoomStore = create<RoomState>()((_, get) => ({
  rooms: initial.rooms,

  addRoom: (draft) => {
    const room: Room = { ...draft, id: createId('room') };
    void repositories.rooms.add(room).catch(() => undefined);
    return room;
  },

  updateRoom: (id, changes) => {
    void repositories.rooms.update(id, changes).catch(() => undefined);
  },

  deleteRoom: (id) => {
    void repositories.rooms.remove(id).catch(() => undefined);
  },

  setMaintenance: ({ id, underMaintenance, actor, note }) => {
    const target = get().rooms.find((room) => room.id === id);
    if (!target) return { ok: false, reason: 'room_not_found' };
    const access = getMaintenanceAccess(actor, target);
    if (access !== 'allowed') return { ok: false, reason: access };
    void repositories.rooms
      .update(id, { underMaintenance, maintenanceNote: underMaintenance ? note : undefined })
      .catch(() => undefined);
    return { ok: true };
  },
}));

repositories.rooms.subscribe((snapshot) => {
  syncingFromRepo = true;
  try {
    useRoomStore.setState({ rooms: snapshot.rooms });
  } finally {
    syncingFromRepo = false;
  }
});

useRoomStore.subscribe((state, prev) => {
  if (syncingFromRepo || state.rooms === prev.rooms) return;
  void repositories.rooms.replaceSnapshot({ rooms: state.rooms }).catch(() => undefined);
});
