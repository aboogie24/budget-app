import { belongsToBudget, leftToSpendCaption, leftToSpendThisWeek, monthTotals, spentOnBudget, transactionsForBudget } from '../homeGlance';

const money = (v: number) => '$' + Math.round(v);

describe('leftToSpendThisWeek', () => {
  it('is null without a weekly budget, so the card can fall back to cash flow', () => {
    expect(leftToSpendThisWeek(0, 50, 2)).toBeNull();
    expect(leftToSpendThisWeek(NaN, 50, 2)).toBeNull();
  });

  it('gives what is left and spreads it over the days left, counting today', () => {
    // Tuesday: Tuesday to Saturday is five days.
    const l = leftToSpendThisWeek(605, 197, 2)!;
    expect(l.left).toBe(408);
    expect(l.over).toBe(0);
    expect(l.daysLeft).toBe(5);
    expect(l.perDay).toBeCloseTo(81.6);
    expect(l.usedShare).toBeCloseTo(197 / 605);
  });

  it('on the last day everything left is for today', () => {
    const l = leftToSpendThisWeek(605, 197, 6)!;
    expect(l.daysLeft).toBe(1);
    expect(l.perDay).toBe(408);
  });

  it('never reports a negative amount left; the overspend is reported apart', () => {
    const l = leftToSpendThisWeek(600, 750, 3)!;
    expect(l.left).toBe(0);
    expect(l.over).toBe(150);
    expect(l.perDay).toBe(0);
    expect(l.usedShare).toBe(1);
  });
});

describe('leftToSpendCaption', () => {
  it('says what is left per day', () => {
    expect(leftToSpendCaption(leftToSpendThisWeek(605, 197, 2)!, money)).toBe('About $82 a day until Sunday');
  });

  it('does not talk about a daily amount on the last day or once over', () => {
    expect(leftToSpendCaption(leftToSpendThisWeek(605, 197, 6)!, money)).toMatch(/today/);
    expect(leftToSpendCaption(leftToSpendThisWeek(600, 750, 3)!, money)).toMatch(/Over this week/);
  });
});

describe('belongsToBudget', () => {
  const budget = { id: 'b1', name: 'Groceries', category_id: 'c4', category_name: 'Groceries' };

  it('matches by budget, by category id, or by category name whatever its case', () => {
    expect(belongsToBudget({ type: 'expense', budget_id: 'b1' }, budget)).toBe(true);
    expect(belongsToBudget({ type: 'expense', category_id: 'c4' }, budget)).toBe(true);
    expect(belongsToBudget({ type: 'expense', category_name: ' groceries ' }, budget)).toBe(true);
  });

  it('does not match income or another category', () => {
    expect(belongsToBudget({ type: 'income', category_id: 'c4' }, budget)).toBe(false);
    expect(belongsToBudget({ type: 'expense', category_name: 'Dining' }, budget)).toBe(false);
    expect(belongsToBudget({ type: 'expense' }, budget)).toBe(false);
  });
});

describe('transactionsForBudget', () => {
  const budget = { id: 'b1', name: 'Groceries' };
  const now = new Date(2026, 11, 19);
  const txs = [
    { id: 'old', type: 'expense', category_name: 'Groceries', date: '2026-11-28T12:00:00Z' },
    { id: 'early', type: 'expense', category_name: 'Groceries', date: '2026-12-05T12:00:00Z' },
    { id: 'late', type: 'expense', category_name: 'Groceries', date: '2026-12-13T12:00:00Z' },
    { id: 'other', type: 'expense', category_name: 'Dining', date: '2026-12-07T12:00:00Z' },
  ];

  it('keeps this month, this budget, newest first', () => {
    expect(transactionsForBudget(txs, budget, now).map((t) => t.id)).toEqual(['late', 'early']);
  });

  it('adds up what was spent from the budget this month', () => {
    const priced = txs.map((t) => ({ ...t, amount: 100 }));
    expect(spentOnBudget(budget, priced, now)).toBe(200);
  });

  it("prefers the server's figure when it sends one", () => {
    expect(spentOnBudget({ ...budget, spent: 345 }, [], now)).toBe(345);
  });
});

describe('monthTotals', () => {
  it('adds up this month\'s real income and spending and ignores other months and transfers', () => {
    const now = new Date(2026, 11, 19);
    const totals = monthTotals([
      { type: 'income', amount: 5200, date: '2026-12-01T12:00:00Z' },
      { type: 'expense', amount: 1650, date: '2026-12-03T12:00:00Z' },
      { type: 'expense', amount: 212.4, date: '2026-12-05T12:00:00Z' },
      { type: 'expense', amount: 99, date: '2026-11-30T12:00:00Z' },
      { type: 'transfer', amount: 500, date: '2026-12-06T12:00:00Z' },
    ], now);
    expect(totals.income).toBe(5200);
    expect(totals.expenses).toBeCloseTo(1862.4);
  });

  it('is zero with nothing this month', () => {
    expect(monthTotals([], new Date(2026, 11, 19))).toEqual({ income: 0, expenses: 0 });
  });
});
