import { goalDateLabel, parseSaved, savingsTotals } from '../WebSavings';

jest.mock('@/utils/apiClient', () => ({ api: {} }));
jest.mock('@/utils/api', () => ({ fetchAccountBalances: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

describe('savings goals page sums', () => {
  it('adds up what is saved, what is left and the monthly amount', () => {
    const totals = savingsTotals([
      { id: 'a', name: 'Emergency fund', target_amount: 3000, current_amount: 3051 },
      { id: 'b', name: 'Trip', target_amount: 8000, current_amount: 500, effective_monthly: 200 },
    ]);
    // A goal past its target leaves nothing to save; it does not offset another goal.
    expect(totals).toEqual({ saved: 3551, toGo: 7500, monthly: 200 });
  });

  it('reads the goal date as a calendar day', () => {
    expect(goalDateLabel('2027-02-28')).toBe('Feb 28, 2027');
    expect(goalDateLabel('')).toBe('No date');
  });

  it('takes zero as a saved amount but not text', () => {
    expect(parseSaved('0')).toBe(0);
    expect(parseSaved('$1,500.50')).toBe(1500.5);
    expect(parseSaved('lots')).toBeNull();
  });
});
