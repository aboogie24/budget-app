import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usesCookieSession } from './session';

/**
 * Resolve the backend base URL, in priority order:
 *
 * 1. An explicitly configured API_URL (EXPO_PUBLIC_API_URL via
 *    app.config.ts). Set it to point the app at a remote backend
 *    (homelab/cluster/production); restart Metro after changing it.
 * 2. In development with no explicit URL, the host is derived from Metro's
 *    `hostUri` — the dev machine's LAN IP — assuming the backend runs next
 *    to the bundler (`make dev`). Follows network/DHCP changes on its own.
 * 3. localhost, as a last resort.
 */
function resolveApiUrl(): string {
  const BACKEND_PORT = 8080;

  const explicit =
    Constants.expoConfig?.extra?.API_URL ??
    (Constants as any).manifest?.extra?.API_URL;
  if (explicit) {
    return explicit;
  }

  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as any).manifest?.hostUri ??
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ??
    '';
  const metroHost = String(hostUri).split(':')[0];
  if (metroHost && metroHost !== 'localhost' && metroHost !== '127.0.0.1') {
    return `http://${metroHost}:${BACKEND_PORT}`;
  }

  return `http://localhost:${BACKEND_PORT}`;
}

const API_URL = resolveApiUrl();

async function getAuthHeaders(): Promise<Record<string, string>> {
  // In a browser the sign-in is the API's HTTP-only cookie (sent by `credentials: 'include'`);
  // no token is stored, and one left over from an older build is never sent.
  if (usesCookieSession) return {};
  try {
    const json = await AsyncStorage.getItem('budgetAppSession');
    if (json) {
      const session = JSON.parse(json);
      if (session?.token) {
        return { Authorization: `Bearer ${session.token}` };
      }
    }
  } catch {
    // no-op
  }
  return {};
}

async function getCurrentUserId(): Promise<string | null> {
  try {
    const json = await AsyncStorage.getItem('budgetAppSession');
    if (json) {
      const session = JSON.parse(json);
      return session?.id ?? null;
    }
  } catch {
    // no-op
  }
  return null;
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  params?: Record<string, string | number>;
};

// Attempt to refresh the JWT token by calling the backend refresh endpoint.
// Returns the new token on success, or null if refresh fails.
async function tryRefreshToken(): Promise<string | null> {
  try {
    const authHeaders = await getAuthHeaders();
    if (!authHeaders.Authorization) return null;

    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: authHeaders,
      credentials: 'include',
    });
    if (!res.ok) return null;

    const data = await res.json();
    if (data?.token) {
      // Persist the new token in AsyncStorage.
      const raw = await AsyncStorage.getItem('budgetAppSession');
      if (raw) {
        const session = JSON.parse(raw);
        session.token = data.token;
        await AsyncStorage.setItem('budgetAppSession', JSON.stringify(session));
      }
      return data.token as string;
    }
  } catch {
    // refresh failed — caller should treat as auth failure
  }
  return null;
}

// Queue system: when a 401 triggers a refresh, other concurrent requests wait
// for the same refresh to finish instead of each firing their own.
let refreshPromise: Promise<string | null> | null = null;

// Listeners that get called when the user's session is fully expired and
// they need to be sent back to the login screen.
const authFailureListeners: Array<() => void> = [];

export function onAuthFailure(listener: () => void): () => void {
  authFailureListeners.push(listener);
  return () => {
    const idx = authFailureListeners.indexOf(listener);
    if (idx !== -1) authFailureListeners.splice(idx, 1);
  };
}

function notifyAuthFailure() {
  for (const listener of authFailureListeners) {
    try { listener(); } catch { /* swallow */ }
  }
}

async function request<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, params } = options;
  const authHeaders = await getAuthHeaders();

  let url = `${API_URL}${path}`;
  if (params) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      qs.set(k, String(v));
    }
    url += `?${qs.toString()}`;
  }

  const headers: Record<string, string> = { ...authHeaders };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    method,
    headers,
    credentials: 'include',
    body: body ? JSON.stringify(body) : undefined,
  });

  // On 401 (Unauthorized), attempt a single token refresh and retry.
  // All concurrent 401s share the same refresh promise so only one
  // network call is made.
  if (res.status === 401 && path !== '/auth/refresh') {
    if (!refreshPromise) {
      refreshPromise = tryRefreshToken().finally(() => { refreshPromise = null; });
    }
    const newToken = await refreshPromise;

    if (newToken) {
      headers.Authorization = `Bearer ${newToken}`;
      const retryRes = await fetch(url, {
        method,
        headers,
        credentials: 'include',
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!retryRes.ok) {
        const text = await retryRes.text().catch(() => '');
        throw new ApiError(retryRes.status, text || `Request failed: ${retryRes.status}`);
      }
      if (retryRes.status === 204) return undefined as T;
      return retryRes.json();
    }

    // Refresh failed — token is truly expired. Notify listeners so the
    // app can redirect to login.
    notifyAuthFailure();
    throw new ApiError(401, 'Session expired');
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(res.status, text || `Request failed: ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

// Proactive refresh: call this on app startup or resume to silently
// refresh a token that's still valid but will expire soon.
export async function ensureFreshToken(): Promise<void> {
  try {
    const json = await AsyncStorage.getItem('budgetAppSession');
    if (!json) return;
    const session = JSON.parse(json);
    if (!session?.token) return;

    // Decode the JWT payload (base64) to check expiry without a library.
    const parts = session.token.split('.');
    if (parts.length !== 3) return;
    const payload = JSON.parse(atob(parts[1]));
    const exp = payload.exp as number;
    if (!exp) return;

    // If the token expires within the next 2 hours, refresh it now.
    const twoHours = 2 * 60 * 60;
    if (exp - Date.now() / 1000 < twoHours) {
      await tryRefreshToken();
    }
  } catch {
    // Not critical — the 401 retry will catch it later.
  }
}

export class ApiError extends Error {
  status: number;
  /** Parsed JSON body when the server returned JSON; otherwise undefined. */
  body?: any;
  /** Server `code` or `error` field when present (e.g. banks_limit_conflict). */
  code?: string;
  constructor(status: number, message: string) {
    let body: any;
    let display = message;
    let code: string | undefined;
    const trimmed = (message || '').trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        body = JSON.parse(trimmed);
        if (body && typeof body === 'object') {
          display = String(body.message || body.error || message);
          code = body.code || body.error;
        }
      } catch {
        // keep raw message
      }
    }
    super(display);
    this.status = status;
    this.body = body;
    this.code = typeof code === 'string' ? code : undefined;
    this.name = 'ApiError';
  }
}

// ─── Convenience methods ────────────────────────────────────────

export const api = {
  get: <T = unknown>(path: string, params?: Record<string, string | number>) =>
    request<T>(path, { params }),

  post: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body }),

  put: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body }),

  patch: <T = unknown>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body }),

  delete: <T = unknown>(path: string, params?: Record<string, string | number>) =>
    request<T>(path, { method: 'DELETE', params }),

  getBaseUrl: () => API_URL,
  getUserId: getCurrentUserId,
};
