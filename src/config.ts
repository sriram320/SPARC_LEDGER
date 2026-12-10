/**
 * Build-time configuration. EXPO_PUBLIC_* variables are inlined into the bundle
 * at build time (they are NOT secret — an OAuth client ID and a web-app URL are
 * public by design). Set them in `.env.local` for local runs, as GitHub
 * repository variables for the web deploy, and with `eas env:set` for APK builds.
 */

export const APP_NAME = 'SPARC Ledger';

export const ORG_NAME =
  process.env.EXPO_PUBLIC_ORG_NAME || 'Space Propulsion Aerospace and Research Pvt Ltd';

/** OAuth 2.0 client ID of type "Web application" (used by web AND Android). */
export const GOOGLE_WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '';

/** The SPARC server: the Apps Script web-app URL (…/exec), or the local test server. */
export const SPARC_API_URL = process.env.EXPO_PUBLIC_SPARC_API_URL || '';

/** True while the app talks to the local test server (data stays on that PC, not in the Google Sheet). */
export const IS_TEST_SERVER = /^https?:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/i.test(SPARC_API_URL);

/**
 * Local testing only: shows "Developer sign-in" (type any e-mail). It works
 * ONLY against the local test server — the real server rejects these logins.
 */
export const DEV_LOGIN = process.env.EXPO_PUBLIC_DEV_LOGIN === '1';

/** Optional: only allow Google accounts from this domain, e.g. "sparc.in". */
export const ALLOWED_EMAIL_DOMAIN = (process.env.EXPO_PUBLIC_ALLOWED_EMAIL_DOMAIN || '')
  .trim()
  .toLowerCase()
  .replace(/^@/, '');

/** Sign-in only needs who you are — the server owns the sheet and Drive. */
export const GOOGLE_SCOPES = ['openid', 'email', 'profile'];

export const DEFAULT_EOD_TIME = '22:00';
/** How often the app checks the server for teammates' new entries while open. */
export const PULL_EVERY_MS = 5 * 60_000;
/** Wait this long after a change before uploading (batches quick edits). */
export const PUSH_DELAY_MS = 2500;
