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
