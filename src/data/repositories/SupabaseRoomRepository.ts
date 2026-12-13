import type { SupabaseClient } from '@supabase/supabase-js';

import type { Room } from '../../domain/types';
import type { PersistedRoomsState } from '../mappers/roomMapper';
import { toDomainError } from '../supabase/errors';
import { roomFromRow, roomPatchToRow, roomToInsertRow, type DbRoomRow } from '../supabase/mappers';
import { ReactiveBox } from './reactiveBox';
import type { ManagedRoomRepository } from './types';

function sortRooms(rooms: Room[]): Room[] {
  return [...rooms].sort(
    (a, b) => a.building.localeCompare(b.building) || a.floor - b.floor || a.code.localeCompare(b.code),
  );
}

function upsertRoom(rooms: Room[], incoming: Room): Room[] {
  const index = rooms.findIndex((item) => item.id === incoming.id);
  const next = index === -1 ? [...rooms, incoming] : rooms.map((item, i) => (i === index ? incoming : item));
  return sortRooms(next);
}

export class SupabaseRoomRepository implements ManagedRoomRepository {
  private readonly box = new ReactiveBox<PersistedRoomsState>({ rooms: [] });

  constructor(private readonly client: SupabaseClient) {}

  getSnapshot(): PersistedRoomsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedRoomsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedRoomsState): Promise<void> {
    this.box.setState(next);
  }

  async rehydrate(): Promise<void> {
    try {
      const { data: sessionData } = await this.client.auth.getSession();
      if (!sessionData.session) {
        this.box.setState({ rooms: [] });
        return;
      }

      const { data, error } = await this.client
        .from('rooms')
        .select('*')
        .order('building', { ascending: true })
        .order('floor', { ascending: true })
        .order('code', { ascending: true });

      if (error) throw toDomainError(error);
      this.box.setState({ rooms: ((data ?? []) as DbRoomRow[]).map(roomFromRow) });
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    const channel = this.client
      .channel('public:rooms')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, (payload) => {
        const current = this.box.getSnapshot();
        if (payload.eventType === 'DELETE') {
          const oldId = (payload.old as Partial<DbRoomRow> | null)?.id;
          if (!oldId) return;
          this.box.setState({ rooms: current.rooms.filter((item) => item.id !== oldId) });
          return;
        }
        const row = payload.new as DbRoomRow | null;
        if (!row?.id) return;
        this.box.setState({ rooms: upsertRoom(current.rooms, roomFromRow(row)) });
      })
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  async getAll(): Promise<Room[]> {
    return this.box.getSnapshot().rooms;
  }

  async findById(id: string): Promise<Room | undefined> {
    return this.box.getSnapshot().rooms.find((room) => room.id === id);
  }

  async add(room: Room): Promise<void> {
    const { data, error } = await this.client
      .from('rooms')
      .insert(roomToInsertRow(room))
      .select('*')
      .single();

    if (error) throw toDomainError(error);

    const saved = roomFromRow(data as DbRoomRow);
    this.box.setState({ rooms: upsertRoom(this.box.getSnapshot().rooms, saved) });
  }

  async update(id: string, changes: Partial<Room>): Promise<Room | undefined> {
    const patch = roomPatchToRow(changes);
    if (Object.keys(patch).length === 0) return this.findById(id);

    const { data, error } = await this.client
      .from('rooms')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw toDomainError(error);

    const saved = roomFromRow(data as DbRoomRow);
    this.box.setState({ rooms: upsertRoom(this.box.getSnapshot().rooms, saved) });
    return saved;
  }

  async remove(id: string): Promise<void> {
    const { error } = await this.client.from('rooms').delete().eq('id', id);
    if (error) throw toDomainError(error);

    this.box.setState({
      rooms: this.box.getSnapshot().rooms.filter((room) => room.id !== id),
    });
  }
}
