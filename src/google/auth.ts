/**
 * WEB implementation — Google Identity Services (GIS) token client, asking
 * only for your name, e-mail and photo. (Android uses auth.native.ts.)
 */
import { GOOGLE_SCOPES, GOOGLE_WEB_CLIENT_ID } from '../config';
import { assertAllowedDomain, type AuthAdapter, type GoogleIdentity } from './authTypes';

type TokenResponse = { access_token?: string; error?: string; error_description?: string };

interface GisOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type?: string; message?: string }) => void;
  }): { requestAccessToken(o?: { prompt?: string }): void };
  revoke(token: string, done?: () => void): void;
}

type BrowserGlobals = {
  google?: { accounts?: { oauth2?: GisOAuth2 } };
  document?: {
    createElement(tag: string): { src: string; async: boolean; onload: () => void; onerror: () => void };
    head: { appendChild(el: unknown): void };
  };
};
const g = globalThis as unknown as BrowserGlobals;
const GIS_SRC = 'https://accounts.google.com/gsi/client';

let scriptPromise: Promise<void> | null = null;
let lastToken = '';

function loadGis(): Promise<void> {
  if (g.google?.accounts?.oauth2) return Promise.resolve();
  if (!g.document) return Promise.reject(new Error('Google sign-in needs a browser.'));
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const s = g.document!.createElement('script');
      s.src = GIS_SRC;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error('Could not load Google Sign-In. Check your internet connection.'));
      };
      g.document!.head.appendChild(s);
    });
  }
  return scriptPromise;
}

async function requestToken(): Promise<string> {
  await loadGis();
  const oauth2 = g.google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Google Sign-In failed to start.');
  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: GOOGLE_SCOPES.join(' '),
      callback: (r) =>
        r.error || !r.access_token ? reject(new Error(r.error_description || r.error || 'Sign-in failed.')) : resolve(r.access_token),
      error_callback: (e) =>
        reject(
          new Error(
            e?.type === 'popup_closed'
              ? 'The sign-in window was closed.'
              : e?.type === 'popup_failed_to_open'
                ? 'Pop-up blocked — allow pop-ups for this site and try again.'
                : e?.message || 'Google sign-in failed.',
          ),
        ),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}

export const googleAuth: AuthAdapter = {
  isConfigured: () => !!GOOGLE_WEB_CLIENT_ID,
  setupHint:
    'Google sign-in is not set up: put EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in .env.local (docs/GOOGLE_CLOUD_SETUP.md) and restart.',

  preload() {
    loadGis().catch(() => undefined);
  },

  async signIn(): Promise<GoogleIdentity> {
    if (!GOOGLE_WEB_CLIENT_ID) throw new Error(this.setupHint);
    const accessToken = await requestToken();
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw new Error('Could not read your Google profile.');
    const j = (await res.json()) as { email?: string; name?: string; picture?: string };
    if (!j.email) throw new Error('Google did not share your e-mail address.');
    try {
      assertAllowedDomain(j.email);
    } catch (e) {
      g.google?.accounts?.oauth2?.revoke(accessToken);
      throw e;
    }
    lastToken = accessToken;
    return { email: j.email, name: j.name || '', picture: j.picture || '', proof: { accessToken } };
  },

  async signOut() {
    const t = lastToken;
    lastToken = '';
    if (!t) return;
    try {
      await loadGis();
      g.google?.accounts?.oauth2?.revoke(t);
    } catch {
      /* offline — the Google token expires within the hour anyway */
    }
  },
};
