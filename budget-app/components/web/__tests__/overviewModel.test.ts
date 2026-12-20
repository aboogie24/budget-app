import { billsStillDue, comingUp, daysLeftInMonth, leftToSpend, monthProgress, nextDueDate, nextIncomeDate } from '../overviewModel';

const now = new Date(2026, 11, 20, 18, 0); // Sunday, December 20

describe('leftToSpend', () => {
  it('takes spending, bills still due and goals off the income', () => {
    const l = leftToSpend({ income: 9200, spent: 5310, due: 1450, goals: 1200 }, now);
    expect(l.left).toBe(1240);
    expect(l.daysLeft).toBe(12);
    expect(Math.round(l.perDay)).toBe(103);
    expect(l.overBecause).toBeNull();
  });

  it('names the part that pushed the month over', () => {
    expect(leftToSpend({ income: 1000, spent: 1200, due: 0, goals: 0 }, now).overBecause).toBe('spent');
    expect(leftToSpend({ income: 1000, spent: 800, due: 300, goals: 0 }, now).overBecause).toBe('due');
    expect(leftToSpend({ income: 1000, spent: 800, due: 100, goals: 300 }, now).overBecause).toBe('goals');
  });

  it('gives nothing per day once the month is over', () => {
    const l = leftToSpend({ income: 100, spent: 300, due: 0, goals: 0 }, now);
    expect(l.left).toBe(-200);
    expect(l.perDay).toBe(0);
  });
});

describe('month helpers', () => {
  it('counts today among the days left', () => {
    expect(daysLeftInMonth(new Date(2026, 11, 31))).toBe(1);
    expect(daysLeftInMonth(new Date(2026, 1, 1))).toBe(28);
  });

  it('says how far through the month today is', () => {
    expect(monthProgress(now)).toBe(65);
  });
});

describe('bills', () => {
  const bills = [
    { id: 'a', name: 'Car insurance', amount_due: 186, due_day: 22 },
    { id: 'b', name: 'Rent', amount_due: 1112, due_day: 1 },
    { id: 'c', name: 'Phone', amount_due: 60, due_day: 21, paid_this_period: true },
  ];

  it('totals only what is unpaid', () => {
    expect(billsStillDue(bills)).toBe(1298);
  });

  it('rolls a passed due day into next month', () => {
    expect(nextDueDate(22, now)).toEqual(new Date(2026, 11, 22));
    expect(nextDueDate(1, now)).toEqual(new Date(2027, 0, 1));
    expect(nextDueDate(20, now)).toEqual(new Date(2026, 11, 20));
  });

  it('keeps a due day past the end of a short month inside it', () => {
    expect(nextDueDate(31, new Date(2026, 1, 10))).toEqual(new Date(2026, 1, 28));
  });

  it('lists unpaid bills and expected income in the next two weeks, soonest first', () => {
    const incomes = [{ id: 'p', name: 'Paycheck', amount: 2300, type: 'income', frequency: 'biweekly', start_date: '2026-12-10' }];
    const up = comingUp(bills, incomes, now);
    expect(up.map((u) => u.name)).toEqual(['Car insurance', 'Paycheck', 'Rent']);
    expect(up[1]).toMatchObject({ kind: 'income', date: new Date(2026, 11, 24) });
  });
});

describe('nextIncomeDate', () => {
  it('follows a monthly schedule', () => {
    expect(nextIncomeDate({ id: 'm', name: 'Pay', frequency: 'monthly', start_date: '2026-01-31' }, now)).toEqual(new Date(2026, 11, 31));
  });

  it('is unknown without a start date or a schedule it understands', () => {
    expect(nextIncomeDate({ id: 'x', name: 'Pay', frequency: 'monthly' }, now)).toBeNull();
    expect(nextIncomeDate({ id: 'y', name: 'Pay', frequency: 'once', start_date: '2026-01-31' }, now)).toBeNull();
  });
});
