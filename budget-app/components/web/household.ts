// components/web/household.ts
//
// Who is signed in and who they share the household with. The sidebar and every web screen
// that shows "whose money" read the same copy, fetched once and refreshed on request.
import { useEffect, useSyncExternalStore } from 'react';
import { api } from '@/utils/apiClient';
import { getCurrentUser } from '@/utils/storage';

export type HouseholdMember = { user_id: string; full_name: string; role?: string };

export type HouseholdInfo = {
  loaded: boolean;
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  householdId: string | null;
  householdName: string | null;
  members: HouseholdMember[];
};

const EMPTY: HouseholdInfo = { loaded: false, userId: null, userName: null, userEmail: null, householdId: null, householdName: null, members: [] };

let info: HouseholdInfo = EMPTY;
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: HouseholdInfo): void {
  info = next;
  listeners.forEach((l) => l());
}

/** Read the signed-in user and their household again. Safe to call often: calls in flight are shared. */
export function refreshHousehold(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const user = (await getCurrentUser()) as { id?: string; full_name?: string; email?: string } | null;
      if (!user?.id) {
        set({ ...EMPTY, loaded: true });
        return;
      }
      const base: HouseholdInfo = {
        loaded: true,
        userId: String(user.id),
        userName: user.full_name || user.email || null,
        userEmail: user.email || null,
        householdId: null,
        householdName: null,
        members: [],
      };
      try {
        const data = await api.get<any>('/auth/households/me', { user_id: user.id });
        let members = data?.members;
        if (typeof members === 'string') {
          try {
            members = JSON.parse(members);
          } catch {
            members = [];
          }
        }
        set({
          ...base,
          householdId: data?.household_id ? String(data.household_id) : null,
          householdName: data?.household_name || data?.name || null,
          members: Array.isArray(members) ? members : [],
        });
      } catch {
        // No household yet, or the request failed: the person is shown on their own.
        set(base);
      }
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Forget the cached household, for sign-out. */
export function clearHousehold(): void {
  set(EMPTY);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const get = () => info;

/** The household, loading it the first time it is asked for. */
export function useHousehold(): HouseholdInfo & { isCouple: boolean } {
  const current = useSyncExternalStore(subscribe, get, get);
  useEffect(() => {
    if (!current.loaded) refreshHousehold();
  }, [current.loaded]);
  return { ...current, isCouple: current.members.length >= 2 };
}

/** First name of a member, "You" for the signed-in person when `you` is set; null if unknown. */
export function memberFirstName(h: HouseholdInfo, userId: string | number | null | undefined): string | null {
  if (userId == null) return null;
  const member = h.members.find((m) => String(m.user_id) === String(userId));
  const name = member?.full_name || (String(userId) === h.userId ? h.userName : null);
  return name ? name.trim().split(/\s+/)[0] : null;
}

/** "Sam and Riley" for a couple, the person's own name otherwise. */
export function householdTitle(h: HouseholdInfo): string {
  const names = h.members.map((m) => (m.full_name || '').trim().split(/\s+/)[0]).filter(Boolean);
  if (names.length >= 2) return `${names[0]} and ${names[1]}`;
  return (h.userName || '').trim() || 'Your account';
}
