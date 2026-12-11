import { useEffect } from 'react';
import { isWeb } from './platform';

const MARK = 'sparcBack';
const marked = (state: unknown) => !!state && typeof state === 'object' && MARK in state;

/**
 * Web: the browser's back button, and the back swipe on phones, move back inside
 * the app before they leave it. While there is somewhere to go back to, one extra
 * entry sits in the browser's history for "back" to use up.
 */
export function useBrowserBack(canGoBack: boolean, goBack: () => boolean): void {
  useEffect(() => {
    if (!isWeb) return;
    if (canGoBack && !marked(window.history.state)) window.history.pushState({ [MARK]: true }, '');
    const onPop = (e: PopStateEvent) => {
      if (marked(e.state)) return; // "forward"
      if (!goBack()) window.history.back(); // nothing left in the app: really leave
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [canGoBack, goBack]);
}
