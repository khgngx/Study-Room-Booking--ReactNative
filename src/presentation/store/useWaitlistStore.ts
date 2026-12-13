import { create } from 'zustand';

import type { JoinWaitlistResult, LeaveWaitlistResult } from '../../application/useCases';
import { repositories, useCases } from '../../di/container';
import type { MinuteRange } from '../../domain/conflict';
import type { WaitlistEntry } from '../../domain/types';

interface WaitlistState {
  entries: WaitlistEntry[];
  joinWaitlist: (input: { userId: string | null; roomId: string; dateKey: string; slot: MinuteRange }) => Promise<JoinWaitlistResult>;
  leaveWaitlist: (input: { userId: string | null; entryId: string }) => Promise<LeaveWaitlistResult>;
}

const initial = repositories.waitlist.getSnapshot();

export const useWaitlistStore = create<WaitlistState>()(() => ({
  entries: initial.entries,

  joinWaitlist: (input) => useCases.joinWaitlist.execute(input),

  leaveWaitlist: (input) => useCases.leaveWaitlist.execute(input),
}));

repositories.waitlist.subscribe((snapshot) => {
  useWaitlistStore.setState({ entries: snapshot.entries });
});
