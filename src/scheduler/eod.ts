/**
 * WEB version of the end-of-day reminder. Browsers cannot run code while the
 * tab is closed; while the page is open the app uploads automatically (see
 * useAutoSync) and can show a browser notification at the EOD time.
 * Android uses eod.native.ts (daily notification + background upload).
 */
import type { Settings } from '../types';

type NotificationLike = {
  permission: string;
  requestPermission(): Promise<string>;
  new (title: string, opts?: { body?: string }): unknown;
};
const NotificationCtor = (globalThis as unknown as { Notification?: NotificationLike }).Notification;

export const EOD_TASK = 'sparc-eod-sync';

export function initNotifications(): void {
  /* nothing to do on web */
}

export async function applyEodSchedule(settings: Settings): Promise<string> {
  if (!settings.autoSync) return 'Daily reminder is off. Entries still upload automatically while the page is open.';
  if (NotificationCtor && NotificationCtor.permission === 'default') {
    try {
      await NotificationCtor.requestPermission();
    } catch {
      /* ignore */
    }
  }
  return (
    `While this page is open you get a reminder at ${settings.eodTime}. ` +
    'Entries upload automatically whenever you are online.'
  );
}

export async function notifyNow(title: string, body: string): Promise<void> {
  if (NotificationCtor?.permission !== 'granted') return;
  try {
    new NotificationCtor(title, { body });
  } catch {
    /* some mobile browsers only allow notifications from a service worker */
  }
}
