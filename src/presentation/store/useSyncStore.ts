import { create } from 'zustand';

import { connectivityService, repositories, useCases } from '../../di/container';
import type { OutboxMutation } from '../../domain/outbox';

interface SyncState {
  isOnline: boolean;
  isSyncing: boolean;
  mutations: OutboxMutation[];
  syncNow: () => Promise<void>;
  dismissConflict: (mutationId: string) => Promise<void>;
}

const initial = repositories.outbox.getSnapshot();

export const useSyncStore = create<SyncState>()((set) => ({
  isOnline: true,
  isSyncing: false,
  mutations: initial.mutations,

  syncNow: async () => {
    set({ isSyncing: true });
    try {
      await useCases.syncOutbox.execute({ force: true });
    } finally {
      set({ isSyncing: false });
    }
  },

  dismissConflict: async (mutationId) => {
    await repositories.outbox.remove(mutationId);
  },
}));

repositories.outbox.subscribe((snapshot) => {
  const isSyncing = snapshot.mutations.some((m) => m.status === 'syncing');
  useSyncStore.setState({ mutations: snapshot.mutations, isSyncing });
});

connectivityService.subscribe((isOnline) => {
  useSyncStore.setState({ isOnline });
});

void connectivityService
  .isOnline()
  .then((isOnline) => {
    useSyncStore.setState({ isOnline });
  })
  .catch(() => undefined);

export function selectPendingBookingIds(mutations: OutboxMutation[]): string[] {
  return mutations
    .filter((m) => m.status === 'pending' || m.status === 'syncing')
    .map((m) => m.bookingId);
}

export function selectConflictMutations(mutations: OutboxMutation[]): OutboxMutation[] {
  return mutations.filter((m) => m.status === 'conflict');
}
