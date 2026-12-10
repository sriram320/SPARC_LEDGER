/**
 * WEB network status (browser online/offline events).
 * Android uses network.native.ts (expo-network).
 */
type Win = {
  navigator?: { onLine?: boolean };
  addEventListener?: (type: string, fn: () => void) => void;
  removeEventListener?: (type: string, fn: () => void) => void;
};
const w = globalThis as unknown as Win;

export async function isOnline(): Promise<boolean> {
  return w.navigator?.onLine !== false;
}

/** Calls back with true/false whenever the connection changes. Returns an unsubscribe function. */
export function watchNetwork(cb: (online: boolean) => void): () => void {
  if (!w.addEventListener) return () => undefined;
  const on = () => cb(true);
  const off = () => cb(false);
  w.addEventListener('online', on);
  w.addEventListener('offline', off);
  return () => {
    w.removeEventListener?.('online', on);
    w.removeEventListener?.('offline', off);
  };
}
