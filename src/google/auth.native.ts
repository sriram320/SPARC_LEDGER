/**
 * ANDROID implementation — native Google Sign-In (name, e-mail, photo only).
 * Requires the APK / development build (it does NOT run inside Expo Go).
 * Google matches this app by package name + SHA-1 signing fingerprint
 * (Android OAuth client); `webClientId` makes Google issue an ID token the
 * SPARC server can verify.
 */
import type * as GSI from '@react-native-google-signin/google-signin';
import { GOOGLE_WEB_CLIENT_ID } from '../config';
import { assertAllowedDomain, type AuthAdapter, type GoogleIdentity } from './authTypes';

type Lib = typeof GSI;
let lib: Lib | null = null;
let configured = false;

function getLib(): Lib {
  if (!lib) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      lib = require('@react-native-google-signin/google-signin') as Lib;
    } catch {
      throw new Error('Google Sign-In is not available in Expo Go. Install the APK build instead (docs/BUILD_APK.md).');
    }
  }
  if (!configured) {
    lib.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID || undefined, offlineAccess: false });
    configured = true;
  }
  return lib;
}

function friendly(e: unknown): Error {
  const l = lib;
  const msg = e instanceof Error ? e.message : String(e);
  const code = l && l.isErrorWithCode(e) ? String(e.code) : '';
  if (code === l?.statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
    return new Error('Google Play Services is missing or out of date on this phone.');
  }
  if (code === l?.statusCodes.IN_PROGRESS) return new Error('Sign-in is already in progress.');
  if (code === '10' || /DEVELOPER_ERROR/i.test(msg) || /DEVELOPER_ERROR/i.test(code)) {
    return new Error(
      'Google rejected this build (DEVELOPER_ERROR). Add this APK’s SHA-1 fingerprint to an Android OAuth client ' +
        'for package com.sparc.ledger in Google Cloud Console — see docs/GOOGLE_CLOUD_SETUP.md.',
    );
  }
  return e instanceof Error ? e : new Error(msg);
}

export const googleAuth: AuthAdapter = {
  isConfigured: () => !!GOOGLE_WEB_CLIENT_ID,
  setupHint: 'This build has no EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID. Rebuild the APK with it set (docs/BUILD_APK.md).',

  preload() {
    try {
      getLib();
    } catch {
      /* shown on sign-in */
    }
  },

  async signIn(): Promise<GoogleIdentity> {
    try {
      const { GoogleSignin, isSuccessResponse } = getLib();
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const res = await GoogleSignin.signIn();
      if (!isSuccessResponse(res)) throw new Error('Sign-in cancelled.');
      const u = res.data.user;
      try {
        assertAllowedDomain(u.email);
      } catch (e) {
        await GoogleSignin.signOut();
        throw e;
      }
      const idToken = res.data.idToken ?? (await GoogleSignin.getTokens()).idToken;
      if (!idToken) throw new Error('Google did not return a sign-in token. Check the Web client ID in this build.');
      return { email: u.email, name: u.name ?? '', picture: u.photo ?? '', proof: { idToken } };
    } catch (e) {
      throw friendly(e);
    }
  },

  async signOut() {
    try {
      await getLib().GoogleSignin.signOut();
    } catch {
      /* ignore */
    }
  },
};
