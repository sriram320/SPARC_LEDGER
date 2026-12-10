/** ANDROID network status via expo-network. */
import * as Network from 'expo-network';

const reachable = (s: { isConnected?: boolean; isInternetReachable?: boolean }) =>
  !!s.isConnected && s.isInternetReachable !== false;

export async function isOnline(): Promise<boolean> {
  try {
    return reachable(await Network.getNetworkStateAsync());
  } catch {
    return true; // unknown: try anyway, a failed request is handled as offline
  }
}

export function watchNetwork(cb: (online: boolean) => void): () => void {
  const sub = Network.addNetworkStateListener((s) => cb(reachable(s)));
  return () => sub.remove();
}
