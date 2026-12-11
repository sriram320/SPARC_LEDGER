import { useCallback } from 'react';
import { isAuthError } from '../api/client';
import { useToast } from '../components/Toast';
import { loadNewVersion } from '../lib/newVersion';
import { useStore } from './AppStore';

/** Pull down to refresh: fetches the team's latest entries, and the latest app if there is a newer one. */
export function useRefresh(): () => Promise<void> {
  const { syncNow, syncing } = useStore();
  const toast = useToast();
  return useCallback(async () => {
    try {
      const report = await syncNow();
      if (report) toast('Up to date', 'ok');
      else if (syncing) toast('Already refreshing…');
    } catch (e) {
      toast(isAuthError(e) ? 'Sign in again to refresh.' : (e as Error).message, 'err');
      return;
    }
    await loadNewVersion();
  }, [syncNow, syncing, toast]);
}
