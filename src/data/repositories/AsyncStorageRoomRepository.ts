import type { RoomRepository } from '../../domain/repositories';
import type { Room } from '../../domain/types';
import {
  migratePersistedRooms,
  ROOMS_STORAGE_KEY,
  ROOMS_STORAGE_VERSION,
  type PersistedRoomsState,
} from '../mappers/roomMapper';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import { SEED_ROOMS } from '../seed';

export class AsyncStorageRoomRepository implements RoomRepository {
  private readonly box: AsyncStorageBox<PersistedRoomsState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedRoomsState>({
      key: ROOMS_STORAGE_KEY,
      version: ROOMS_STORAGE_VERSION,
      initialState: () => ({ rooms: SEED_ROOMS }),
      migrate: (persisted) => migratePersistedRooms(persisted),
    });
  }

  getSnapshot(): PersistedRoomsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedRoomsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedRoomsState): Promise<void> {
    return this.box.setState(next);
  }

  async getAll(): Promise<Room[]> {
    return this.box.getSnapshot().rooms;
  }

  async findById(id: string): Promise<Room | undefined> {
    return this.box.getSnapshot().rooms.find((room) => room.id === id);
  }

  async add(room: Room): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ rooms: [...current.rooms, room] });
  }

  async update(id: string, changes: Partial<Room>): Promise<Room | undefined> {
    const current = this.box.getSnapshot();
    let updated: Room | undefined;
    const rooms = current.rooms.map((room) => {
      if (room.id !== id) return room;
      updated = { ...room, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.box.setState({ rooms });
    return updated;
  }

  async remove(id: string): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ rooms: current.rooms.filter((room) => room.id !== id) });
  }
}
