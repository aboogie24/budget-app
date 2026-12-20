// components/web/useBudgetData.ts
//
// What the web Budgets page and a budget's detail page load, and the changes they make: the
// month's summary and the categories (the same two calls the phone budget screen makes), the
// transaction list for what the summary cannot say, and the calls that set a budget's amount.
import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { v4 as uuidv4 } from 'uuid';
import { fetchUserTransactions } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { inScope, useWebScope } from '@/utils/webScope';
import { monthKey, monthSpending, spentByCategory, type Month, type Tx } from './budgetInsights';
import { budgetRows, type BudgetRow, type Category, type Summary } from './budgetRows';
import { useHousehold } from './household';

export function useBudgetData(month: Month) {
  const scope = useWebScope();
  const household = useHousehold();
  const key = monthKey(month);
  const [categories, setCategories] = useState<Category[]>([]);
  const [summary, setSummary] = useState<{ key: string; data: Summary } | null>(null);
  const [allTxs, setAllTxs] = useState<Tx[] | null>(null);
  // Each answer is kept with the month it is for, so one that arrives late for a month no
  // longer on screen is not shown.
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const { year, month: monthIndex } = month;

  const reload = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const [cats, data] = await Promise.all([
        api.get<Category[]>(`/auth/categories/user/${userId}`),
        api.get<Summary>(`/auth/budgets/user/${userId}/summary`, { month: monthIndex + 1, year }),
      ]);
      setCategories(Array.isArray(cats) ? cats : []);
      setSummary({ key, data: data || {} });
      setFailedFor(null);
    } catch {
      setFailedFor(key);
    }
  }, [key, year, monthIndex]);

  const reloadTransactions = useCallback(async () => {
    try {
      setAllTxs((await fetchUserTransactions()) as Tx[]);
    } catch {
      // The pages still work from the summary; the parts that need the list say so or stay away.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );
  useFocusEffect(
    useCallback(() => {
      reloadTransactions();
    }, [reloadTransactions]),
  );

  // "Just me" only means something when there is someone else in the household.
  const mine = scope === 'me' && household.isCouple;
  const txs = useMemo(() => (allTxs ? inScope(allTxs, mine ? 'me' : 'household', household.userId) : null), [allTxs, mine, household.userId]);

  const current = summary && summary.key === key ? summary.data : null;
  const rows = useMemo<BudgetRow[] | null>(() => {
    if (!current) return null;
    // The summary only has household figures: one person's spending is counted from the list.
    const own = mine && txs ? spentByCategory(monthSpending(txs, month), categories) : undefined;
    return budgetRows(current, categories, own);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, categories, mine, txs, key]);

  /** Set a monthly budget's amount: the call the phone budget screen and Budget settings make. */
  const saveAmount = useCallback(
    async (row: BudgetRow, amount: number) => {
      const userId = await api.getUserId();
      if (row.budgetId) {
        await api.patch(`/auth/budgets/${row.budgetId}/amount`, { user_id: userId, amount });
      } else {
        await api.post('/auth/budgets', {
          id: uuidv4(),
          user_id: userId,
          name: row.name,
          amount,
          type: 'expense',
          category_id: row.categoryId,
          frequency: 'monthly',
        });
      }
      await reload();
    },
    [reload],
  );

  /**
   * Take `amount` off one budget and add it to another. There is no single call for this, so it
   * is two amount changes; if the second fails the first is put back.
   */
  const moveBudget = useCallback(
    async (from: BudgetRow, to: BudgetRow, amount: number) => {
      if (!from.budgetId || !to.budgetId) throw new Error('Not a budget');
      const userId = await api.getUserId();
      await api.patch(`/auth/budgets/${from.budgetId}/amount`, { user_id: userId, amount: from.budgeted - amount });
      try {
        await api.patch(`/auth/budgets/${to.budgetId}/amount`, { user_id: userId, amount: to.budgeted + amount });
      } catch (e) {
        await api.patch(`/auth/budgets/${from.budgetId}/amount`, { user_id: userId, amount: from.budgeted }).catch(() => {});
        await reload();
        throw e;
      }
      await reload();
    },
    [reload],
  );

  return {
    rows,
    categories,
    /** The transactions of the scope; null until the list has loaded (or if it could not). */
    txs,
    failed: failedFor === key,
    reload,
    household,
    /** True when the figures are one person's. */
    mine,
    /** "Just me" is chosen but the list did not load, so the figures are still the household's. */
    scopeMissing: mine && !txs,
    saveAmount,
    moveBudget,
  };
}

export type BudgetData = ReturnType<typeof useBudgetData>;
