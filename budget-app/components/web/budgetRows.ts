// components/web/budgetRows.ts
//
// Turns the API's month summary into the rows of the web budgets table.
import { isBill, placeBudgets } from '../../utils/budgetRows';

export type SummaryBudget = {
  id: string;
  name: string;
  type?: string;
  budgeted: number;
  spent: number;
  category_id?: string;
  /** The categories the budget covers. The month summary sends a list. */
  categories?: { id: string; name: string }[] | { id: string; name: string } | null;
  /** 'bill' marks a bill the summary lists beside the budgets. */
  source?: string;
  frequency?: string;
  is_shared?: boolean;
};

export type Summary = {
  budgets?: SummaryBudget[] | null;
  spent_by_category?: Record<string, number> | null;
};

export type Category = { id: string; name: string; type?: string; parent_id?: string | null; subcategories?: Category[] | null };

export type BudgetRow = {
  /** Unique in the list: the budget's id, or the category's for a row with no budget. */
  key: string;
  name: string;
  categoryId?: string;
  /** Every category the row counts spending from (its own, not their subcategories). */
  categoryIds: string[];
  /** Set when a budget (or a bill) exists for the row. */
  budgetId?: string;
  budgeted: number;
  spent: number;
  /** Negative when over budget. Zero for a row with no budget. */
  remaining: number;
  /** Share of the budget used, 0 to 1, capped at 1. Zero for a row with no budget. */
  used: number;
  /** Per cent of the budget used, not capped: 119 for a budget that is 19% over. */
  pct: number;
  state: 'ok' | 'close' | 'over' | 'unbudgeted';
  /** A bill shown beside the budgets: its amount is changed on Bills, not here. */
  isBill: boolean;
  /** False when the amount shown is several payments in the month (a weekly budget, say). */
  monthly: boolean;
  /** False for a budget only this person sees. */
  shared: boolean;
};

/** At or above this share of a budget, a row is marked as close to its limit. */
export const CLOSE_AT = 0.9;

/** Categories and their subcategories as one list. */
export function flattenCategories(categories: Category[]): Category[] {
  const out: Category[] = [];
  for (const c of categories) {
    out.push(c);
    for (const sub of c.subcategories || []) out.push({ ...sub, parent_id: sub.parent_id ?? c.id });
  }
  return out;
}

function listedCategories(b: SummaryBudget): string[] {
  const listed = Array.isArray(b.categories) ? b.categories : b.categories ? [b.categories] : [];
  const ids = listed.map((c) => c.id).filter(Boolean);
  if (b.category_id && !ids.includes(b.category_id)) ids.unshift(b.category_id);
  return ids;
}

/**
 * Expense rows for the month: every budget, most used first; then the bills; then every category
 * with spending and no budget, the largest spend first.
 *
 * `ownSpent` is spending per category counted some other way (one person's, for "Just me"). When
 * given it replaces the summary's household figures; bills keep theirs, since a bill payment
 * does not say who made it.
 */
export function budgetRows(summary: Summary, categories: Category[], ownSpent?: Record<string, number>): BudgetRow[] {
  const flat = flattenCategories(categories);
  const names = new Map(flat.map((c) => [c.id, c.name]));
  const spentMap = ownSpent || summary.spent_by_category || {};
  const expense = (summary.budgets || []).filter((b) => !b.type || b.type === 'expense');

  // A starter budget carries no category: it sits on the category of the same name.
  const placed = placeBudgets(expense, flat);
  const homeOf = new Map<string, string>();
  for (const [categoryId, b] of Object.entries(placed.byCategoryId)) homeOf.set(b.id, categoryId);

  const budgeted: BudgetRow[] = [];
  const bills: BudgetRow[] = [];
  const covered = new Set<string>();
  const billPaid: Record<string, number> = {};

  for (const b of expense) {
    const bill = isBill(b);
    const listed = listedCategories(b);
    const home = homeOf.get(b.id);
    const categoryIds = listed.length > 0 ? listed : home ? [home] : [];
    const categoryId = categoryIds[0];
    const amount = Math.max(0, b.budgeted || 0);
    const fromMap = categoryIds.reduce((s, id) => s + (spentMap[id] || 0), 0);
    // The summary's own figure, except where it has none (a starter budget) or the scope differs.
    const spent = Math.max(0, bill ? b.spent || 0 : ownSpent || listed.length === 0 ? fromMap : b.spent || 0);
    if (bill) {
      for (const id of categoryIds) billPaid[id] = (billPaid[id] || 0) + spent;
    } else {
      for (const id of categoryIds) covered.add(id);
    }
    const ratio = amount > 0 ? spent / amount : spent > 0 ? Infinity : 0;
    const row: BudgetRow = {
      key: b.id,
      name: bill ? b.name : (categoryId && names.get(categoryId)) || (Array.isArray(b.categories) ? b.categories[0]?.name : b.categories?.name) || b.name,
      categoryId,
      categoryIds,
      budgetId: b.id,
      budgeted: amount,
      spent,
      remaining: amount - spent,
      used: Math.min(1, ratio),
      pct: Number.isFinite(ratio) ? Math.round(ratio * 100) : 999,
      state: ratio > 1 ? 'over' : ratio >= CLOSE_AT && !bill ? 'close' : 'ok',
      isBill: bill,
      monthly: !b.frequency || b.frequency === 'monthly',
      shared: b.is_shared !== false,
    };
    (bill ? bills : budgeted).push(row);
  }
  budgeted.sort((a, b) => b.used - a.used || b.spent - a.spent || a.name.localeCompare(b.name));
  bills.sort((a, b) => a.name.localeCompare(b.name));

  const parentOf = new Map(flat.map((c) => [c.id, c.parent_id || undefined]));
  const unbudgeted: BudgetRow[] = [];
  // What a bill in the category paid is on the bill's row. In "Just me" the map never held it.
  const net = (id: string) => (spentMap[id] || 0) - (ownSpent ? 0 : billPaid[id] || 0);
  for (const categoryId of Object.keys(spentMap)) {
    // A budget on the parent category already counts this one.
    const parent = parentOf.get(categoryId);
    if (covered.has(categoryId) || (parent && covered.has(parent))) continue;
    // A parent's figure repeats its subcategories' spending; those have rows of their own.
    const spent = net(categoryId) - flat.filter((c) => c.parent_id === categoryId).reduce((sum, c) => sum + net(c.id), 0);
    if (!(spent > 0.004)) continue;
    unbudgeted.push({
      key: categoryId,
      name: names.get(categoryId) || 'Uncategorized',
      categoryId,
      categoryIds: [categoryId],
      budgeted: 0,
      spent,
      remaining: 0,
      used: 0,
      pct: 0,
      state: 'unbudgeted',
      isBill: false,
      monthly: true,
      shared: true,
    });
  }
  unbudgeted.sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name));

  return [...budgeted, ...bills, ...unbudgeted];
}

/** A budget amount typed by the user, or null if it is not a usable amount. */
export function parseBudgetAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= 10_000_000 ? n : null;
}
