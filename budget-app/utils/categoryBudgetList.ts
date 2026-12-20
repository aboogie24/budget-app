// The one list behind the "Categories and budget" screen: every category of a kind, with the
// monthly limit its budget gives it, its subcategories nested under it, and the ones that carry
// a limit (their own or a subcategory's) listed first.

import { placeBudgets, type BudgetRef } from './budgetRows';

export type ListCategory = {
  id: string;
  name: string;
  type?: string | null;
  color?: string | null;
  icon?: string | null;
  parent_id?: string | null;
  user_id?: string | null;
  rollover_enabled?: boolean | null;
  subcategories?: ListCategory[] | null;
};

export type ListBudget = BudgetRef & { amount?: number | string | null };

export type CategoryRow = {
  category: ListCategory;
  /** The category's own monthly limit; 0 when it has none. */
  limit: number;
  /** The budget that limit comes from, when there is one. */
  budgetId: string | null;
  /** True for the built-in categories every household shares. */
  system: boolean;
  rules: number;
  subs: CategoryRow[];
  /** Own limit plus the limits of the subcategories. */
  total: number;
};

export type CategorySections = {
  budgeted: CategoryRow[];
  unbudgeted: CategoryRow[];
  budgetedTotal: number;
  /** Budgets of this kind that sit on no category, e.g. starter budgets with other names. */
  standalone: ListBudget[];
};

const kind = (s?: string | null) => ((s || '').trim().toLowerCase() === 'income' ? 'income' : 'expense');

export const isSystemCategory = (c: { user_id?: string | null }) => c.user_id === null || c.user_id === undefined;

export function buildCategorySections(
  categories: ListCategory[],
  budgets: ListBudget[],
  ruleCounts: Record<string, number>,
  type: 'income' | 'expense',
): CategorySections {
  const { byCategoryId, standalone } = placeBudgets(budgets, categories);

  const row = (c: ListCategory): CategoryRow => {
    const budget = byCategoryId[c.id];
    const limit = Number(budget?.amount) || 0;
    const subs = (c.subcategories || []).map(row);
    return {
      category: c,
      limit,
      budgetId: budget ? String(budget.id) : null,
      system: isSystemCategory(c),
      rules: ruleCounts[c.id] || 0,
      subs,
      total: limit + subs.reduce((sum, s) => sum + s.limit, 0),
    };
  };

  const rows = categories.filter((c) => kind(c.type) === type && !c.parent_id).map(row);
  const budgeted = rows.filter((r) => r.total > 0);
  return {
    budgeted,
    unbudgeted: rows.filter((r) => r.total <= 0),
    budgetedTotal: budgeted.reduce((sum, r) => sum + r.total, 0),
    standalone: standalone.filter((b) => kind(b.type) === type),
  };
}

/** A typed limit as a number: 0 for blank or anything that is not an amount above zero. */
export function parseLimit(text: string): number {
  const n = parseFloat((text || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}
