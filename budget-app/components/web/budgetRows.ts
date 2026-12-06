// components/web/budgetRows.ts
//
// Turns the API's month summary into the rows of the web budgets table.

export type SummaryBudget = {
  id: string;
  name: string;
  type?: string;
  budgeted: number;
  spent: number;
  category_id?: string;
  categories?: { id: string; name: string } | null;
};

export type Summary = {
  budgets?: SummaryBudget[] | null;
  spent_by_category?: Record<string, number> | null;
};

export type Category = { id: string; name: string; type?: string };

export type BudgetRow = {
  /** The category, or the budget's own id when it has no category. */
  key: string;
  name: string;
  categoryId?: string;
  /** Set when a budget exists for the row. */
  budgetId?: string;
  budgeted: number;
  spent: number;
  /** Negative when over budget. Zero for a row with no budget. */
  remaining: number;
  /** Share of the budget used, 0 to 1, capped at 1. Zero for a row with no budget. */
  used: number;
  state: 'ok' | 'close' | 'over' | 'unbudgeted';
};

/** At or above this share of a budget, a row is marked as close to its limit. */
export const CLOSE_AT = 0.85;

/**
 * Expense rows for the month: every budget, then every category with spending and no budget.
 * Budgeted rows come first, the most used first; unbudgeted rows follow, the largest spend first.
 */
export function budgetRows(summary: Summary, categories: Category[]): BudgetRow[] {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const spentByCategory = summary.spent_by_category || {};
  const budgeted: BudgetRow[] = [];
  const covered = new Set<string>();

  for (const b of summary.budgets || []) {
    if (b.type && b.type !== 'expense') continue;
    const categoryId = b.category_id || b.categories?.id || undefined;
    if (categoryId) covered.add(categoryId);
    const amount = Math.max(0, b.budgeted || 0);
    const spent = Math.max(0, b.spent || 0);
    const ratio = amount > 0 ? spent / amount : spent > 0 ? Infinity : 0;
    budgeted.push({
      key: categoryId || b.id,
      name: b.categories?.name || (categoryId && names.get(categoryId)) || b.name,
      categoryId,
      budgetId: b.id,
      budgeted: amount,
      spent,
      remaining: amount - spent,
      used: Math.min(1, ratio),
      state: ratio > 1 ? 'over' : ratio >= CLOSE_AT ? 'close' : 'ok',
    });
  }
  budgeted.sort((a, b) => b.used - a.used || b.spent - a.spent || a.name.localeCompare(b.name));

  const unbudgeted: BudgetRow[] = [];
  for (const [categoryId, spent] of Object.entries(spentByCategory)) {
    if (covered.has(categoryId) || !(spent > 0)) continue;
    unbudgeted.push({
      key: categoryId,
      name: names.get(categoryId) || 'Uncategorized',
      categoryId,
      budgeted: 0,
      spent,
      remaining: 0,
      used: 0,
      state: 'unbudgeted',
    });
  }
  unbudgeted.sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));

  return [...budgeted, ...unbudgeted];
}

/** A budget amount typed by the user, or null if it is not a usable amount. */
export function parseBudgetAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= 10_000_000 ? n : null;
}
