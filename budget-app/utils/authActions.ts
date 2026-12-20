// utils/authActions.ts
//
// What signing in, creating an account and resetting a password do, in one place: the request,
// saving the session, and which page comes next. The iPhone / Android screens and the web forms
// both call these, so the two cannot drift apart. Each screen keeps its own messages and layout.
import 'react-native-get-random-values';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { v4 as uuidv4 } from 'uuid';
import { api } from './apiClient';
import type { AppleCredential } from './appleSignIn';
import { sessionToStore } from './session';

export const GOOGLE_CLIENT_IDS = {
  iosClientId: Constants.expoConfig?.extra?.GOOGLE_IOS_CLIENT_ID ?? '',
  androidClientId: Constants.expoConfig?.extra?.GOOGLE_ANDROID_CLIENT_ID ?? '',
  webClientId: Constants.expoConfig?.extra?.GOOGLE_WEB_CLIENT_ID ?? '',
};

export const MIN_PASSWORD = 8;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** How long a password reset code works. The API sets it (resetCodeTTL in password_reset.go). */
export const RESET_CODE_MINUTES = 15;

export type NextRoute = '/(tabs)/dashboard' | '/onboarding';

/** Signed in: `next` is the page to open. Refused: `errorText` is what the API answered, if anything. */
export type AuthOutcome = { ok: true; next: NextRoute } | { ok: false; errorText: string };

/** Where a signed-in person goes: the app if they finished setup, setup if not. */
export function nextRouteFor(user: { onboarding_complete?: boolean } | null | undefined): NextRoute {
  return user?.onboarding_complete ? '/(tabs)/dashboard' : '/onboarding';
}

async function saveSession(user: object, token?: string | null): Promise<void> {
  await AsyncStorage.setItem('budgetAppSession', JSON.stringify(sessionToStore(user, token)));
}

/** Posts to a sign-in endpoint and, when it accepts, saves the session. Throws if the API cannot be reached. */
async function signInAt(path: string, body: Record<string, unknown>): Promise<AuthOutcome> {
  const response = await fetch(`${api.getBaseUrl()}${path}`, {
    credentials: 'include',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    return { ok: false, errorText: await response.text().catch(() => '') };
  }
  const data = await response.json();
  await saveSession(data.user, data.token);
  return { ok: true, next: nextRouteFor(data.user) };
}

export function signInWithPassword(email: string, password: string): Promise<AuthOutcome> {
  return signInAt('/users/login', { email: email.trim(), password });
}

export function signInWithGoogleToken(idToken: string): Promise<AuthOutcome> {
  return signInAt('/users/oauth/google', { id_token: idToken });
}

/** Trades the credential from `signInWithApple()` for a session. */
export function signInWithAppleCredential(credential: AppleCredential): Promise<AuthOutcome> {
  return signInAt('/users/oauth/apple', {
    identity_token: credential.identityToken,
    email: credential.email,
    full_name: credential.fullName,
  });
}

export type RegisterOutcome =
  /** The account exists and its session is saved: go to /onboarding. */
  | { status: 'signed-in' }
  /** The API refused (for example the email is taken). */
  | { status: 'rejected'; message: string }
  /** The account was created but the sign-in after it failed: send them to /login. */
  | { status: 'login-needed' };

/** Creates the account, then signs in with the same email and password. Throws if the API cannot be reached. */
export async function registerAndSignIn(input: { fullName: string; email: string; password: string }): Promise<RegisterOutcome> {
  const { fullName, email, password } = input;
  const API_URL = api.getBaseUrl();
  const id = uuidv4();

  const response = await fetch(`${API_URL}/users/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, full_name: fullName, email, password }),
  });

  if (!response.ok) {
    let errorText: string | null = await response.text();
    // A web page as the answer means the request never reached the API (the app
    // is pointed at the wrong address); show that instead of the page's source.
    if (errorText && /^\s*<(!doctype|html)/i.test(errorText)) {
      errorText = "Can't reach the CoupleFlow server. Please try again later.";
    }
    return { status: 'rejected', message: errorText || 'Please try again.' };
  }

  const data = await response.json();
  const user = data?.user ?? { email, id, isFirstLogin: true };

  const loginRes = await fetch(`${API_URL}/users/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ email, password }),
  });
  if (!loginRes.ok) return { status: 'login-needed' };

  const loginData = await loginRes.json();
  await saveSession(loginData.user || user, loginData.token);
  return { status: 'signed-in' };
}

/**
 * Asks for a reset code by email. The API answers the same whether or not the address has an
 * account, so a caller can never tell (or say) which it was. Throws ApiError on failure.
 */
export async function requestPasswordResetCode(email: string): Promise<void> {
  await api.post('/users/password/forgot', { email: email.trim() });
}

/** Sets a new password with the emailed code. Throws ApiError when the code is wrong or expired. */
export async function resetPasswordWithCode(email: string, code: string, newPassword: string): Promise<void> {
  await api.post('/users/password/reset', {
    email: email.trim(),
    code: code.trim(),
    new_password: newPassword,
  });
}
