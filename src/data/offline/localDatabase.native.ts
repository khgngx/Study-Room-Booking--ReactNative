import * as SQLite from 'expo-sqlite';

import type { OutboxAction, OutboxMutation, OutboxPayload, OutboxStatus } from '../../domain/outbox';
import { createLocalDatabase as createFallbackDatabase } from './localDatabase.web';
import type { LocalDatabase } from './types';

const DB_NAME = 'vku-study-rooms.db';
const SQLITE_INIT_TIMEOUT_MS = 3_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('SQLite init timeout')), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

interface OutboxRow {
  id: string;
  action: OutboxAction;
  booking_id: string;
  payload: string;
  status: OutboxStatus;
  attempts: number;
  created_at: number;
  next_retry_at: number;
  last_error: string | null;
}

interface CacheRow {
  value: string;
}

class SqliteLocalDatabase implements LocalDatabase {
  private dbPromise: Promise<SQLite.SQLiteDatabase | null> | null = null;
  private readonly fallback = createFallbackDatabase();

  private getDb(): Promise<SQLite.SQLiteDatabase | null> {
    if (!this.dbPromise) {
      this.dbPromise = withTimeout(this.init(), SQLITE_INIT_TIMEOUT_MS).catch(() => null);
    }
    return this.dbPromise;
  }

  private async init(): Promise<SQLite.SQLiteDatabase> {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS kv_cache (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS outbox_mutations (
        id TEXT PRIMARY KEY NOT NULL,
        action TEXT NOT NULL,
        booking_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        next_retry_at INTEGER NOT NULL,
        last_error TEXT
      );
      CREATE INDEX IF NOT EXISTS outbox_created_idx ON outbox_mutations (created_at);
    `);
    return db;
  }

  async getCache<T>(key: string): Promise<T | null> {
    const db = await this.getDb();
    if (!db) return this.fallback.getCache<T>(key);
    try {
      const row = await db.getFirstAsync<CacheRow>('SELECT value FROM kv_cache WHERE key = ?', key);
      if (!row) return null;
      return JSON.parse(row.value) as T;
    } catch {
      return this.fallback.getCache<T>(key);
    }
  }

  async setCache<T>(key: string, value: T): Promise<void> {
    const db = await this.getDb();
    if (!db) return this.fallback.setCache(key, value);
    try {
      await db.runAsync(
        'INSERT OR REPLACE INTO kv_cache (key, value, updated_at) VALUES (?, ?, ?)',
        key,
        JSON.stringify(value),
        Date.now(),
      );
    } catch {
      await this.fallback.setCache(key, value);
    }
  }

  async getOutboxMutations(): Promise<OutboxMutation[]> {
    const db = await this.getDb();
    if (!db) return this.fallback.getOutboxMutations();
    try {
      const rows = await db.getAllAsync<OutboxRow>(
        'SELECT id, action, booking_id, payload, status, attempts, created_at, next_retry_at, last_error FROM outbox_mutations ORDER BY created_at ASC',
      );
      return rows.map((row) => ({
        id: row.id,
        action: row.action,
        bookingId: row.booking_id,
        payload: JSON.parse(row.payload) as OutboxPayload,
        status: row.status,
        attempts: row.attempts,
        createdAt: row.created_at,
        nextRetryAt: row.next_retry_at,
        lastError: row.last_error ?? undefined,
      }));
    } catch {
      return this.fallback.getOutboxMutations();
    }
  }

  async upsertOutboxMutation(mutation: OutboxMutation): Promise<void> {
    const db = await this.getDb();
    if (!db) return this.fallback.upsertOutboxMutation(mutation);
    try {
      await db.runAsync(
        `INSERT OR REPLACE INTO outbox_mutations
          (id, action, booking_id, payload, status, attempts, created_at, next_retry_at, last_error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        mutation.id,
        mutation.action,
        mutation.bookingId,
        JSON.stringify(mutation.payload),
        mutation.status,
        mutation.attempts,
        mutation.createdAt,
        mutation.nextRetryAt,
        mutation.lastError ?? null,
      );
    } catch {
      await this.fallback.upsertOutboxMutation(mutation);
    }
  }

  async deleteOutboxMutation(id: string): Promise<void> {
    const db = await this.getDb();
    if (!db) return this.fallback.deleteOutboxMutation(id);
    try {
      await db.runAsync('DELETE FROM outbox_mutations WHERE id = ?', id);
    } catch {
      await this.fallback.deleteOutboxMutation(id);
    }
  }
}

export function createLocalDatabase(): LocalDatabase {
  return new SqliteLocalDatabase();
}
