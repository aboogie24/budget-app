// components/web/useAccounts.ts
//
// What the web Accounts page and the account page both load: the balances, the state of each
// bank link, and the "Sync now" action. Same requests as the phone screens (app/accounts.tsx,
// app/linked-accounts.tsx).
import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { fetchAccountBalances, getLinkedAccountStatus, syncPlaidBalances } from '@/utils/api';
import type { Account, BankLink } from './accountsModel';

export type AccountsData = {
  /** Null until the first load finishes one way or the other. */
  accounts: Account[] | null;
  links: BankLink[];
  /** The last balances request failed. Whatever loaded before is still in `accounts`. */
  error: boolean;
  /** The last bank link request failed, so broken connections cannot be shown. */
  linksError: boolean;
  syncing: boolean;
  syncError: boolean;
  reload: () => Promise<void>;
  sync: () => Promise<void>;
};

export function useAccounts(): AccountsData {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [links, setLinks] = useState<BankLink[]>([]);
  const [error, setError] = useState(false);
  const [linksError, setLinksError] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const live = useRef(true);

  const reload = useCallback(async () => {
    const [balances, statuses] = await Promise.allSettled([fetchAccountBalances(), getLinkedAccountStatus()]);
    if (!live.current) return;
    if (balances.status === 'fulfilled') {
      setAccounts(Array.isArray(balances.value) ? (balances.value as Account[]) : []);
      setError(false);
    } else {
      // Keep the last good balances on screen; an empty list only when there never were any.
      setAccounts((previous) => previous ?? []);
      setError(true);
    }
    if (statuses.status === 'fulfilled') {
      setLinks(Array.isArray(statuses.value) ? (statuses.value as BankLink[]) : []);
      setLinksError(false);
    } else {
      setLinksError(true);
    }
  }, []);

  // Loaded again each time the page is shown, so an account linked on another page is here on return.
  useFocusEffect(
    useCallback(() => {
      live.current = true;
      reload();
      return () => {
        live.current = false;
      };
    }, [reload]),
  );

  const sync = useCallback(async () => {
    setSyncing(true);
    setSyncError(false);
    try {
      await syncPlaidBalances();
    } catch {
      if (live.current) setSyncError(true);
    }
    await reload();
    if (live.current) setSyncing(false);
  }, [reload]);

  return { accounts, links, error, linksError, syncing, syncError, reload, sync };
}
