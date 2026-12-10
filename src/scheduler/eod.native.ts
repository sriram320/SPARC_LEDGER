/**
 * ANDROID background work:
 *  • a background task (expo-background-task, ≥15 min cadence chosen by
 *    Android) that uploads entries saved offline once the phone is back online
 *    — even if the app is closed; and
 *  • a DAILY end-of-day reminder notification at the configured time.
 *
 * TaskManager.defineTask must run at module scope — index.ts imports this file
 * first so the task exists even when Android wakes the app headlessly.
 */
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { applySyncResult, runSync, uploadedLocalRefs } from '../api/sync';
import { permsFor } from '../domain/access';
import { isOnline } from '../lib/network';
import { deleteReceipt } from '../receipts/receiptStore';
import { loadData, loadSession, loadSettings, saveData, saveSettings } from '../storage/db';
import type { Settings } from '../types';

export const EOD_TASK = 'sparc-eod-sync';
const REMINDER_ID = 'sparc-eod-reminder';
const CHANNEL_ID = 'eod-sync';

async function runBackgroundSync(): Promise<void> {
  const session = await loadSession();
  if (!session?.apiToken || session.apiTokenExpires < Date.now()) return;
  const data = await loadData();
  const perms = permsFor(data.me);
  if (!perms.level || !(await isOnline())) return;
  const out = await runSync(data, session, { canUpload: perms.canLog });
  const merged = applySyncResult(await loadData(), out);
  await saveData(merged);
  for (const ref of uploadedLocalRefs(out, merged)) await deleteReceipt(ref).catch(() => undefined);
  const latest = await loadSettings();
  await saveSettings({ ...latest, lastSyncAt: out.response.stamp ?? latest.lastSyncAt, lastSyncError: '' });
}

TaskManager.defineTask(EOD_TASK, async () => {
  try {
    await runBackgroundSync();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export function initNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export async function applyEodSchedule(settings: Settings): Promise<string> {
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'End-of-day reminder',
    // eslint-disable-next-line import/namespace -- exported via `export *`; the import plugin can't follow it (tsc verifies it)
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => undefined);
  const registered = await TaskManager.isTaskRegisteredAsync(EOD_TASK);
  if (!registered) await BackgroundTask.registerTaskAsync(EOD_TASK, { minimumInterval: 15 });

  if (!settings.autoSync) return 'Daily reminder is off. Entries still upload automatically.';

  const perm = await Notifications.requestPermissionsAsync();
  const [hour, minute] = settings.eodTime.split(':').map(Number);
  if (perm.granted) {
    await Notifications.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: {
        title: 'End of day',
        body: 'Anything spent today that is not logged yet? Tap to open SPARC Ledger.',
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, channelId: CHANNEL_ID },
    });
  }
  return `Reminder every day at ${settings.eodTime}${perm.granted ? '' : ' (notifications are blocked in Android settings)'}.`;
}

export async function notifyNow(title: string, body: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: null });
  } catch {
    /* ignore */
  }
}
