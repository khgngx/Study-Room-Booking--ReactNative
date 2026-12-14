import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

import type { ConnectivityService } from '../../domain/repositories';

const FETCH_TIMEOUT_MS = 2_000;

function isStateOnline(state: NetInfoState): boolean {
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

export class NetInfoConnectivityService implements ConnectivityService {
  async isOnline(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const state = await Promise.race<NetInfoState | null>([
        NetInfo.fetch(),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), FETCH_TIMEOUT_MS);
        }),
      ]);
      return state ? isStateOnline(state) : true;
    } catch {
      return true;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  subscribe(listener: (online: boolean) => void): () => void {
    try {
      return NetInfo.addEventListener((state) => {
        listener(isStateOnline(state));
      });
    } catch {
      return () => undefined;
    }
  }
}
