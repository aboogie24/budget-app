// utils/appleSignIn.ts
//
// One way to "Sign in with Apple" for both the iPhone app and the browser.
//
// - iOS: the native sheet (expo-apple-authentication).
// - Web: Apple's "Sign in with Apple JS" popup. It only works once an Apple
//   Services ID exists, so it stays off until EXPO_PUBLIC_APPLE_WEB_CLIENT_ID
//   is set. The page's address must be registered with that Services ID as a
//   domain and return URL (https only, so not localhost).
// - Android: not offered.
//
// The backend must list the Services ID in APPLE_BUNDLE_ID (comma-separated,
// next to the app's bundle ID) or it rejects the web token's audience.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as AppleAuthentication from 'expo-apple-authentication';

export type AppleCredential = {
  identityToken: string;
  /** Only sent by Apple the first time someone signs in; '' afterwards. */
  email: string;
  /** Only sent by Apple the first time someone signs in; '' afterwards. */
  fullName: string;
};

/** Same code the native module uses, so callers handle one cancel signal. */
export const APPLE_CANCELED = 'ERR_REQUEST_CANCELED';

const APPLE_JS_URL =
  'https://appleid.cdn.apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';

/** Errors Apple's popup reports when the person backs out. */
const WEB_CANCEL_ERRORS = ['popup_closed_by_user', 'user_cancelled_authorize'];

export function appleWebClientId(): string {
  return String(Constants.expoConfig?.extra?.APPLE_WEB_CLIENT_ID ?? '').trim();
}

/** Whether to show an Apple button at all on this platform (no async check). */
export function appleSignInSupported(): boolean {
  if (Platform.OS === 'ios') return true;
  if (Platform.OS === 'web') return appleWebClientId() !== '';
  return false;
}

export async function isAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS === 'ios') return AppleAuthentication.isAvailableAsync();
  return appleSignInSupported();
}

function canceled(): Error {
  return Object.assign(new Error('Apple sign-in was canceled'), { code: APPLE_CANCELED });
}

export function joinName(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

let appleScript: Promise<void> | null = null;

function loadAppleScript(): Promise<void> {
  if ((globalThis as any).AppleID?.auth) return Promise.resolve();
  if (!appleScript) {
    appleScript = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = APPLE_JS_URL;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        appleScript = null; // let a later click try again
        reject(new Error('Could not load Apple sign-in'));
      };
      document.head.appendChild(el);
    });
  }
  return appleScript;
}

async function signInOnWeb(): Promise<AppleCredential> {
  const clientId = appleWebClientId();
  if (!clientId) throw new Error('Apple sign-in is not set up for the web app');
  await loadAppleScript();
  const auth = (globalThis as any).AppleID?.auth;
  if (!auth) throw new Error('Could not load Apple sign-in');

  auth.init({
    clientId,
    scope: 'name email',
    // With a popup nothing is sent here, but Apple still requires a
    // registered return URL on this page's own origin.
    redirectURI: window.location.origin,
    usePopup: true,
  });

  let result: any;
  try {
    result = await auth.signIn();
  } catch (err: any) {
    if (WEB_CANCEL_ERRORS.includes(err?.error)) throw canceled();
    throw new Error(`Apple sign-in failed: ${String(err?.error ?? 'unknown error')}`);
  }

  const identityToken = result?.authorization?.id_token;
  if (!identityToken) throw new Error('Apple sign-in returned no identity token');
  return {
    identityToken,
    email: result?.user?.email ?? '',
    fullName: joinName(result?.user?.name?.firstName, result?.user?.name?.lastName),
  };
}

/**
 * Runs the Apple sign-in flow and returns what the backend needs.
 * Throws an error with `code === APPLE_CANCELED` when the person backs out.
 */
export async function signInWithApple(): Promise<AppleCredential> {
  if (Platform.OS === 'web') return signInOnWeb();

  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });
  if (!credential.identityToken) throw new Error('Apple sign-in returned no identity token');
  return {
    identityToken: credential.identityToken,
    email: credential.email ?? '',
    fullName: joinName(credential.fullName?.givenName, credential.fullName?.familyName),
  };
}
