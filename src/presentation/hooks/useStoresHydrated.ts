import { useSyncExternalStore } from 'react';

import { areRepositoriesHydrated, subscribeRepositoriesHydration } from '../../di/container';
import { usePreferencesStore } from '../store/usePreferencesStore';

const allHydrated = () => areRepositoriesHydrated() && usePreferencesStore.persist.hasHydrated();

function subscribeHydration(listener: () => void): () => void {
  const unsubscribeRepos = subscribeRepositoriesHydration(listener);
  const unsubscribePrefs = usePreferencesStore.persist.onFinishHydration(listener);
  return () => {
    unsubscribeRepos();
    unsubscribePrefs();
  };
}

/** True once every persisted repository and preference store has loaded from AsyncStorage. */
export function useStoresHydrated(): boolean {
  return useSyncExternalStore(subscribeHydration, allHydrated, allHydrated);
}
