// utils/session.ts
//
// What the app keeps on the device about the signed-in user, and how it signs out.
//
// On a phone the sign-in token is stored with the user and sent as a Bearer header. In a browser
// anything in storage can be read by any script on the page, so the token is not kept there:
// the API's HTTP-only session cookie is the sign-in, and the browser sends it by itself.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export const SESSION_KEY = 'budgetAppSession';

/** True where the sign-in is the API's cookie and no token is stored. */
export const usesCookieSession = Platform.OS === 'web';

/** The record to store after signing in: the user, with the token only where it is needed. */
export function sessionToStore<T extends object>(user: T, token?: string | null): T & { token?: string } {
  const { token: _dropped, ...rest } = user as T & { token?: string };
  if (usesCookieSession || !token) {
    return rest as T & { token?: string };
  }
  return { ...(rest as T), token };
}

/**
 * Sign out: forget the user on this device and, in a browser, have the API drop its cookie.
 * The local record is removed even if the API cannot be reached.
 */
export async function signOut(apiUrl: string): Promise<void> {
  try {
    if (usesCookieSession) {
      await fetch(`${apiUrl}/user/logout`, { method: 'POST', credentials: 'include' });
    }
  } catch {
    // Offline: the local sign-out below still happens.
  } finally {
    await AsyncStorage.removeItem(SESSION_KEY);
  }
}
