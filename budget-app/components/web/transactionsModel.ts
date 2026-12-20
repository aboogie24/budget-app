// components/web/transactionsModel.ts
//
// The sums and rules behind the web Transactions, Add transaction and Transaction detail
// screens: how a row reads, the review queue, the CSV export and what a new entry changes.
// Pure functions, so they can be tested without a screen.
import { needsReview } from '@/utils/reviewQueue';
import { localDate } from './format';

export type Tx = {
  id: string;
  user_id?: string | number | null;
  type?: string;
  amount?: number;
  date?: string;
  note?: string;
  category_id?: string | null;
  category_name?: string | null;
  category?: string | null;
  color?: string | null;
  source?: string | null;
  frequency?: string;
  due_day?: number | null;
  match_confidence?: string | null;
  user_verified?: boolean;
};

const IMPORTED_SOURCES: Record<string, string> = {
  bank: 'Bank',
  plaid: 'Bank (Plaid)',
  teller: 'Bank (Teller)',
  simplefin: 'Bank (SimpleFIN)',
  flinks: 'Bank (Flinks)',
};

/** True for a transaction that came in from a linked bank rather than being typed in. */
export function isImported(source: string | null | undefined): boolean {
  return !!source && source.toLowerCase() in IMPORTED_SOURCES;
}

/** Where a transaction came from, in words. */
export function sourceLabel(source: string | null | undefined): string {
  const key = (source || '').toLowerCase();
  if (key in IMPORTED_SOURCES) return IMPORTED_SOURCES[key];
  if (key === 'bill') return 'Bill payment';
  return 'Entered by hand';
}

export function categoryOf(tx: Tx): string {
  return (tx.category_name || tx.category || '').trim();
}

/** What a row is called: its description, else its category, else its type. */
export function txTitle(tx: Tx): string {
  const note = (tx.note || '').trim();
  if (note) return note;
  const category = categoryOf(tx);
  if (category) return category;
  return tx.type === 'income' ? 'Income' : tx.type === 'transfer' ? 'Transfer' : 'Expense';
}

/** The amount with its direction: income positive, spending negative, a transfer neither. */
export function signedAmount(tx: Tx): number {
  const amount = Math.abs(tx.amount || 0);
  if (tx.type === 'income') return amount;
  if (tx.type === 'transfer') return 0;
  return -amount;
}

/** Spending and income need a category; a transfer does not. */
export function lacksCategory(tx: Tx): boolean {
  return tx.type !== 'transfer' && !tx.category_id && !categoryOf(tx);
}

export type DayGroup<T extends Tx> = { key: string; date: Date | null; net: number; rows: T[] };

/** Rows in the order given, split where the day changes. A day's total leaves transfers out. */
export function groupByDay<T extends Tx>(rows: T[]): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const tx of rows) {
    const d = localDate(tx.date);
    const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : 'undated';
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, date: d, net: 0, rows: [] };
      groups.push(group);
    }
    group.net += signedAmount(tx);
    group.rows.push(tx);
  }
  return groups;
}

/** "Today, Dec 20", "Yesterday, Dec 19", then "Thursday, Dec 17" (with the year when it is not this one). */
export function dayHeading(date: Date | null, now: Date = new Date()): string {
  if (!date) return 'No date';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(date)) / 86400000);
  const short = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  if (days === 0) return `Today, ${short}`;
  if (days === 1) return `Yesterday, ${short}`;
  return `${date.toLocaleDateString('en-US', { weekday: 'long' })}, ${short}`;
}

/** Money in, money out and the difference for a set of rows. Transfers count for neither. */
export function listTotals(rows: Tx[]): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const tx of rows) {
    const amount = Math.abs(tx.amount || 0);
    if (tx.type === 'income') income += amount;
    else if (tx.type !== 'transfer') expense += amount;
  }
  return { income, expense };
}

/** The transactions whose category the app guessed and nobody has confirmed, newest first. */
export function reviewQueue<T extends Tx>(rows: T[]): T[] {
  return rows.filter(needsReview).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

// ─── CSV ────────────────────────────────────────────────────────

function csvCell(value: string): string {
  // A leading =, +, - or @ would be read as a formula by a spreadsheet: a quote makes it text.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function isoDay(iso: string | undefined): string {
  const d = localDate(iso);
  if (!d) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * The rows as CSV text. Amounts are plain signed numbers (spending negative) so a spreadsheet
 * can add them up. `who` gives the person's name for a row, or nothing for a solo account.
 */
export function toCsv(rows: Tx[], who?: (tx: Tx) => string | null): string {
  const header = ['Date', 'Description', 'Category', 'Type', 'Amount', 'Source', ...(who ? ['Who'] : [])];
  const lines = rows.map((tx) => {
    const amount = Math.abs(tx.amount || 0);
    const signed = tx.type === 'income' || tx.type === 'transfer' ? amount : -amount;
    const cells = [
      isoDay(tx.date),
      csvCell((tx.note || '').trim()),
      csvCell(categoryOf(tx)),
      tx.type || 'expense',
      signed.toFixed(2),
      csvCell(sourceLabel(tx.source)),
    ];
    if (who) cells.push(csvCell(who(tx) || ''));
    return cells.join(',');
  });
  return [header.join(','), ...lines].join('\r\n') + '\r\n';
}

// ─── What a new transaction changes ─────────────────────────────

export type SummaryBudget = {
  id: string;
  name: string;
  type?: string;
  budgeted: number;
  spent: number;
  category_id?: string | null;
  /** The categories the budget covers; a subcategory's spending counts against its parent's budget. */
  categories?: SummaryCategory[] | SummaryCategory | null;
};

type SummaryCategory = { id: string; name: string; subcategories?: { id: string; name: string }[] | null };

/** The expense budget that a category's spending counts against, if there is one. */
export function budgetForCategory(
  budgets: SummaryBudget[] | null | undefined,
  categoryId: string | null | undefined,
  /** The category's own name. A starter budget has no category, so it is matched by name, as on Budgets. */
  categoryName?: string | null,
  /** The month summary's spending per category: a budget matched by name takes its spent figure from here. */
  spentByCategory?: Record<string, number> | null,
): SummaryBudget | null {
  if (!categoryId) return null;
  for (const b of budgets || []) {
    if (b.type && b.type !== 'expense') continue;
    if (b.category_id === categoryId) return b;
    const linked = Array.isArray(b.categories) ? b.categories : b.categories ? [b.categories] : [];
    if (linked.some((c) => c.id === categoryId || (c.subcategories || []).some((sub) => sub.id === categoryId))) return b;
  }
  const name = (categoryName || '').trim().toLowerCase();
  if (!name) return null;
  const named = (budgets || []).find((b) => (!b.type || b.type === 'expense') && !b.category_id && (b.name || '').trim().toLowerCase() === name);
  if (!named) return null;
  const spent = spentByCategory?.[categoryId];
  return typeof spent === 'number' ? { ...named, spent } : named;
}

export type BudgetEffect = {
  name: string;
  budgeted: number;
  before: number;
  after: number;
  /** What is left after the entry; negative when it goes over. */
  left: number;
  state: 'ok' | 'close' | 'over';
  /** Share of the budget used before and after, 0 to 100, for the bar. */
  beforePct: number;
  afterPct: number;
};

/** What adding `amount` of spending does to a budget. Close means 90% or more used. */
export function budgetEffect(budget: SummaryBudget, amount: number): BudgetEffect {
  const budgeted = Math.max(0, budget.budgeted || 0);
  const before = Math.max(0, budget.spent || 0);
  const after = before + Math.max(0, amount || 0);
  const pct = (v: number) => (budgeted > 0 ? Math.min(100, (v / budgeted) * 100) : v > 0 ? 100 : 0);
  const left = budgeted - after;
  return {
    name: budget.name,
    budgeted,
    before,
    after,
    left,
    state: left < 0 ? 'over' : budgeted > 0 && after / budgeted >= 0.9 ? 'close' : 'ok',
    beforePct: pct(before),
    afterPct: pct(after),
  };
}

/** Income and spending dated in the month of `now`. Transfers count for neither. */
export function monthTotals(rows: Tx[], now: Date): { income: number; spent: number } {
  const inMonth = rows.filter((tx) => {
    const d = localDate(tx.date);
    return !!d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  });
  const totals = listTotals(inMonth);
  return { income: totals.income, spent: totals.expense };
}

/**
 * An imported transaction of the same type and amount within three days of `date`: adding the
 * entry by hand would probably count it twice. The closest in time wins.
 */
export function findLikelyDuplicate<T extends Tx>(rows: T[], entry: { type: string; amount: number; date: Date }): T | null {
  if (!(entry.amount > 0)) return null;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  let best: T | null = null;
  let bestGap = Infinity;
  for (const tx of rows) {
    if (!isImported(tx.source) || tx.type !== entry.type) continue;
    if (Math.abs(Math.abs(tx.amount || 0) - entry.amount) > 0.005) continue;
    const d = localDate(tx.date);
    if (!d) continue;
    const gap = Math.abs(day(d) - day(entry.date)) / 86400000;
    if (gap <= 3 && gap < bestGap) {
      best = tx;
      bestGap = gap;
    }
  }
  return best;
}

/** An amount typed by the user, or null if it is not a usable amount (digits, up to two decimals, above zero). */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === '' || cleaned === '.') return null;
  const n = Number(cleaned);
  return n > 0 && isFinite(n) ? n : null;
}
