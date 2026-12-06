import { daysUntil, dueLabel, monthlyBillTotal, nextMonthlyDue, ordinal, parseDueDay } from '../bills';

const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

describe('monthlyBillTotal', () => {
  it('spreads each bill over an average month', () => {
    const total = monthlyBillTotal([
      { amount_due: 1850, frequency: 'monthly' },
      { amount_due: 120, frequency: 'yearly' },
      { amount_due: 90, frequency: 'quarterly' },
      { amount_due: 12, frequency: 'weekly' },
      { amount_due: 26, frequency: 'biweekly' },
    ]);
    expect(total).toBeCloseTo(1850 + 10 + 30 + 52 + (26 * 26) / 12);
  });

  it('treats a missing or unknown frequency as monthly, and a missing amount as nothing', () => {
    expect(monthlyBillTotal([{ amount_due: 70 }, { amount_due: 30, frequency: 'odd' }, { frequency: 'monthly' }])).toBe(100);
    expect(monthlyBillTotal([])).toBe(0);
  });
});

describe('nextMonthlyDue', () => {
  it('is this month when the day has not passed, today included', () => {
    expect(ymd(nextMonthlyDue(20, new Date(2026, 5, 15)))).toEqual([2026, 6, 20]);
    expect(ymd(nextMonthlyDue(15, new Date(2026, 5, 15, 23, 59)))).toEqual([2026, 6, 15]);
  });

  it('rolls to next month once the day has passed, across a year end', () => {
    expect(ymd(nextMonthlyDue(5, new Date(2026, 5, 15)))).toEqual([2026, 7, 5]);
    expect(ymd(nextMonthlyDue(5, new Date(2026, 11, 15)))).toEqual([2027, 1, 5]);
  });

  it('lands on the last day of a month too short for the due day', () => {
    expect(ymd(nextMonthlyDue(31, new Date(2026, 3, 10)))).toEqual([2026, 4, 30]);
    expect(ymd(nextMonthlyDue(31, new Date(2027, 1, 1)))).toEqual([2027, 2, 28]);
    expect(ymd(nextMonthlyDue(30, new Date(2028, 1, 1)))).toEqual([2028, 2, 29]);
  });
});

describe('daysUntil', () => {
  it('counts whole days, ignoring the time of day', () => {
    expect(daysUntil(new Date(2026, 5, 18), new Date(2026, 5, 15, 23, 0))).toBe(3);
    expect(daysUntil(new Date(2026, 5, 15), new Date(2026, 5, 15, 1, 0))).toBe(0);
  });
});

describe('ordinal', () => {
  it('writes day numbers', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 31].map(ordinal)).toEqual([
      '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '31st',
    ]);
  });
});

describe('dueLabel', () => {
  const now = new Date(2026, 5, 15);

  it('says how soon a monthly bill is due and flags the next three days', () => {
    expect(dueLabel({ due_day: 15, frequency: 'monthly' }, now)).toEqual({ text: 'The 15th · today', soon: true });
    expect(dueLabel({ due_day: 16, frequency: 'monthly' }, now)).toEqual({ text: 'The 16th · tomorrow', soon: true });
    expect(dueLabel({ due_day: 18 }, now)).toEqual({ text: 'The 18th · in 3 days', soon: true });
    expect(dueLabel({ due_day: 19 }, now).soon).toBe(false);
  });

  it('names the weekday of a weekly bill', () => {
    expect(dueLabel({ due_day: 1, frequency: 'weekly' }, now).text).toBe('Mondays');
    expect(dueLabel({ due_day: 7, frequency: 'weekly' }, now).text).toBe('Sundays');
  });

  it('gives the day for other frequencies without a countdown', () => {
    expect(dueLabel({ due_day: 3, frequency: 'yearly' }, now)).toEqual({ text: 'The 3rd', soon: false });
  });
});

describe('parseDueDay', () => {
  it('accepts 1 to 31 only', () => {
    expect(parseDueDay('1')).toBe(1);
    expect(parseDueDay(' 31 ')).toBe(31);
    for (const bad of ['', '0', '32', '5.5', 'x', '-1', '100']) expect(parseDueDay(bad)).toBeNull();
  });
});
