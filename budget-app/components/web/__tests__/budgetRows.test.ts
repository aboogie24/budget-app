import { budgetRows, parseBudgetAmount } from '../budgetRows';

const categories = [
  { id: 'groc', name: 'Groceries' },
  { id: 'dine', name: 'Dining out' },
  { id: 'car', name: 'Transport' },
  { id: 'fun', name: 'Fun' },
];

describe('budgetRows', () => {
  const rows = budgetRows(
    {
      budgets: [
        { id: 'b1', name: 'Groceries', type: 'expense', budgeted: 600, spent: 410, category_id: 'groc' },
        { id: 'b2', name: 'Dining', type: 'expense', budgeted: 250, spent: 232, category_id: 'dine' },
        { id: 'b3', name: 'Transport', type: 'expense', budgeted: 160, spent: 190, category_id: 'car' },
        { id: 'b4', name: 'Salary', type: 'income', budgeted: 5000, spent: 0 },
      ],
      spent_by_category: { groc: 410, dine: 232, car: 190, fun: 60, gone: 12, zero: 0 },
    },
    categories,
  );

  it('lists budgets most used first, then spending with no budget', () => {
    expect(rows.map((r) => r.name)).toEqual(['Transport', 'Dining out', 'Groceries', 'Fun', 'Uncategorized']);
  });

  it('leaves income budgets out', () => {
    expect(rows.find((r) => r.budgetId === 'b4')).toBeUndefined();
  });

  it('marks a row over, close or ok by how much of the budget is used', () => {
    expect(rows.map((r) => r.state)).toEqual(['over', 'close', 'ok', 'unbudgeted', 'unbudgeted']);
  });

  it('gives what is left, negative when over, and caps the bar at full', () => {
    const transport = rows[0];
    expect(transport.remaining).toBe(-30);
    expect(transport.used).toBe(1);
    expect(rows[2].remaining).toBe(190);
    expect(rows[2].used).toBeCloseTo(410 / 600);
  });

  it('does not list a budgeted category again as unbudgeted, nor one with nothing spent', () => {
    expect(rows.filter((r) => r.categoryId === 'groc')).toHaveLength(1);
    expect(rows.find((r) => r.categoryId === 'zero')).toBeUndefined();
  });

  it('treats spending against a zero budget as over', () => {
    const [row] = budgetRows({ budgets: [{ id: 'b', name: 'X', budgeted: 0, spent: 5, category_id: 'fun' }] }, categories);
    expect(row.state).toBe('over');
    expect(row.used).toBe(1);
  });

  it('copes with an empty month', () => {
    expect(budgetRows({}, [])).toEqual([]);
    expect(budgetRows({ budgets: null, spent_by_category: null }, categories)).toEqual([]);
  });
});

describe('budgetRows with the summary as the API sends it', () => {
  const nested = [
    { id: 'food', name: 'Food', subcategories: [{ id: 'groc', name: 'Groceries' }, { id: 'out', name: 'Eating out' }] },
    { id: 'home', name: 'Home' },
    { id: 'fun', name: 'Fun' },
  ];

  it('keeps bills apart: after the budgets, never close, and not editable as a budget', () => {
    const rows = budgetRows(
      {
        budgets: [
          { id: 'b1', name: 'Fun', type: 'expense', budgeted: 100, spent: 20, category_id: 'fun', categories: [{ id: 'fun', name: 'Fun' }] },
          { id: 'bill-9', name: 'Rent', type: 'expense', budgeted: 1100, spent: 1100, source: 'bill', categories: [{ id: 'home', name: 'Home' }] },
        ],
        spent_by_category: { fun: 20, home: 1130 },
      },
      nested,
    );
    expect(rows.map((r) => [r.name, r.isBill, r.state])).toEqual([
      ['Fun', false, 'ok'],
      ['Rent', true, 'ok'],
      ['Home', false, 'unbudgeted'],
    ]);
    // Only the part of Home that the bill did not pay is spending without a plan.
    expect(rows[2].spent).toBe(30);
  });

  it('sits a starter budget with no category on the category of the same name', () => {
    const [row] = budgetRows({ budgets: [{ id: 's1', name: 'groceries', type: 'expense', budgeted: 400, spent: 0, categories: [] }], spent_by_category: { groc: 120, food: 120 } }, nested);
    expect(row).toMatchObject({ key: 's1', categoryId: 'groc', name: 'Groceries', spent: 120, remaining: 280, budgetId: 's1' });
  });

  it('does not list a parent again for spending that is on its subcategories', () => {
    const rows = budgetRows(
      { budgets: [{ id: 'b', name: 'Groceries', budgeted: 300, spent: 100, category_id: 'groc' }], spent_by_category: { groc: 100, out: 40, food: 150 } },
      nested,
    );
    expect(rows.filter((r) => !r.budgetId).map((r) => [r.name, r.spent])).toEqual([
      ['Eating out', 40],
      ['Food', 10],
    ]);
  });

  it('leaves subcategories to a budget on their parent', () => {
    const rows = budgetRows({ budgets: [{ id: 'b', name: 'Food', budgeted: 500, spent: 140, category_id: 'food' }], spent_by_category: { groc: 100, out: 40, food: 140 } }, nested);
    expect(rows).toHaveLength(1);
  });

  it("counts one person's spending when it is given, and leaves a weekly budget's amount alone", () => {
    const rows = budgetRows(
      {
        budgets: [
          { id: 'b1', name: 'Fun', budgeted: 100, spent: 95, category_id: 'fun', frequency: 'weekly', is_shared: false },
          { id: 'bill-1', name: 'Rent', budgeted: 1100, spent: 1100, source: 'bill', categories: [{ id: 'home', name: 'Home' }] },
        ],
        spent_by_category: { fun: 95, home: 1100, groc: 60, food: 60 },
      },
      nested,
      { fun: 30, groc: 10, food: 10 },
    );
    expect(rows[0]).toMatchObject({ spent: 30, pct: 30, state: 'ok', monthly: false, shared: false });
    expect(rows[1]).toMatchObject({ name: 'Rent', spent: 1100 });
    expect(rows.slice(2).map((r) => [r.name, r.spent])).toEqual([['Groceries', 10]]);
  });

  it('gives the per cent used without a cap, and warns from 90%', () => {
    const rows = budgetRows(
      {
        budgets: [
          { id: 'a', name: 'Fun', budgeted: 200, spent: 238, category_id: 'fun' },
          { id: 'b', name: 'Home', budgeted: 100, spent: 90, category_id: 'home' },
          { id: 'c', name: 'Food', budgeted: 100, spent: 89, category_id: 'food' },
        ],
      },
      nested,
    );
    expect(rows.map((r) => [r.pct, r.state])).toEqual([
      [119, 'over'],
      [90, 'close'],
      [89, 'ok'],
    ]);
  });
});

describe('parseBudgetAmount', () => {
  it('reads plain and formatted amounts', () => {
    expect(parseBudgetAmount('600')).toBe(600);
    expect(parseBudgetAmount(' $1,250.50 ')).toBe(1250.5);
  });

  it('refuses anything that is not a positive amount of money', () => {
    for (const bad of ['', '0', '-5', 'abc', '1.234', '1e5', '12.', '99999999999']) {
      expect(parseBudgetAmount(bad)).toBeNull();
    }
  });
});
