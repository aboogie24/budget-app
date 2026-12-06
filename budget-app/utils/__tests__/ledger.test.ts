import { cashFlowByMonth, monthTotals, netWorth } from '../ledger';
import { isWideWeb } from '../webLayout';

jest.mock('react-native', () => ({ Platform: { OS: 'web' }, useWindowDimensions: () => ({ width: 1200 }) }));

const now = new Date(2026, 5, 15); // 15 June 2026, local time
const at = (y: number, m: number, d: number) => new Date(y, m, d, 12).toISOString();

describe('monthTotals', () => {
  it('adds income and spending for the month only', () => {
    const totals = monthTotals(
      [
        { type: 'income', amount: 3000, date: at(2026, 5, 1) },
        { type: 'expense', amount: 84.2, date: at(2026, 5, 3) },
        { type: 'expense', amount: 15.8, date: at(2026, 5, 30) },
        { type: 'expense', amount: 999, date: at(2026, 4, 31) },
        { type: 'income', amount: 999, date: at(2025, 5, 15) },
      ],
      now,
    );
    expect(totals.income).toBe(3000);
    expect(totals.spent).toBeCloseTo(100);
    expect(totals.saved).toBeCloseTo(2900);
  });

  it('counts a transfer as neither income nor spending', () => {
    expect(monthTotals([{ type: 'transfer', amount: 500, date: at(2026, 5, 2) }], now)).toEqual({
      income: 0,
      spent: 0,
      saved: 0,
    });
  });

  it('treats a negative expense amount as money spent, and ignores bad rows', () => {
    const totals = monthTotals(
      [
        { type: 'expense', amount: -20, date: at(2026, 5, 2) },
        { type: 'expense', amount: '5.50', date: at(2026, 5, 2) },
        { type: 'expense', amount: null, date: at(2026, 5, 2) },
        { type: 'expense', amount: 7, date: 'not a date' },
        { type: 'expense', amount: 7 },
      ],
      now,
    );
    expect(totals.spent).toBeCloseTo(25.5);
  });

  it('shows spending more than income as a negative saved amount', () => {
    expect(monthTotals([{ type: 'expense', amount: 40, date: at(2026, 5, 2) }], now).saved).toBe(-40);
  });
});

describe('cashFlowByMonth', () => {
  it('returns the last months oldest first, ending with this month', () => {
    const flow = cashFlowByMonth(
      [
        { type: 'income', amount: 100, date: at(2026, 5, 2) },
        { type: 'expense', amount: 30, date: at(2026, 3, 9) },
      ],
      3,
      now,
    );
    expect(flow.map((m) => m.label)).toEqual(['Apr', 'May', 'Jun']);
    expect(flow.map((m) => m.spent)).toEqual([30, 0, 0]);
    expect(flow.map((m) => m.income)).toEqual([0, 0, 100]);
  });

  it('crosses a year boundary', () => {
    const flow = cashFlowByMonth([], 3, new Date(2026, 0, 10));
    expect(flow.map((m) => m.label)).toEqual(['Nov', 'Dec', 'Jan']);
    expect(flow[0].month.getFullYear()).toBe(2025);
  });
});

describe('netWorth', () => {
  it('subtracts cards and loans from what is owned', () => {
    expect(
      netWorth([
        { type: 'depository', current_balance: 4210 },
        { type: 'investment', current_balance: 12800 },
        { type: 'credit', current_balance: 930 },
        { type: 'loan', current_balance: 1000 },
        { type: 'depository', current_balance: null },
      ]),
    ).toBe(15080);
  });

  it('is zero with no accounts', () => {
    expect(netWorth([])).toBe(0);
  });
});

describe('isWideWeb', () => {
  it('is only true in a wide browser window', () => {
    expect(isWideWeb('web', 1200)).toBe(true);
    expect(isWideWeb('web', 900)).toBe(true);
    expect(isWideWeb('web', 899)).toBe(false);
    expect(isWideWeb('ios', 1200)).toBe(false);
    expect(isWideWeb('android', 1200)).toBe(false);
  });
});
