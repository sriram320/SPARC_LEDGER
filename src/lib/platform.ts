import { Alert, Linking, Platform, Share } from 'react-native';

type WebWindow = { confirm?: (m: string) => boolean; open?: (url: string, target: string) => unknown };
const w = globalThis as unknown as WebWindow;

/** Cross-platform confirm dialog (React Native's Alert has no buttons on web). */
export function confirmAsync(
  title: string,
  message: string,
  confirmLabel = 'OK',
  destructive = false,
): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(w.confirm ? w.confirm(`${title}\n\n${message}`) : true);
  }
  return new Promise((resolve) =>
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

export function openUrl(url: string): void {
  if (Platform.OS === 'web' && w.open) {
    w.open(url, '_blank');
    return;
  }
  Linking.openURL(url).catch(() => undefined);
}

export const isWeb = Platform.OS === 'web';

/**
 * Web: keeps swipes and pulls inside the app. Without it, swiping past the end
 * makes the browser go back a page (leaving the app), and pulling down reloads it.
 * Only on the page itself: set on the scrolling parts too, Chrome stops obeying it.
 */
export function keepGesturesInApp(): void {
  if (!isWeb) return;
  for (const el of [document.documentElement, document.body]) el.style.setProperty('overscroll-behavior', 'none');
}

type WebNavigator = { share?: (d: { text: string }) => Promise<void>; clipboard?: { writeText(t: string): Promise<void> } };

/** Share sheet on phones; on the web: the browser share sheet, else copy to the clipboard. */
export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  if (Platform.OS === 'web') {
    const n = (globalThis as unknown as { navigator?: WebNavigator }).navigator;
    try {
      if (n?.share) {
        await n.share({ text });
        return 'shared';
      }
      if (n?.clipboard) {
        await n.clipboard.writeText(text);
        return 'copied';
      }
    } catch {
      /* cancelled or blocked */
    }
    return 'failed';
  }
  try {
    await Share.share({ message: text });
    return 'shared';
  } catch {
    return 'failed';
  }
}
