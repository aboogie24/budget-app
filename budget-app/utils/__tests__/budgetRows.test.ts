import { alertRowsForBudgets, isUnbudgetedSpending, placeBudgets } from '../budgetRows';

const categories = [
  { id: 'c-groceries', name: 'Groceries', type: 'expense' },
  { id: 'c-housing', name: 'Housing', type: 'expense', subcategories: [{ id: 'c-rent', name: 'Rent', type: 'expense' }] },
  { id: 'c-salary', name: 'Salary', type: 'income' },
];

describe('placeBudgets', () => {
  it('puts a budget on the category it is tied to', () => {
    const rent = { id: 'b1', name: 'Rent', type: 'expense', category_id: 'c-rent' };
    const { byCategoryId, standalone } = placeBudgets([rent], categories);
    expect(byCategoryId['c-rent']).toBe(rent);
    expect(standalone).toEqual([]);
  });

  it('puts a starter budget on the category with the same name, whatever the capitals', () => {
    const starter = { id: 'b2', name: 'groceries ', type: 'expense', category_id: null };
    expect(placeBudgets([starter], categories).byCategoryId['c-groceries']).toBe(starter);
  });

  it('keeps a starter budget with no matching category on its own', () => {
    const dining = { id: 'b3', name: 'Dining', type: 'expense', category_id: null };
    const { byCategoryId, standalone } = placeBudgets([dining], categories);
    expect(byCategoryId).toEqual({});
    expect(standalone).toEqual([dining]);
  });

  it('does not let a name match replace a budget tied by id', () => {
    const tied = { id: 'b4', name: 'Food', type: 'expense', category_id: 'c-groceries' };
    const starter = { id: 'b5', name: 'Groceries', type: 'expense', category_id: null };
    const { byCategoryId, standalone } = placeBudgets([starter, tied], categories);
    expect(byCategoryId['c-groceries']).toBe(tied);
    expect(standalone).toEqual([starter]);
  });

  it('does not match an expense budget to an income category', () => {
    const b = { id: 'b6', name: 'Salary', type: 'expense', category_id: null };
    expect(placeBudgets([b], categories).standalone).toEqual([b]);
  });

  it('leaves bills out', () => {
    const bill = { id: 'bill1', name: 'Groceries', type: 'expense', source: 'bill' };
    expect(placeBudgets([bill], categories)).toEqual({ byCategoryId: {}, standalone: [] });
  });
});

describe('isUnbudgetedSpending', () => {
  const budgets = [
    { id: 'b1', name: 'Housing', category_id: 'c-housing' },
    { id: 'b2', name: 'Groceries', category_id: null },
  ];

  it('never counts income', () => {
    expect(isUnbudgetedSpending({ type: 'income', category_id: 'c-salary', category_name: 'Salary' }, budgets)).toBe(false);
  });

  it('treats a budget on the parent as covering the subcategory', () => {
    expect(isUnbudgetedSpending({ type: 'expense', category_id: 'c-rent', parent_category_id: 'c-housing' }, budgets)).toBe(false);
  });

  it('treats a starter budget of the same name as covering the category', () => {
    expect(isUnbudgetedSpending({ type: 'expense', category_id: 'c-groceries', category_name: 'Groceries' }, budgets)).toBe(false);
  });

  it('counts spending in a category nothing covers', () => {
    expect(isUnbudgetedSpending({ type: 'expense', category_id: 'c-fun', category_name: 'Fun' }, budgets)).toBe(true);
  });
});

describe('alertRowsForBudgets', () => {
  it('lists every expense budget, off by default, with its saved alert when there is one', () => {
    const rows = alertRowsForBudgets(
      [
        { id: 'b1', name: 'Groceries', type: 'expense', amount: 600 },
        { id: 'b2', name: 'Dining', type: 'expense', amount: 250 },
        { id: 'b3', name: 'Salary', type: 'income', amount: 5000 },
      ],
      [{ budget_id: 'b2', threshold_percent: 90, is_enabled: true }],
    );
    expect(rows).toEqual([
      { budget_id: 'b1', budget_name: 'Groceries', budget_amount: 600, threshold_percent: 80, is_enabled: false },
      { budget_id: 'b2', budget_name: 'Dining', budget_amount: 250, threshold_percent: 90, is_enabled: true },
    ]);
  });
});
