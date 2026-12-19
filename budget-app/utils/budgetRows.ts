// One rule, used by every screen that shows budgets, for which category a budget belongs to.
//
// A budget is tied to a category in one of two ways: by its category_id, or, for the starter
// budgets made during onboarding (which carry no category_id), by having the same name as a
// category. A budget that fits neither is shown on a row of its own. Before this the Budget page
// only followed category_id, so starter budgets were on Home and nowhere else.

export type BudgetRef = {
  id: string;
  name?: string | null;
  type?: string | null;
  category_id?: string | null;
  /** 'bill' marks a bill the summary lists beside the budgets; it is not a budget. */
  source?: string | null;
};

export type CategoryRef = {
  id: string;
  name?: string | null;
  type?: string | null;
  subcategories?: CategoryRef[] | null;
};

const key = (s?: string | null) => (s || '').trim().toLowerCase();
const kind = (s?: string | null) => (key(s) === 'income' ? 'income' : 'expense');

export const isBill = (b: { source?: string | null }) => key(b.source) === 'bill';

/**
 * Which budget each category shows, and which budgets have no category to sit on.
 * A budget with a category_id wins over one that only shares the category's name.
 */
export function placeBudgets<B extends BudgetRef>(
  budgets: B[],
  categories: CategoryRef[],
): { byCategoryId: Record<string, B>; standalone: B[] } {
  const byCategoryId: Record<string, B> = {};
  const real = budgets.filter((b) => !isBill(b));

  for (const b of real) {
    if (b.category_id) byCategoryId[String(b.category_id)] = b;
  }

  // Top-level categories first, so "Groceries" the category is preferred to a subcategory of that name.
  const flat: CategoryRef[] = [...categories];
  for (const c of categories) flat.push(...(c.subcategories || []));

  const standalone: B[] = [];
  for (const b of real) {
    if (b.category_id) continue;
    const name = key(b.name);
    const home = name
      ? flat.find((c) => key(c.name) === name && kind(c.type) === kind(b.type) && !byCategoryId[c.id])
      : undefined;
    if (home) byCategoryId[home.id] = b;
    else standalone.push(b);
  }
  return { byCategoryId, standalone };
}

type TxRef = {
  type?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  parent_category_id?: string | null;
  parent_category_name?: string | null;
};

/**
 * Whether a transaction is spending that no budget covers. Income is never unbudgeted spending,
 * and a budget on a parent category covers its subcategories.
 */
export function isUnbudgetedSpending(tx: TxRef, budgets: BudgetRef[]): boolean {
  if (key(tx.type) === 'income') return false;
  if (!tx.category_id) return false;
  const real = budgets.filter((b) => !isBill(b));
  const ids = new Set(real.map((b) => (b.category_id ? String(b.category_id) : '')).filter(Boolean));
  if (ids.has(String(tx.category_id))) return false;
  if (tx.parent_category_id && ids.has(String(tx.parent_category_id))) return false;
  const names = new Set(real.filter((b) => !b.category_id).map((b) => key(b.name)).filter(Boolean));
  if (names.has(key(tx.category_name)) || names.has(key(tx.parent_category_name))) return false;
  return true;
}

export const DEFAULT_ALERT_THRESHOLD = 80;

export type AlertRow = {
  budget_id: string;
  budget_name: string;
  budget_amount: number;
  threshold_percent: number;
  is_enabled: boolean;
};

/**
 * One alert row per expense budget: its saved alert if it has one, otherwise switched off at the
 * default threshold. Without this a budget that never had an alert could not be given one.
 */
export function alertRowsForBudgets(
  budgets: (BudgetRef & { amount?: number | null })[],
  alerts: { budget_id: string; threshold_percent?: number | null; is_enabled?: boolean | null }[],
): AlertRow[] {
  const saved = new Map(alerts.map((a) => [String(a.budget_id), a]));
  return budgets
    .filter((b) => !isBill(b) && kind(b.type) === 'expense')
    .map((b) => {
      const a = saved.get(String(b.id));
      return {
        budget_id: String(b.id),
        budget_name: b.name || 'Budget',
        budget_amount: Number(b.amount) || 0,
        threshold_percent: Number(a?.threshold_percent) || DEFAULT_ALERT_THRESHOLD,
        is_enabled: a ? a.is_enabled !== false : false,
      };
    });
}
