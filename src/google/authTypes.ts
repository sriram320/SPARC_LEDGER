import { ALLOWED_EMAIL_DOMAIN } from '../config';

/**
 * "Sign in with Google" — used only to prove who you are. The SPARC server
 * checks the token with Google and gives the app its own session, so the app
 * never needs access to anyone's Google Drive or Sheets.
 *  - src/google/auth.ts         → web (Google Identity Services)
 *  - src/google/auth.native.ts  → Android (@react-native-google-signin)
 */
export interface GoogleIdentity {
  email: string;
  name: string;
  picture: string;
  /** Sent to the server once, to be verified with Google. */
  proof: { accessToken?: string; idToken?: string };
}

export interface AuthAdapter {
  /** True when an OAuth client ID is configured for this build. */
  isConfigured(): boolean;
  /** Short hint shown when not configured. */
  setupHint: string;
  /** Warm up (load scripts) so the sign-in pop-up opens inside the user's tap. */
  preload(): void;
  signIn(): Promise<GoogleIdentity>;
  signOut(): Promise<void>;
}

/** Throws if ALLOWED_EMAIL_DOMAIN is set and the account is outside it. */
export function assertAllowedDomain(email: string): void {
  if (!ALLOWED_EMAIL_DOMAIN) return;
  if (!email.toLowerCase().endsWith('@' + ALLOWED_EMAIL_DOMAIN)) {
    throw new Error(`Please sign in with your @${ALLOWED_EMAIL_DOMAIN} account.`);
  }
}
