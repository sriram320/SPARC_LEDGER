import { isWeb } from './platform';

const APP_FILE = /src="([^"]*\/_expo\/static\/js\/web\/[^"]+\.js)"/;

/**
 * Web: when a newer version of the app was published, reload the page to get it.
 * Everything is saved on the device, so nothing is lost. Android: does nothing.
 */
export async function loadNewVersion(): Promise<void> {
  if (!isWeb) return;
  const running = APP_FILE.exec(document.documentElement.outerHTML)?.[1];
  if (!running) return; // development
  try {
    const res = await fetch(window.location.pathname, { cache: 'no-store' });
    const published = res.ok ? APP_FILE.exec(await res.text())?.[1] : undefined;
    if (published && published !== running) window.location.reload();
  } catch {
    /* offline: next time */
  }
}
