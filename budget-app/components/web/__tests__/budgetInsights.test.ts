import {
  budgetTransactions,
  comparedWithLastMonth,
  coverOptions,
  historyLine,
  monthPace,
  monthSpending,
  paceSentence,
  parseMonth,
  projection,
  shiftMonth,
  sixMonths,
  sixMonthsLabel,
  spentByCategory,
  suggestBudget,
  todayPctFor,
  whereItWent,
  whoSpent,
  type Tx,
} from '../budgetInsights';
import { budgetRows, type BudgetRow } from '../budgetRows';

const categories = [
  { id: 'food', name: 'Food', subcategories: [{ id: 'groc', name: 'Groceries' }, { id: 'out', name: 'Dining out' }] },
  { id: 'car', name: 'Transport' },
  { id: 'shop', name: 'Shopping' },
];

const DEC = { year: 2026, month: 11 };
const now = new Date(2026, 11, 20);

let n = 0;
const tx = (date: string, amount: number, category_id: string, extra: Partial<Tx> = {}): Tx => ({
  id: `t${++n}`,
  type: 'expense',
  date: `${date}T00:00:00Z`,
  amount,
  category_id,
  user_id: 'sam',
  ...extra,
});

const txs: Tx[] = [
  tx('2026-12-17', 6.5, 'out', { note: 'Corner Coffee', user_id: 'riley' }),
  tx('2026-12-16', 38.4, 'out', { note: 'Noodle House' }),
  tx('2026-12-11', 7.25, 'out', { note: 'corner coffee', user_id: 'riley' }),
  tx('2026-12-25', 20, 'out', { note: 'Later' }),
  tx('2026-12-03', 80, 'groc'),
  tx('2026-12-05', 900, 'car', { source: 'bill' }),
  tx('2026-12-06', 500, 'car', { type: 'income' }),
  tx('2026-11-10', 30, 'out'),
  tx('2026-11-28', 60, 'out'),
  tx('2026-11-12', 120, 'groc'),
  tx('2026-09-02', 500, 'out'),
];

const row = (over: Partial<BudgetRow>): BudgetRow => ({
  key: 'k',
  name: 'Row',
  categoryIds: [],
  budgetId: 'b',
  budgeted: 100,
  spent: 0,
  remaining: 100,
  used: 0,
  pct: 0,
  state: 'ok',
  isBill: false,
  monthly: true,
  shared: true,
  ...over,
});

describe('months', () => {
  it('moves across a year end and reads a route parameter', () => {
    expect(shiftMonth(DEC, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth({ year: 2026, month: 0 }, -1)).toEqual({ year: 2025, month: 11 });
    expect(parseMonth('2026-12')).toEqual(DEC);
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
  });

  it('marks today only in the current month', () => {
    expect(todayPctFor(DEC, now)).toBe(65);
    expect(todayPctFor(shiftMonth(DEC, -1), now)).toBeNull();
  });
});

describe('spending from the transaction list', () => {
  it('counts expenses of the month, not income or what a bill paid', () => {
    expect(monthSpending(txs, DEC).map((t) => t.amount)).toEqual([6.5, 38.4, 7.25, 20, 80]);
    expect(monthSpending(txs, DEC, 16).map((t) => t.amount)).toEqual([38.4, 7.25, 80]);
  });

  it('leaves out a bank payment matched to a bill, which counts under the bill', () => {
    const withLoan = [...txs, tx('2026-12-14', 1212.72, 'car', { note: 'Example Auto Loan', paid_bill: true }), tx('2026-12-18', 18.38, 'car')];
    expect(monthSpending(withLoan, DEC).filter((t) => t.category_id === 'car').map((t) => t.amount)).toEqual([18.38]);
  });

  it('adds a subcategory to its parent too', () => {
    const spent = spentByCategory(monthSpending(txs, DEC), categories);
    expect(spent.groc).toBe(80);
    expect(spent.out).toBeCloseTo(72.15);
    expect(spent.food).toBeCloseTo(152.15);
  });
});

describe('monthPace', () => {
  const rows = [
    row({ key: 'a', budgeted: 400, spent: 368, remaining: 32 }),
    row({ key: 'b', budgeted: 600, spent: 232, remaining: 368 }),
    row({ key: 'rent', budgeted: 1000, spent: 1000, remaining: 0, isBill: true }),
    row({ key: 'loose', budgetId: undefined, budgeted: 0, spent: 212, remaining: 0, state: 'unbudgeted' }),
  ];

  it('totals the budgets and keeps unplanned spending apart', () => {
    expect(monthPace(rows, 65)).toMatchObject({ budgeted: 2000, spent: 1600, left: 400, outside: 212, usedPct: 80, usedPctWithoutBills: 60, state: 'on' });
  });

  it('does not let a paid bill read as spending fast', () => {
    expect(monthPace(rows, 30).state).toBe('ahead');
    expect(monthPace(rows, 55).state).toBe('on');
  });

  it('says over when the budgets together are overspent, and nothing when there are none', () => {
    expect(monthPace([row({ budgeted: 100, spent: 130, remaining: -30 })], 50).state).toBe('over');
    expect(monthPace([], 50).state).toBe('none');
  });

  it('puts the numbers in a sentence', () => {
    expect(paceSentence(monthPace(rows, 65), DEC, 65)).toBe(
      'You are 65% through December and have used 80% of your budgets. Leaving out bills, which are paid in one go, it is 60%.',
    );
    expect(paceSentence(monthPace(rows.slice(0, 2), null), shiftMonth(DEC, -1), null)).toBe('You used 60% of your budgets in November.');
  });
});

describe('coverOptions', () => {
  const shopping = row({ key: 'shop', name: 'Shopping', budgeted: 250, spent: 297.5, remaining: -47.5, state: 'over' });
  const transport = row({ key: 'car', name: 'Transport', budgeted: 300, spent: 159, remaining: 141 });
  const groceries = row({ key: 'groc', name: 'Groceries', budgeted: 600, spent: 386, remaining: 214 });
  const tight = row({ key: 'subs', name: 'Subscriptions', budgeted: 80, spent: 68, remaining: 12 });
  const rent = row({ key: 'rent', name: 'Rent', budgeted: 1100, spent: 0, remaining: 1100, isBill: true });
  const weekly = row({ key: 'wk', name: 'Lunch', budgeted: 400, spent: 0, remaining: 400, monthly: false });

  it('offers budgets with enough left, the one furthest under pace first', () => {
    const cover = coverOptions([shopping, groceries, transport, tight, rent, weekly], 65);
    expect(cover?.over.name).toBe('Shopping');
    expect(cover?.amount).toBe(48);
    // Transport is $36 under pace at 65%, Groceries $4.
    expect(cover?.sources.map((s) => s.name)).toEqual(['Transport', 'Groceries']);
  });

  it('still names the overspend when nothing can cover it', () => {
    expect(coverOptions([shopping, tight], 65)).toMatchObject({ amount: 48, sources: [] });
  });

  it('is nothing when no budget is over', () => {
    expect(coverOptions([transport, groceries], 65)).toBeNull();
  });
});

describe('suggestBudget', () => {
  it('rounds up to a figure with some room', () => {
    expect([124, 61, 27, 3].map(suggestBudget)).toEqual([150, 75, 50, 25]);
  });
});

describe('one budget', () => {
  const rows = budgetRows(
    {
      budgets: [
        { id: 'b1', name: 'Food', budgeted: 400, spent: 152.15, category_id: 'food' },
        { id: 'b2', name: 'Transport', budgeted: 300, spent: 0, category_id: 'car' },
      ],
    },
    categories,
  );
  const food = rows[0];

  it("lists the month's transactions of the category and its subcategories, newest first", () => {
    expect(budgetTransactions(txs, food, categories, DEC).map((t) => t.date.slice(8, 10))).toEqual(['25', '17', '16', '11', '03']);
  });

  it('compares the same days of last month', () => {
    // To the 20th: December 132.15 against November 150 (the 28th is left out).
    expect(comparedWithLastMonth(txs, rows, categories, DEC, 20)).toEqual([{ key: 'b1', name: 'Food', diff: -18 }]);
  });

  it('has nothing to compare when last month has no spending', () => {
    expect(comparedWithLastMonth(txs, rows, categories, { year: 2026, month: 8 }, undefined)).toEqual([]);
  });

  it('gives six months, the current one last, with the numbers in words', () => {
    const bars = sixMonths(txs, food, categories, DEC);
    expect(bars.map((b) => [b.label, Math.round(b.total)])).toEqual([
      ['Jul', 0],
      ['Aug', 0],
      ['Sep', 500],
      ['Oct', 0],
      ['Nov', 210],
      ['Dec', 152],
    ]);
    expect(bars[5].current).toBe(true);
    expect(sixMonthsLabel('Food', bars, 400, true)).toBe(
      'Food spending: July $0, August $0, September $500, October $0, November $210, December $152 so far, against a $400 budget',
    );
    // July and August are before the first spending, so they are not months under budget.
    expect(historyLine(bars, 400)).toBe('You went over in 1 of the last 3 full months, averaging $237.');
  });

  it('says nothing about history when there is none', () => {
    expect(historyLine(sixMonths([], food, categories, DEC), 400)).toBeNull();
  });

  it('splits the spending by person and by place', () => {
    const list = budgetTransactions(txs, food, categories, DEC);
    expect(whoSpent(list).map((s) => [s.userId, s.pct])).toEqual([
      ['sam', 91],
      ['riley', 9],
    ]);
    expect(whereItWent(list, 2)).toEqual([
      { name: 'Noodle House', total: 38.4, count: 1 },
      { name: 'Later', total: 20, count: 1 },
    ]);
    expect(whereItWent(list, 5).find((p) => p.name === 'Corner Coffee')).toMatchObject({ total: 13.75, count: 2 });
  });
});

describe('projection', () => {
  it('carries the pace so far to the end of the month', () => {
    const p = projection(368, 400, DEC, now)!;
    expect(Math.round(p.projected)).toBe(570);
    expect(Math.round(p.overBy)).toBe(170);
    expect(p.daysLeft).toBe(12);
    expect(p.perDay).toBeCloseTo(32 / 12);
  });

  it('is only for the month in progress', () => {
    expect(projection(368, 400, shiftMonth(DEC, -1), now)).toBeNull();
    expect(projection(368, 0, DEC, now)).toBeNull();
  });
});
