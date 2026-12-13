import { create } from 'zustand';

import { repositories } from '../../di/container';
import type { Policy } from '../../domain/types';

interface PolicyState {
  policy: Policy;
  updatePolicy: (changes: Partial<Policy>) => void;
}

const initial = repositories.policies.getSnapshot();
let syncingFromRepo = false;

export const usePolicyStore = create<PolicyState>()(() => ({
  policy: initial.policy,

  updatePolicy: (changes) => {
    void repositories.policies.update(changes);
  },
}));

repositories.policies.subscribe((snapshot) => {
  syncingFromRepo = true;
  usePolicyStore.setState({ policy: snapshot.policy });
  syncingFromRepo = false;
});

usePolicyStore.subscribe((state, prev) => {
  if (syncingFromRepo || state.policy === prev.policy) return;
  void repositories.policies.replaceSnapshot({ policy: state.policy });
});
