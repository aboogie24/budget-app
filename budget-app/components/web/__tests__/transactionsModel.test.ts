import {
  budgetEffect,
  budgetForCategory,
  dayHeading,
  findLikelyDuplicate,
  groupByDay,
  isImported,
  lacksCategory,
  listTotals,
  monthTotals,
  parseAmount,
  reviewQueue,
  signedAmount,
  sourceLabel,
  toCsv,
  txTitle,
  type Tx,
} from '../transactionsModel';

const rows: Tx[] = [
  { id: 'a', type: 'expense', amount: 84.12, date: '2026-12-20T15:04:00Z', note: 'Corner Market', category_id: 'groc', category_name: 'Groceries', source: 'plaid', user_id: 'u1' },
  { id: 'b', type: 'expense', amount: 17.99, date: '2026-12-20T00:00:00Z', note: '', source: 'bank', user_id: 'u2', match_confidence: 'fuzzy' },
  { id: 'c', type: 'income', amount: 2300, date: '2026-12-17', note: 'Payroll', category_name: 'Salary', user_id: 'u1' },
  { id: 'd', type: 'transfer', amount: 600, date: '2026-12-17', note: 'To savings', user_id: 'u1' },
  { id: 'e', type: 'expense', amount: 40, date: '2026-11-30', note: 'Old "quoted", row', category_name: 'Fun', source: 'manual' },
];

describe('how a row reads', () => {
  it('names a row by its note, then its category, then its type', () => {
    expect(txTitle(rows[0])).toBe('Corner Market');
    expect(txTitle({ id: 'x', type: 'expense', category_name: 'Fun' })).toBe('Fun');
    expect(txTitle(rows[1])).toBe('Expense');
    expect(txTitle({ id: 'y', type: 'income' })).toBe('Income');
  });

  it('signs income up, spending down and transfers not at all', () => {
    expect(rows.map(signedAmount)).toEqual([-84.12, -17.99, 2300, 0, -40]);
  });

  it('knows an imported transaction from one typed in', () => {
    expect(isImported('plaid')).toBe(true);
    expect(isImported('manual')).toBe(false);
    expect(isImported(undefined)).toBe(false);
    expect(sourceLabel('bank')).toBe('Bank');
    expect(sourceLabel(null)).toBe('Entered by hand');
  });

  it('asks for a category on spending and income, never on a transfer', () => {
    expect(rows.map(lacksCategory)).toEqual([false, true, false, false, false]);
  });
});

describe('groupByDay', () => {
  const groups = groupByDay(rows);

  it('splits where the day changes and keeps the order', () => {
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
  });

  it('leaves transfers out of the day total', () => {
    expect(groups[0].net).toBeCloseTo(-102.11);
    expect(groups[1].net).toBe(2300);
  });

  it('heads days relative to today', () => {
    const now = new Date(2026, 11, 20, 9);
    expect(dayHeading(new Date(2026, 11, 20), now)).toBe('Today, Dec 20');
    expect(dayHeading(new Date(2026, 11, 19), now)).toBe('Yesterday, Dec 19');
    expect(dayHeading(new Date(2026, 11, 17), now)).toBe('Thursday, Dec 17');
    expect(dayHeading(new Date(2025, 11, 17), now)).toBe('Wednesday, Dec 17, 2025');
    expect(dayHeading(null, now)).toBe('No date');
  });
});

describe('totals', () => {
  it('adds money in and money out, without transfers', () => {
    expect(listTotals(rows)).toEqual({ income: 2300, expense: 84.12 + 17.99 + 40 });
  });

  it('keeps to the month asked for', () => {
    const totals = monthTotals(rows, new Date(2026, 11, 20));
    expect(totals.income).toBe(2300);
    expect(totals.spent).toBeCloseTo(102.11);
  });
});

describe('reviewQueue', () => {
  it('holds only guessed, unconfirmed categories', () => {
    const queue = reviewQueue([
      ...rows,
      { id: 'f', type: 'expense', amount: 5, date: '2026-12-21', match_confidence: 'ai' },
      { id: 'g', type: 'expense', amount: 5, date: '2026-12-22', match_confidence: 'ai', user_verified: true },
      { id: 'h', type: 'expense', amount: 5, date: '2026-12-23', match_confidence: 'exact' },
    ]);
    expect(queue.map((r) => r.id)).toEqual(['f', 'b']);
  });
});

describe('toCsv', () => {
  const csv = toCsv(rows);
  const lines = csv.trim().split('\r\n');

  it('has a header and one line per row', () => {
    expect(lines[0]).toBe('Date,Description,Category,Type,Amount,Source');
    expect(lines).toHaveLength(rows.length + 1);
  });

  it('writes signed plain amounts and local days', () => {
    expect(lines[3]).toBe('2026-12-17,Payroll,Salary,income,2300.00,Entered by hand');
    expect(lines[2]).toBe('2026-12-20,,,expense,-17.99,Bank');
  });

  it('quotes commas and quotes', () => {
    expect(lines[5]).toBe('2026-11-30,"Old ""quoted"", row",Fun,expense,-40.00,Entered by hand');
  });

  it('keeps a spreadsheet from reading a note as a formula', () => {
    expect(toCsv([{ id: 'z', type: 'expense', amount: 1, date: '2026-12-01', note: '=SUM(A1)' }])).toContain("'=SUM(A1)");
  });

  it('adds who when asked', () => {
    const withWho = toCsv(rows.slice(0, 1), (tx) => (tx.user_id === 'u1' ? 'Sam' : null)).trim().split('\r\n');
    expect(withWho[0].endsWith(',Who')).toBe(true);
    expect(withWho[1].endsWith(',Sam')).toBe(true);
  });
});

describe('what a new transaction changes', () => {
  const budgets = [
    { id: 'b1', name: 'Dining out', type: 'expense', budgeted: 400, spent: 368, category_id: 'dine' },
    { id: 'b2', name: 'Home', type: 'expense', budgeted: 1000, spent: 100, categories: [{ id: 'home', name: 'Home', subcategories: [{ id: 'rent', name: 'Rent' }] }] },
    { id: 'b3', name: 'Salary', type: 'income', budgeted: 5000, spent: 0, category_id: 'pay' },
  ];

  it('finds the budget a category counts against, through a parent too', () => {
    expect(budgetForCategory(budgets, 'dine')?.id).toBe('b1');
    expect(budgetForCategory(budgets, 'rent')?.id).toBe('b2');
    expect(budgetForCategory(budgets, 'pay')).toBeNull();
    expect(budgetForCategory(budgets, 'none')).toBeNull();
    expect(budgetForCategory(null, 'dine')).toBeNull();
  });

  it('says when an entry takes a budget over', () => {
    const effect = budgetEffect(budgets[0], 42);
    expect(effect).toMatchObject({ before: 368, after: 410, left: -10, state: 'over', afterPct: 100 });
    expect(effect.beforePct).toBeCloseTo(92);
  });

  it('says close from 90% and ok below', () => {
    expect(budgetEffect(budgets[1], 800).state).toBe('close');
    expect(budgetEffect(budgets[1], 50).state).toBe('ok');
    expect(budgetEffect(budgets[1], 50).left).toBe(850);
  });

  it('spots an imported transaction of the same amount within three days', () => {
    const entry = { type: 'expense', amount: 84.12, date: new Date(2026, 11, 21) };
    expect(findLikelyDuplicate(rows, entry)?.id).toBe('a');
    expect(findLikelyDuplicate(rows, { ...entry, date: new Date(2026, 11, 27) })).toBeNull();
    expect(findLikelyDuplicate(rows, { ...entry, type: 'income' })).toBeNull();
    // Typed-in rows are not "already imported".
    expect(findLikelyDuplicate(rows, { type: 'expense', amount: 40, date: new Date(2026, 10, 30) })).toBeNull();
  });
});

describe('parseAmount', () => {
  it('accepts plain amounts with up to two decimals', () => {
    expect(parseAmount('42')).toBe(42);
    expect(parseAmount('42.5')).toBe(42.5);
    expect(parseAmount('$1,240.50')).toBe(1240.5);
    expect(parseAmount('.5')).toBe(0.5);
  });

  it('rejects empty, zero and malformed input', () => {
    for (const bad of ['', '.', '0', '0.00', '1.234', '1.2.3', 'abc', '-5']) expect(parseAmount(bad)).toBeNull();
  });
});

describe('budgetForCategory by name', () => {
  const starter = { id: 'b1', name: 'Groceries', type: 'expense', budgeted: 600, spent: 0 };

  it('matches a budget with no category to the category of the same name, with that category\'s spending', () => {
    expect(budgetForCategory([starter], 'c1', 'groceries', { c1: 345 })).toEqual({ ...starter, spent: 345 });
  });

  it('does not match a different name', () => {
    expect(budgetForCategory([starter], 'c2', 'Dining', { c2: 10 })).toBeNull();
  });
});
