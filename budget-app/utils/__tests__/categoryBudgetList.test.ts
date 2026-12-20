import { buildCategorySections, parseLimit } from '../categoryBudgetList';

const cats = [
  { id: 'rent', name: 'Rent', type: 'expense', user_id: null },
  {
    id: 'health',
    name: 'Health',
    type: 'expense',
    user_id: null,
    subcategories: [
      { id: 'medical', name: 'Medical', type: 'expense', parent_id: 'health', user_id: null },
      { id: 'gym', name: 'Gym', type: 'expense', parent_id: 'health', user_id: 'u1' },
    ],
  },
  { id: 'gifts', name: 'Gifts', type: 'expense', user_id: 'u1' },
  { id: 'salary', name: 'Salary', type: 'income', user_id: null },
];

const budgets = [
  { id: 'b1', name: 'Rent', type: 'expense', amount: 1400, category_id: 'rent' },
  { id: 'b2', name: 'Medical', type: 'expense', amount: 60, category_id: 'medical' },
  { id: 'b3', name: 'Transport', type: 'expense', amount: 180 },
  { id: 'b4', name: 'Salary', type: 'income', amount: 5000 },
];

describe('buildCategorySections', () => {
  const s = buildCategorySections(cats, budgets, { gym: 2 }, 'expense');

  it('lists categories with a limit first and totals them', () => {
    expect(s.budgeted.map((r) => r.category.id)).toEqual(['rent', 'health']);
    expect(s.unbudgeted.map((r) => r.category.id)).toEqual(['gifts']);
    expect(s.budgetedTotal).toBe(1460);
  });

  it('counts a subcategory limit towards its parent without giving the parent a limit', () => {
    const health = s.budgeted[1];
    expect(health.limit).toBe(0);
    expect(health.total).toBe(60);
    expect(health.subs.map((r) => [r.category.id, r.limit, r.rules])).toEqual([
      ['medical', 60, 0],
      ['gym', 0, 2],
    ]);
  });

  it('marks built-in categories and keeps the budget each limit comes from', () => {
    expect(s.budgeted[0].system).toBe(true);
    expect(s.budgeted[0].budgetId).toBe('b1');
    expect(s.unbudgeted[0].system).toBe(false);
    expect(s.unbudgeted[0].budgetId).toBeNull();
  });

  it('keeps budgets that sit on no category apart, by kind', () => {
    expect(s.standalone.map((b) => b.id)).toEqual(['b3']);
    const income = buildCategorySections(cats, budgets, {}, 'income');
    expect(income.budgeted.map((r) => r.category.id)).toEqual(['salary']);
    expect(income.standalone).toEqual([]);
  });
});

describe('parseLimit', () => {
  it('reads amounts and treats anything else as no limit', () => {
    expect(parseLimit('$1,250.50')).toBe(1250.5);
    expect(parseLimit('')).toBe(0);
    expect(parseLimit('abc')).toBe(0);
    expect(parseLimit('-5')).toBe(5);
    expect(parseLimit('0')).toBe(0);
  });
});
