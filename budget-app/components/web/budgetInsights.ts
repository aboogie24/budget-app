// components/web/budgetInsights.ts
//
// The sums behind the web Budgets page and a budget's detail page that the month summary does
// not give: pace against the calendar, which budget could cover an overspend, one person's
// share, and a category's last six months. Pure functions over the transaction list.
import { flattenCategories, type BudgetRow, type Category } from './budgetRows';
import { formatRound } from './format';

export type Tx = {
  id: string;
  user_id?: string | number | null;
  category_id?: string | null;
  category_name?: string | null;
  type?: string | null;
  amount: number;
  note?: string | null;
  /** From the API: the calendar day at UTC midnight, "2026-12-17T00:00:00Z". */
  date: string;
  source?: string | null;
  /** True when the transaction is recorded as a bill's payment. */
  paid_bill?: boolean;
};

/** A calendar month; `month` counts from 0 like Date. */
export type Month = { year: number; month: number };

export const monthOf = (d: Date): Month => ({ year: d.getFullYear(), month: d.getMonth() });
export const monthKey = (m: Month): string => `${m.year}-${String(m.month + 1).padStart(2, '0')}`;
export const daysIn = (m: Month): number => new Date(m.year, m.month + 1, 0).getDate();

export function shiftMonth(m: Month, by: number): Month {
  return monthOf(new Date(m.year, m.month + by, 1));
}

/** "2026-12" from a route parameter, or null when it is not a month. */
export function parseMonth(text: string | null | undefined): Month | null {
  const match = /^(\d{4})-(\d{2})$/.exec(text || '');
  if (!match) return null;
  const month = Number(match[2]) - 1;
  return month >= 0 && month <= 11 ? { year: Number(match[1]), month } : null;
}

export function monthName(m: Month, form: 'long' | 'short' | 'full' = 'long'): string {
  const d = new Date(m.year, m.month, 1);
  if (form === 'full') return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  return d.toLocaleDateString('en-US', { month: form });
}

/** How far through the month today is, 0 to 100; null when the month is not the current one. */
export function todayPctFor(m: Month, now: Date): number | null {
  if (m.year !== now.getFullYear() || m.month !== now.getMonth()) return null;
  return Math.round((now.getDate() / daysIn(m)) * 100);
}

/**
 * The month's spending as the budgets count it: expenses, without the transactions a bill
 * made or the bank payments matched to a bill, which count under the bill. `throughDay` stops at a day of the month, to compare two months over the same span.
 */
export function monthSpending(txs: Tx[], m: Month, throughDay?: number): Tx[] {
  const key = monthKey(m);
  return txs.filter(
    (tx) =>
      tx.type === 'expense' &&
      tx.source !== 'bill' &&
      !tx.paid_bill &&
      typeof tx.date === 'string' &&
      tx.date.slice(0, 7) === key &&
      (throughDay == null || Number(tx.date.slice(8, 10)) <= throughDay),
  );
}

/** Spending per category, a subcategory's also counted on its parent (as the summary does). */
export function spentByCategory(txs: Tx[], categories: Category[]): Record<string, number> {
  const parentOf = new Map(flattenCategories(categories).map((c) => [c.id, c.parent_id || undefined]));
  const out: Record<string, number> = {};
  for (const tx of txs) {
    if (!tx.category_id) continue;
    const id = String(tx.category_id);
    out[id] = (out[id] || 0) + tx.amount;
    const parent = parentOf.get(id);
    if (parent) out[parent] = (out[parent] || 0) + tx.amount;
  }
  return out;
}

/** The categories a row counts: its own and their subcategories. */
export function rowCategories(row: BudgetRow, categories: Category[]): Set<string> {
  const ids = new Set(row.categoryIds);
  for (const c of flattenCategories(categories)) {
    if (c.parent_id && ids.has(c.parent_id)) ids.add(c.id);
  }
  return ids;
}

const inCategories = (txs: Tx[], ids: Set<string>) => txs.filter((tx) => tx.category_id && ids.has(String(tx.category_id)));
const total = (txs: Tx[]) => txs.reduce((sum, tx) => sum + tx.amount, 0);

// ─── The month as a whole ───────────────────────────────────────

export type Pace = {
  budgeted: number;
  spent: number;
  /** Negative when the budgets together are overspent. */
  left: number;
  /** Spending in categories that have no budget. */
  outside: number;
  usedPct: number;
  /** The same without bills, which are paid in one go; null when there are no bills. */
  usedPctWithoutBills: number | null;
  state: 'none' | 'over' | 'ahead' | 'on';
};

/** More than this many points ahead of the calendar reads as spending fast. */
const AHEAD_BY = 10;

export function monthPace(rows: BudgetRow[], todayPct: number | null): Pace {
  const planned = rows.filter((r) => r.budgetId);
  const sum = (list: BudgetRow[], pick: (r: BudgetRow) => number) => list.reduce((s, r) => s + pick(r), 0);
  const budgeted = sum(planned, (r) => r.budgeted);
  const spent = sum(planned, (r) => r.spent);
  const own = planned.filter((r) => !r.isBill);
  const ownBudgeted = sum(own, (r) => r.budgeted);
  const ownPct = ownBudgeted > 0 ? Math.round((sum(own, (r) => r.spent) / ownBudgeted) * 100) : 0;
  const hasBills = own.length < planned.length;
  const left = budgeted - spent;
  return {
    budgeted,
    spent,
    left,
    outside: sum(rows.filter((r) => !r.budgetId), (r) => r.spent),
    usedPct: budgeted > 0 ? Math.round((spent / budgeted) * 100) : 0,
    usedPctWithoutBills: hasBills && ownBudgeted > 0 ? ownPct : null,
    state: budgeted <= 0 ? 'none' : left < 0 ? 'over' : todayPct != null && ownPct > todayPct + AHEAD_BY ? 'ahead' : 'on',
  };
}

/** The pace in words, with its numbers (it is also the bar's text alternative). */
export function paceSentence(pace: Pace, m: Month, todayPct: number | null): string {
  if (pace.state === 'none') return '';
  const name = monthName(m);
  const first =
    todayPct != null
      ? `You are ${todayPct}% through ${name} and have used ${pace.usedPct}% of your budgets.`
      : `You used ${pace.usedPct}% of your budgets in ${name}.`;
  const bills = pace.usedPctWithoutBills != null ? ` Leaving out bills, which are paid in one go, it is ${pace.usedPctWithoutBills}%.` : '';
  return first + bills;
}

export type Cover = {
  over: BudgetRow;
  /** Whole dollars that bring the budget back to zero left. */
  amount: number;
  /** Budgets that can give that much, the one furthest under pace first. */
  sources: BudgetRow[];
};

/** A budget whose amount this page can change with one call. */
const adjustable = (r: BudgetRow) => !!r.budgetId && !r.isBill && r.monthly;

/** Which budgets could cover `over`, the one furthest under pace first. */
export function coverSources(rows: BudgetRow[], over: BudgetRow, todayPct: number | null): Cover | null {
  if (!adjustable(over) || !(over.remaining < 0)) return null;
  const amount = Math.ceil(-over.remaining - 0.004);
  if (amount < 1) return null;
  const share = (todayPct ?? 100) / 100;
  const underPace = (r: BudgetRow) => r.budgeted * share - r.spent;
  const sources = rows
    .filter((r) => adjustable(r) && r.key !== over.key && r.remaining >= amount && r.budgeted - amount >= 1)
    .sort((a, b) => underPace(b) - underPace(a) || b.remaining - a.remaining)
    .slice(0, 4);
  return { over, amount, sources };
}

/** The most overspent budget and the budgets that could cover it; null when nothing is over. */
export function coverOptions(rows: BudgetRow[], todayPct: number | null): Cover | null {
  const over = rows.filter((r) => adjustable(r) && r.remaining < 0).sort((a, b) => a.remaining - b.remaining)[0];
  return over ? coverSources(rows, over, todayPct) : null;
}

/** A round budget a little above what was spent: $124 suggests $150. */
export function suggestBudget(spent: number): number {
  return Math.max(25, Math.ceil((spent * 1.15) / 25) * 25);
}

export type Change = { key: string; name: string; diff: number };

/**
 * Budgets whose spending moved most against the month before, over the same days of the month
 * (`throughDay`), so a month in progress is not compared with a whole one.
 */
export function comparedWithLastMonth(txs: Tx[], rows: BudgetRow[], categories: Category[], m: Month, throughDay?: number, limit = 3): Change[] {
  const now = monthSpending(txs, m, throughDay);
  const before = monthSpending(txs, shiftMonth(m, -1), throughDay);
  if (before.length === 0) return [];
  return rows
    .filter((r) => r.budgetId && !r.isBill)
    .map((r) => {
      const ids = rowCategories(r, categories);
      return { key: r.key, name: r.name, diff: Math.round(total(inCategories(now, ids)) - total(inCategories(before, ids))) };
    })
    .filter((c) => Math.abs(c.diff) >= 1)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, limit);
}

// ─── One budget ─────────────────────────────────────────────────

/** A budget's transactions in a month, newest first. */
export function budgetTransactions(txs: Tx[], row: BudgetRow, categories: Category[], m: Month): Tx[] {
  return inCategories(monthSpending(txs, m), rowCategories(row, categories)).sort((a, b) => b.date.localeCompare(a.date));
}

export type MonthBar = { key: string; label: string; total: number; current: boolean };

/** The six months ending at `m`, oldest first. */
export function sixMonths(txs: Tx[], row: BudgetRow, categories: Category[], m: Month): MonthBar[] {
  const ids = rowCategories(row, categories);
  return [-5, -4, -3, -2, -1, 0].map((by) => {
    const month = shiftMonth(m, by);
    return { key: monthKey(month), label: monthName(month, 'short'), total: total(inCategories(monthSpending(txs, month), ids)), current: by === 0 };
  });
}

/** The bars as a sentence with the numbers, for screen readers. */
export function sixMonthsLabel(name: string, bars: MonthBar[], budget: number, inProgress: boolean): string {
  const parts = bars.map((b) => `${monthName(parseMonth(b.key)!)} ${formatRound(b.total)}${b.current && inProgress ? ' so far' : ''}`);
  return `${name} spending: ${parts.join(', ')}${budget > 0 ? `, against a ${formatRound(budget)} budget` : ''}`;
}

/**
 * How the earlier months went against today's budget. Months before the first one with any
 * spending are left out: they are months without data, not months under budget.
 */
export function historyLine(bars: MonthBar[], budget: number): string | null {
  const past = bars.filter((b) => !b.current);
  const first = past.findIndex((b) => b.total > 0);
  if (first < 0 || budget <= 0) return null;
  const counted = past.slice(first);
  const over = counted.filter((b) => b.total > budget).length;
  const average = counted.reduce((s, b) => s + b.total, 0) / counted.length;
  const months = counted.length === 1 ? 'the last full month' : `${over} of the last ${counted.length} full months`;
  const went = counted.length === 1 ? (over ? 'You went over in' : 'You stayed inside it in') : 'You went over in';
  return `${went} ${months}, averaging ${formatRound(average)}.`;
}

export type Share = { userId: string; total: number; pct: number };

/** Who the spending belongs to, the largest share first. */
export function whoSpent(txs: Tx[]): Share[] {
  const by = new Map<string, number>();
  for (const tx of txs) {
    if (tx.user_id == null) continue;
    by.set(String(tx.user_id), (by.get(String(tx.user_id)) || 0) + tx.amount);
  }
  const all = [...by.values()].reduce((s, v) => s + v, 0);
  return [...by.entries()]
    .map(([userId, sum]) => ({ userId, total: sum, pct: all > 0 ? Math.round((sum / all) * 100) : 0 }))
    .sort((a, b) => b.total - a.total);
}

export type Place = { name: string; total: number; count: number };

/** The places the money went, by the transaction's description, the largest first. */
export function whereItWent(txs: Tx[], limit = 3): Place[] {
  const by = new Map<string, Place>();
  for (const tx of txs) {
    const name = (tx.note || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const place = by.get(key) || { name, total: 0, count: 0 };
    place.total += tx.amount;
    place.count += 1;
    by.set(key, place);
  }
  return [...by.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)).slice(0, limit);
}

export type Projection = {
  /** Where the month ends if every remaining day goes like the days so far. */
  projected: number;
  /** `projected` minus the budget: positive means over. */
  overBy: number;
  daysLeft: number;
  /** What can be spent each remaining day, today included, to end inside the budget. */
  perDay: number;
};

/** Where a budget is heading this month; null for any month but the current one. */
export function projection(spent: number, budget: number, m: Month, now: Date): Projection | null {
  if (todayPctFor(m, now) == null || budget <= 0) return null;
  const days = daysIn(m);
  const day = now.getDate();
  const projected = (spent / day) * days;
  const daysLeft = days - day + 1;
  return { projected, overBy: projected - budget, daysLeft, perDay: Math.max(0, budget - spent) / daysLeft };
}
