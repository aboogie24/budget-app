// utils/webScope.ts
//
// "Whose money": the Household / Just me switch of the web app. It is global: the sidebar sets
// it and every web screen reads it. The choice is remembered for the browser.
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export type WebScope = 'household' | 'me';

const KEY = 'coupleflow_web_scope';
const canStore = Platform.OS === 'web' && typeof window !== 'undefined';

function read(): WebScope {
  if (!canStore) return 'household';
  try {
    return window.localStorage.getItem(KEY) === 'me' ? 'me' : 'household';
  } catch {
    return 'household';
  }
}

let scope: WebScope = read();
const listeners = new Set<() => void>();

export function getWebScope(): WebScope {
  return scope;
}

export function setWebScope(next: WebScope): void {
  if (next === scope) return;
  scope = next;
  if (canStore) {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Not remembered; still applies until the page is closed.
    }
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current scope; re-renders when the switch changes. */
export function useWebScope(): WebScope {
  return useSyncExternalStore(subscribe, getWebScope, getWebScope);
}

/**
 * The rows that belong to the scope: everything for the household, and for "Just me" only the
 * rows this person entered. Rows with no owner recorded stay in both.
 */
export function inScope<T extends { user_id?: string | number | null }>(
  rows: T[],
  current: WebScope,
  userId: string | null | undefined,
): T[] {
  if (current === 'household' || !userId) return rows;
  return rows.filter((r) => r.user_id == null || String(r.user_id) === String(userId));
}
