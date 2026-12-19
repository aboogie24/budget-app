import { budgetSaveErrorMessage, parseBudgetAmount } from '../budgetAmount';

describe('parseBudgetAmount', () => {
  it('reads plain and decorated amounts', () => {
    expect(parseBudgetAmount('600')).toBe(600);
    expect(parseBudgetAmount(' 85.5 ')).toBe(85.5);
    expect(parseBudgetAmount('$1,200')).toBe(1200);
    expect(parseBudgetAmount('1 200.50')).toBe(1200.5);
    expect(parseBudgetAmount('.75')).toBe(0.75);
    expect(parseBudgetAmount('12.')).toBe(12);
  });

  it('rounds to cents', () => {
    expect(parseBudgetAmount('10.999')).toBe(11);
  });

  it('refuses zero, negatives, blanks and things that are not amounts', () => {
    for (const text of ['0', '0.00', '-5', '', '   ', 'abc', '12abc', '1.2.3', '.']) {
      expect(parseBudgetAmount(text)).toBeNull();
    }
  });
});

describe('budgetSaveErrorMessage', () => {
  it("shows the server's reason when it refused the request", () => {
    const reason = 'You already have a budget for this category. Edit the existing one instead.';
    expect(budgetSaveErrorMessage({ status: 400, message: reason })).toBe(reason);
    expect(budgetSaveErrorMessage({ status: 403, message: 'Forbidden' })).toBe('Forbidden');
  });

  it('stays general for server faults, lost sessions, network errors and empty reasons', () => {
    const general = 'Failed to save budget. Please try again.';
    expect(budgetSaveErrorMessage({ status: 500, message: 'Failed to create budget' })).toBe(general);
    expect(budgetSaveErrorMessage({ status: 401, message: 'Session expired' })).toBe(general);
    expect(budgetSaveErrorMessage({ status: 404, message: 'Request failed: 404' })).toBe(general);
    expect(budgetSaveErrorMessage(new TypeError('Network request failed'))).toBe(general);
    expect(budgetSaveErrorMessage(null)).toBe(general);
  });
});
