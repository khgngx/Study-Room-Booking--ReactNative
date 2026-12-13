import type { OutboxMutation } from '../../domain/outbox';

/**
 * Platform-abstracted local persistence layer:
 * - Native (iOS/Android): backed by expo-sqlite (`localDatabase.native.ts`)
 * - Web: backed by AsyncStorage (`localDatabase.web.ts`) so web builds do not require COOP/COEP SharedArrayBuffer headers.
 */
export interface LocalDatabase {
  getCache<T>(key: string): Promise<T | null>;
  setCache<T>(key: string, value: T): Promise<void>;
  getOutboxMutations(): Promise<OutboxMutation[]>;
  upsertOutboxMutation(mutation: OutboxMutation): Promise<void>;
  deleteOutboxMutation(id: string): Promise<void>;
}
