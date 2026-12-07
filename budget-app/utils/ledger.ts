// utils/ledger.ts
//
// The sums behind the web overview. Pure functions, so they can be tested without the app.

export type LedgerTransaction = {
  type?: string;
  amount?: number | string | null;
  date?: string | null;
};

export type LedgerAccount = {
  type?: string;
  current_balance?: number | null;
};

export type MonthTotals = { income: number; spent: number; saved: number };

export type MonthFlow = MonthTotals & {
  /** First day of the month, local time. */
  month: Date;
  label: string;
};

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function amountOf(t: LedgerTransaction): number {
  const n = typeof t.amount === 'string' ? parseFloat(t.amount) : t.amount;
  return typeof n === 'number' && isFinite(n) ? Math.abs(n) : 0;
}

function sameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** Income, spending and the difference for the month `now` falls in. Transfers count as neither. */
export function monthTotals(transactions: LedgerTransaction[], now: Date): MonthTotals {
  let income = 0;
  let spent = 0;
  for (const t of transactions) {
    if (!t.date) continue;
    const d = new Date(t.date);
    if (isNaN(d.getTime()) || !sameMonth(d, now)) continue;
    if (t.type === 'income') income += amountOf(t);
    else if (t.type === 'expense') spent += amountOf(t);
  }
  return { income, spent, saved: income - spent };
}

/** The last `months` months, oldest first, ending with the month `now` falls in. */
export function cashFlowByMonth(transactions: LedgerTransaction[], months: number, now: Date): MonthFlow[] {
  const out: MonthFlow[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const month = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ month, label: MONTH_LABELS[month.getMonth()], ...monthTotals(transactions, month) });
  }
  return out;
}

export function isDebtAccount(a: LedgerAccount): boolean {
  return a.type === 'credit' || a.type === 'loan';
}

/** What is owned minus what is owed. A card or loan balance counts against the total. */
export function netWorth(accounts: LedgerAccount[]): number {
  return accounts.reduce((sum, a) => {
    const balance = a.current_balance || 0;
    return isDebtAccount(a) ? sum - balance : sum + balance;
  }, 0);
}

/** What is owned and what is owed, each as a positive number. */
export function assetsAndDebts(accounts: LedgerAccount[]): { assets: number; debts: number } {
  let assets = 0;
  let debts = 0;
  for (const a of accounts) {
    const balance = a.current_balance || 0;
    if (isDebtAccount(a)) debts += balance;
    else assets += balance;
  }
  return { assets, debts };
}

export type CategorySpend = { name: string; spent: number };

/**
 * This month's spending by category, largest first. At most `top` categories are named;
 * the rest are added together as "Everything else".
 */
export function spendingByCategory(
  transactions: (LedgerTransaction & { category_name?: string | null })[],
  now: Date,
  top = 4,
): CategorySpend[] {
  const sums = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== 'expense' || !t.date) continue;
    const d = new Date(t.date);
    if (isNaN(d.getTime()) || !sameMonth(d, now)) continue;
    const name = t.category_name || 'Uncategorized';
    sums.set(name, (sums.get(name) || 0) + amountOf(t));
  }
  const sorted = [...sums.entries()].map(([name, spent]) => ({ name, spent })).sort((a, b) => b.spent - a.spent);
  if (sorted.length <= top + 1) return sorted;
  const rest = sorted.slice(top).reduce((sum, c) => sum + c.spent, 0);
  return [...sorted.slice(0, top), { name: 'Everything else', spent: rest }];
}
