import type { ConnectivityService } from '../../domain/repositories';
import type { Policy, Room, User } from '../../domain/types';
import type { PersistedPolicyState } from '../mappers/policyMapper';
import type { PersistedRoomsState } from '../mappers/roomMapper';
import type { PersistedAccountsState } from '../repositories/AsyncStorageUserRepository';
import { ReactiveBox } from '../repositories/reactiveBox';
import type {
  ManagedPolicyRepository,
  ManagedRoomRepository,
  ManagedUserRepository,
} from '../repositories/types';
import type { LocalDatabase } from './types';

const REMOTE_REHYDRATE_TIMEOUT_MS = 4_000;

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export class CachedRoomRepository implements ManagedRoomRepository {
  private readonly box: ReactiveBox<PersistedRoomsState>;
  private static readonly KEY = 'rooms:snapshot';

  constructor(
    private readonly db: LocalDatabase,
    private readonly remote: ManagedRoomRepository,
    private readonly connectivity: ConnectivityService,
  ) {
    this.box = new ReactiveBox<PersistedRoomsState>(remote.getSnapshot());
    this.remote.subscribe((snapshot) => {
      this.box.setState(snapshot);
      void this.db.setCache(CachedRoomRepository.KEY, snapshot);
    });
  }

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
    await this.db.setCache(CachedRoomRepository.KEY, next);
  }

  async rehydrate(): Promise<void> {
    try {
      const cached = await this.db.getCache<PersistedRoomsState>(CachedRoomRepository.KEY);
      if (cached) this.box.setState(cached);
      if (await this.connectivity.isOnline()) {
        await withTimeout(this.remote.rehydrate().catch(() => undefined), REMOTE_REHYDRATE_TIMEOUT_MS);
      }
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    return this.remote.startRealtime?.() ?? (() => undefined);
  }

  getAll(): Promise<Room[]> {
    return Promise.resolve(this.box.getSnapshot().rooms);
  }

  findById(id: string): Promise<Room | undefined> {
    return Promise.resolve(this.box.getSnapshot().rooms.find((room) => room.id === id));
  }

  add(room: Room): Promise<void> {
    return this.remote.add(room);
  }

  update(id: string, changes: Partial<Room>): Promise<Room | undefined> {
    return this.remote.update(id, changes);
  }

  remove(id: string): Promise<void> {
    return this.remote.remove(id);
  }
}

export class CachedUserRepository implements ManagedUserRepository {
  private readonly box: ReactiveBox<PersistedAccountsState>;
  private static readonly KEY = 'users:snapshot';

  constructor(
    private readonly db: LocalDatabase,
    private readonly remote: ManagedUserRepository,
    private readonly connectivity: ConnectivityService,
  ) {
    this.box = new ReactiveBox<PersistedAccountsState>(remote.getSnapshot());
    this.remote.subscribe((snapshot) => {
      this.box.setState(snapshot);
      void this.db.setCache(CachedUserRepository.KEY, snapshot);
    });
  }

  getSnapshot(): PersistedAccountsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedAccountsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedAccountsState): Promise<void> {
    this.box.setState(next);
    await this.db.setCache(CachedUserRepository.KEY, next);
  }

  async rehydrate(): Promise<void> {
    try {
      const cached = await this.db.getCache<PersistedAccountsState>(CachedUserRepository.KEY);
      if (cached) this.box.setState(cached);
      if (await this.connectivity.isOnline()) {
        await withTimeout(this.remote.rehydrate().catch(() => undefined), REMOTE_REHYDRATE_TIMEOUT_MS);
      }
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    return this.remote.startRealtime?.() ?? (() => undefined);
  }

  getAll(): Promise<User[]> {
    return Promise.resolve(this.box.getSnapshot().users);
  }

  async findById(id: string): Promise<User | undefined> {
    const cached = this.box.getSnapshot().users.find((u) => u.id === id);
    if (cached) return cached;
    if (await this.connectivity.isOnline()) return this.remote.findById(id);
    return undefined;
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const normalized = email.trim().toLowerCase();
    const cached = this.box.getSnapshot().users.find((u) => u.email === normalized);
    if (cached) return cached;
    if (await this.connectivity.isOnline()) return this.remote.findByEmail(email);
    return undefined;
  }

  add(user: User): Promise<void> {
    return this.remote.add(user);
  }

  update(id: string, changes: Partial<User>): Promise<User | undefined> {
    return this.remote.update(id, changes);
  }
}

export class CachedPolicyRepository implements ManagedPolicyRepository {
  private readonly box: ReactiveBox<PersistedPolicyState>;
  private static readonly KEY = 'policy:snapshot';

  constructor(
    private readonly db: LocalDatabase,
    private readonly remote: ManagedPolicyRepository,
    private readonly connectivity: ConnectivityService,
  ) {
    this.box = new ReactiveBox<PersistedPolicyState>(remote.getSnapshot());
    this.remote.subscribe((snapshot) => {
      this.box.setState(snapshot);
      void this.db.setCache(CachedPolicyRepository.KEY, snapshot);
    });
  }

  getSnapshot(): PersistedPolicyState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  subscribe(listener: (state: PersistedPolicyState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  async replaceSnapshot(next: PersistedPolicyState): Promise<void> {
    this.box.setState(next);
    await this.db.setCache(CachedPolicyRepository.KEY, next);
  }

  async rehydrate(): Promise<void> {
    try {
      const cached = await this.db.getCache<PersistedPolicyState>(CachedPolicyRepository.KEY);
      if (cached) this.box.setState(cached);
      if (await this.connectivity.isOnline()) {
        await withTimeout(this.remote.rehydrate().catch(() => undefined), REMOTE_REHYDRATE_TIMEOUT_MS);
      }
    } finally {
      this.box.markHydrated();
    }
  }

  startRealtime(): () => void {
    return this.remote.startRealtime?.() ?? (() => undefined);
  }

  get(): Promise<Policy> {
    return Promise.resolve(this.box.getSnapshot().policy);
  }

  update(changes: Partial<Policy>): Promise<Policy> {
    return this.remote.update(changes);
  }
}
