// utils/homeGlance.ts
//
// The sums behind the home screen's headline ("$408 left this week") and behind the detail pane
// that opens beside the dashboard on a wide screen. Kept free of React so they can be tested.

export type LeftToSpend = {
  /** Money left in this week's budget; 0 once it is used up. */
  left: number;
  /** How far past the weekly budget spending has gone; 0 while under it. */
  over: number;
  /** Days left in the week, counting today. The week runs Sunday to Saturday, as the day chart does. */
  daysLeft: number;
  /** What is left spread over the days left. */
  perDay: number;
  /** Share of the weekly budget already spent, 0 to 1. */
  usedShare: number;
};

/**
 * What is left of this week's budget. Returns null when there is no weekly budget to measure
 * against, so the caller can fall back to showing cash flow.
 *
 * @param todayIndex day of the week, 0 (Sunday) to 6 (Saturday)
 */
export function leftToSpendThisWeek(weeklyBudget: number, spentThisWeek: number, todayIndex: number): LeftToSpend | null {
  if (!(weeklyBudget > 0)) return null;
  const spent = Math.max(0, Number(spentThisWeek) || 0);
  const day = Math.min(6, Math.max(0, Math.trunc(todayIndex) || 0));
  const daysLeft = 7 - day;
  const left = Math.max(0, weeklyBudget - spent);
  return {
    left,
    over: Math.max(0, spent - weeklyBudget),
    daysLeft,
    perDay: left / daysLeft,
    usedShare: Math.min(1, spent / weeklyBudget),
  };
}

/** The line under the headline number: what the amount left means per day. */
export function leftToSpendCaption(l: LeftToSpend, money: (v: number) => string): string {
  if (l.over > 0) return 'Over this week\'s budget. It resets on Sunday.';
  if (l.daysLeft <= 1) return 'To last through today. A new week starts tomorrow.';
  return `About ${money(l.perDay)} a day until Sunday`;
}

type BudgetLike = { id?: string; name?: string; category_id?: string | null; category_name?: string | null };
type TxLike = {
  type?: string;
  date?: string;
  budget_id?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  category?: string | null;
};

const same = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** True when a transaction counts against a budget: tied to it directly, or in its category. */
export function belongsToBudget(tx: TxLike, budget: BudgetLike): boolean {
  if (tx.type !== 'expense') return false;
  if (tx.budget_id && budget.id && String(tx.budget_id) === String(budget.id)) return true;
  if (tx.category_id && budget.category_id && String(tx.category_id) === String(budget.category_id)) return true;
  const txCategory = tx.category_name || tx.category;
  return same(txCategory, budget.category_name) || same(txCategory, budget.name);
}

/** What has been spent from a budget this month: the server's figure when it sends one, else the sum of its transactions. */
export function spentOnBudget(
  budget: BudgetLike & { spent?: number | null; spent_amount?: number | null },
  transactions: (TxLike & { amount?: number })[],
  now: Date = new Date(),
): number {
  const reported = Number(budget.spent ?? budget.spent_amount);
  if (Number.isFinite(reported) && reported > 0) return reported;
  return transactionsForBudget(transactions, budget, now).reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
}

/** This month's expenses that count against a budget, newest first. `now` is passed in for tests. */
export function transactionsForBudget<T extends TxLike>(transactions: T[], budget: BudgetLike, now: Date = new Date()): T[] {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return transactions
    .filter((tx) => (tx.date || '').slice(0, 7) === month && belongsToBudget(tx, budget))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/**
 * Money actually in and out in the month of `now`, from transactions. Home and the Finance tab both
 * show this figure, so they share the sum.
 */
export function monthTotals(
  transactions: { type?: string; amount?: number; date?: string }[],
  now: Date = new Date(),
): { income: number; expenses: number } {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let income = 0;
  let expenses = 0;
  for (const tx of transactions) {
    if ((tx.date || '').slice(0, 7) !== month) continue;
    if (tx.type === 'income') income += Number(tx.amount) || 0;
    else if (tx.type === 'expense') expenses += Number(tx.amount) || 0;
  }
  return { income, expenses };
}
