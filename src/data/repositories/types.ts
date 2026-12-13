import type {
  BookingRepository,
  PolicyRepository,
  RoomRepository,
  UserRepository,
} from '../../domain/repositories';
import type { PersistedPolicyState } from '../mappers/policyMapper';
import type { PersistedRoomsState } from '../mappers/roomMapper';
import type { PersistedBookingsState } from './AsyncStorageBookingRepository';
import type { PersistedAccountsState } from './AsyncStorageUserRepository';

export interface ReactiveRepository<TSnapshot> {
  getSnapshot(): TSnapshot;
  hasHydrated(): boolean;
  rehydrate(): Promise<void>;
  subscribe(listener: (state: TSnapshot) => void): () => void;
  onFinishHydration(listener: () => void): () => void;
  replaceSnapshot(next: TSnapshot): Promise<void>;
  startRealtime?(): () => void;
}

export type ManagedBookingRepository = BookingRepository & ReactiveRepository<PersistedBookingsState>;
export type ManagedRoomRepository = RoomRepository & ReactiveRepository<PersistedRoomsState>;
export type ManagedUserRepository = UserRepository & ReactiveRepository<PersistedAccountsState>;
export type ManagedPolicyRepository = PolicyRepository & ReactiveRepository<PersistedPolicyState>;
