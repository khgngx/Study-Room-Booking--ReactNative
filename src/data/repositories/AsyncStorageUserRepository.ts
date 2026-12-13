import type { UserRepository } from '../../domain/repositories';
import type { User } from '../../domain/types';
import { AsyncStorageBox } from '../mappers/storageEnvelope';
import { SEED_USERS } from '../seed';

export const ACCOUNTS_STORAGE_KEY = 'vku-accounts';
export const ACCOUNTS_STORAGE_VERSION = 0;

export interface PersistedAccountsState {
  users: User[];
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();

export class AsyncStorageUserRepository implements UserRepository {
  private readonly box: AsyncStorageBox<PersistedAccountsState>;

  constructor() {
    this.box = new AsyncStorageBox<PersistedAccountsState>({
      key: ACCOUNTS_STORAGE_KEY,
      version: ACCOUNTS_STORAGE_VERSION,
      initialState: () => ({ users: SEED_USERS }),
    });
  }

  getSnapshot(): PersistedAccountsState {
    return this.box.getSnapshot();
  }

  hasHydrated(): boolean {
    return this.box.hasHydrated();
  }

  rehydrate(): Promise<void> {
    return this.box.hydrate();
  }

  subscribe(listener: (state: PersistedAccountsState) => void): () => void {
    return this.box.subscribe(listener);
  }

  onFinishHydration(listener: () => void): () => void {
    return this.box.onFinishHydration(listener);
  }

  replaceSnapshot(next: PersistedAccountsState): Promise<void> {
    return this.box.setState(next);
  }

  async getAll(): Promise<User[]> {
    return this.box.getSnapshot().users;
  }

  async findById(id: string): Promise<User | undefined> {
    return this.box.getSnapshot().users.find((user) => user.id === id);
  }

  async findByEmail(email: string): Promise<User | undefined> {
    const normalized = normalizeEmail(email);
    return this.box.getSnapshot().users.find((user) => user.email === normalized);
  }

  async add(user: User): Promise<void> {
    const current = this.box.getSnapshot();
    await this.box.setState({ users: [...current.users, user] });
  }

  async update(id: string, changes: Partial<User>): Promise<User | undefined> {
    const current = this.box.getSnapshot();
    let updated: User | undefined;
    const users = current.users.map((user) => {
      if (user.id !== id) return user;
      updated = { ...user, ...changes };
      return updated;
    });
    if (!updated) return undefined;
    await this.box.setState({ users });
    return updated;
  }
}
