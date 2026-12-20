import {
  agendaGroups,
  amountText,
  billDates,
  billErrors,
  between,
  buildItems,
  currentPeriod,
  dayKey,
  dayLabel,
  monthGrid,
  monthlyEquivalent,
  parseDay,
  statusOf,
  totals,
  weekdayDate,
  type Bill,
  type Payment,
  type Tx,
} from '../billsModel';

const now = new Date(2026, 11, 20, 18, 0); // Sunday, December 20
const dec1 = new Date(2026, 11, 1);
const dec31 = new Date(2026, 11, 31);
const jan31 = new Date(2027, 0, 31);

const bill = (over: Partial<Bill>): Bill => ({ id: 'b', name: 'Bill', amount_due: 100, due_day: 10, frequency: 'monthly', ...over });

describe('dates', () => {
  it('reads an API date as that calendar day', () => {
    expect(dayKey(parseDay('2026-12-05T00:00:00Z')!)).toBe('2026-12-05');
    expect(parseDay('')).toBeNull();
  });

  it('writes the weekday with the date', () => {
    expect(weekdayDate(new Date(2026, 11, 22))).toBe('Tue, Dec 22');
  });

  it('covers a month with whole weeks', () => {
    const grid = monthGrid(2026, 11);
    expect(grid.length % 7).toBe(0);
    expect(dayKey(grid[0])).toBe('2026-11-29');
    expect(dayKey(grid[grid.length - 1])).toBe('2027-01-02');
  });
});

describe('billDates', () => {
  it('puts a monthly bill on its due day, or the last day of a shorter month', () => {
    expect(billDates(bill({ due_day: 31 }), new Date(2027, 1, 1), new Date(2027, 1, 28)).map(dayKey)).toEqual(['2027-02-28']);
    expect(billDates(bill({ due_day: 1 }), dec1, jan31).map(dayKey)).toEqual(['2026-12-01', '2027-01-01']);
  });

  it('repeats a weekly bill through the whole month', () => {
    expect(billDates(bill({ due_day: 22, frequency: 'weekly' }), dec1, dec31).map(dayKey)).toEqual(['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  });

  it('has no dates without a due day', () => {
    expect(billDates(bill({ due_day: 0 }), dec1, dec31)).toEqual([]);
  });
});

describe('currentPeriod', () => {
  it('is the calendar month for a monthly bill and Monday to Sunday for a weekly one', () => {
    expect(currentPeriod(bill({}), now).map(dayKey)).toEqual(['2026-12-01', '2026-12-31']);
    expect(currentPeriod(bill({ frequency: 'weekly' }), now).map(dayKey)).toEqual(['2026-12-14', '2026-12-20']);
  });
});

describe('buildItems', () => {
  const bills = [
    bill({ id: 'rent', name: 'Rent', amount_due: 1112, due_day: 1, paid_this_period: true, status: 'paid' }),
    bill({ id: 'water', name: 'Water', amount_due: 60, due_day: 18 }),
    bill({ id: 'phone', name: 'Phone', amount_due: 95, due_day: 15, status: 'overdue' }),
    bill({ id: 'car', name: 'Car insurance', amount_due: 186, due_day: 22, is_autopay: true }),
  ];
  const transactions: Tx[] = [
    { id: 't-water', type: 'expense', amount: 58, date: '2026-12-17T00:00:00Z', note: 'Water payment', source: 'bill' },
    { id: 'pay', type: 'income', amount: 2300, date: '2026-12-03T00:00:00Z', note: 'Paycheck', frequency: 'biweekly', source: 'manual' },
    { id: 'pay-2', type: 'income', amount: 2300, date: '2026-12-17T00:00:00Z', note: 'Paycheck', frequency: 'biweekly', source: 'recurring' },
    { id: 'move', type: 'transfer', amount: 500, date: '2026-12-10T00:00:00Z' },
  ];
  const payments: Payment[] = [{ bill_id: 'water', period_start: '2026-12-01', period_end: '2026-12-31', transaction_id: 't-water' }];
  const items = buildItems({ bills, transactions, payments }, dec1, jan31, now);
  const find = (key: string) => items.find((i) => i.key === key);

  it('shows a paid bill once, with the real amount on the day it was paid', () => {
    const water = items.filter((i) => i.bill?.id === 'water' && i.date <= dec31);
    expect(water).toHaveLength(1);
    expect(water[0]).toMatchObject({ kind: 'paid', amount: 58 });
    expect(dayKey(water[0].date)).toBe('2026-12-17');
    // The payment's own transaction is not listed beside it.
    expect(items.some((i) => i.key === 'tx-t-water')).toBe(false);
  });

  it('falls back on the bill list for the open period, and leaves next month due', () => {
    expect(find('bill-rent-2026-12-01')).toMatchObject({ kind: 'paid', amount: 1112 });
    expect(find('bill-rent-2027-01-01')).toMatchObject({ kind: 'due', payable: false, overdue: false });
  });

  it('marks what is overdue and what can be marked paid', () => {
    expect(find('bill-phone-2026-12-15')).toMatchObject({ kind: 'due', overdue: true, payable: true });
    expect(find('bill-car-2026-12-22')).toMatchObject({ kind: 'due', overdue: false, payable: true });
  });

  it('keeps paid and still due as separate totals', () => {
    const sum = totals(between(items, dec1, dec31));
    expect(sum.paid).toEqual({ total: 1170, count: 2 });
    expect(sum.due).toEqual({ total: 281, count: 2 });
  });

  it('lists income that came in, expects the later dates of a repeating entry, and leaves transfers out', () => {
    const income = between(items, dec1, dec31).filter((i) => i.kind === 'in' || i.kind === 'expected');
    expect(income.map((i) => `${dayKey(i.date)} ${i.kind}`)).toEqual(['2026-12-03 in', '2026-12-17 in', '2026-12-31 expected']);
    expect(amountText(income[2])).toBe('~+$2,300.00');
    expect(amountText(income[2], true)).toBe('~+$2,300');
  });

  it('calls a past month with no payment "no payment recorded", not overdue', () => {
    const november = buildItems({ bills: [bills[2]], transactions: [], payments: [] }, new Date(2026, 10, 1), new Date(2026, 10, 30), now);
    expect(november[0]).toMatchObject({ kind: 'due', lapsed: true, overdue: false, payable: false });
    expect(statusOf(november[0], now).text).toBe('No payment recorded');
  });

  it('says the state in words', () => {
    expect(statusOf(find('bill-phone-2026-12-15')!, now)).toEqual({ text: 'Overdue by 5 days', tone: 'neg' });
    expect(statusOf(find('bill-car-2026-12-22')!, now)).toEqual({ text: 'Due in 2 days', tone: 'warn' });
    expect(statusOf(find('bill-rent-2027-01-01')!, now).text).toBe('Due in 12 days');
    expect(statusOf(find('bill-car-2027-01-22')!, now)).toEqual({ text: 'Autopay on', tone: 'pos' });
  });

  it('labels a day with its date and what falls on it', () => {
    const on = (d: Date) => items.filter((i) => dayKey(i.date) === dayKey(d));
    expect(dayLabel(new Date(2026, 11, 22), on(new Date(2026, 11, 22)), now)).toBe('Tuesday, December 22: Car insurance, about $186.00, still due');
    expect(dayLabel(new Date(2026, 11, 17), on(new Date(2026, 11, 17)), now)).toBe('Thursday, December 17: Water, $58.00, paid; Paycheck, $2,300.00, came in');
    expect(dayLabel(now, [], now)).toBe('Today, Sunday, December 20: nothing due');
  });

  it('groups the agenda by what needs attention first', () => {
    const groups = agendaGroups(between(items, dec1, dec31), now);
    expect(groups.map((g) => g.key)).toEqual(['overdue', 'week', 'later', 'paid', 'in']);
    expect(groups[0].sum).toBe('~$95 out');
    expect(groups[2].label).toBe('Later');
    expect(groups[1].sum).toBe('~$186 out');
    expect(groups[2].sum).toBe('~$2,300 in');
    expect(agendaGroups(buildItems({ bills, transactions, payments }, new Date(2027, 0, 1), jan31, now), now)[0]).toMatchObject({ label: 'Coming up', sum: '~$1,453 out · ~$4,600 in' });
    expect(groups[3].sum).toBe('2 bills · $1,170');
    expect(groups[3].rows[0].name).toBe('Water');
  });
});

describe('billErrors', () => {
  it('accepts a complete bill', () => {
    expect(billErrors({ name: 'Rent', amount: '1,112.00', dueDay: '1' })).toEqual({});
  });

  it('names each field that is wrong', () => {
    expect(Object.keys(billErrors({ name: ' ', amount: '0', dueDay: '32' }))).toEqual(['name', 'amount', 'dueDay']);
  });
});

describe('monthlyEquivalent', () => {
  it('spreads a charge over the months it covers', () => {
    expect(monthlyEquivalent(120, 'yearly')).toBe(10);
    expect(monthlyEquivalent(30, 'quarterly')).toBe(10);
    expect(monthlyEquivalent(12, 'weekly')).toBe(52);
    expect(monthlyEquivalent(15, 'monthly')).toBe(15);
  });
});
