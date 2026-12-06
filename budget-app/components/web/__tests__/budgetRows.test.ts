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
