import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

import type { ConnectivityService } from '../../domain/repositories';

function isStateOnline(state: NetInfoState): boolean {
  if (state.isConnected === false) return false;
  if (state.isInternetReachable === false) return false;
  return true;
}

export class NetInfoConnectivityService implements ConnectivityService {
  async isOnline(): Promise<boolean> {
    try {
      const state = await NetInfo.fetch();
      return isStateOnline(state);
    } catch {
      return true;
    }
  }

  subscribe(listener: (online: boolean) => void): () => void {
    return NetInfo.addEventListener((state) => {
      listener(isStateOnline(state));
    });
  }
}
