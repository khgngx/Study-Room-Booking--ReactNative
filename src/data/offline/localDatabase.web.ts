import AsyncStorage from '@react-native-async-storage/async-storage';

import type { OutboxMutation } from '../../domain/outbox';
import type { LocalDatabase } from './types';

const CACHE_PREFIX = 'vku-offline-cache:';
const OUTBOX_KEY = 'vku-offline-outbox';

/**
 * Web & fallback implementation backed by AsyncStorage (localStorage on web).
 * Avoids requiring COOP/COEP SharedArrayBuffer headers for expo-sqlite WASM on web deployments.
 */
class AsyncStorageLocalDatabase implements LocalDatabase {
  private outboxWriteChain: Promise<void> = Promise.resolve();

  private serializeOutboxWrite(work: () => Promise<void>): Promise<void> {
    const run = this.outboxWriteChain.then(work);
    this.outboxWriteChain = run.catch(() => undefined);
    return run;
  }

  async getCache<T>(key: string): Promise<T | null> {
    const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setCache<T>(key: string, value: T): Promise<void> {
    await AsyncStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(value));
  }

  async getOutboxMutations(): Promise<OutboxMutation[]> {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as OutboxMutation[];
      return Array.isArray(parsed) ? parsed.sort((a, b) => a.createdAt - b.createdAt) : [];
    } catch {
      return [];
    }
  }

  upsertOutboxMutation(mutation: OutboxMutation): Promise<void> {
    return this.serializeOutboxWrite(async () => {
      const all = await this.getOutboxMutations();
      const index = all.findIndex((item) => item.id === mutation.id);
      const next = index === -1 ? [...all, mutation] : all.map((item, i) => (i === index ? mutation : item));
      await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(next));
    });
  }

  deleteOutboxMutation(id: string): Promise<void> {
    return this.serializeOutboxWrite(async () => {
      const all = await this.getOutboxMutations();
      await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(all.filter((item) => item.id !== id)));
    });
  }
}

export function createLocalDatabase(): LocalDatabase {
  return new AsyncStorageLocalDatabase();
}
