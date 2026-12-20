import { buildPath, goalPace, monthsUntil, paidPct, parseAmount, payoff, payoffOrder, roundUpMonthly } from '../goalsModel';

const now = new Date(2026, 11, 20); // Dec 20, 2026

const goal = (over: object) => ({ id: 'g', name: 'Trip', target_amount: 6000, current_amount: 3200, ...over });

describe('goalPace', () => {
  it('is funded once the target is saved', () => {
    expect(goalPace(goal({ current_amount: 6000, target_date: '2027-09-01' }), now).status).toBe('funded');
  });

  it('is on track when the monthly amount arrives by the date', () => {
    const pace = goalPace(goal({ target_date: '2027-09-20', effective_monthly: 350 }), now);
    expect(pace.status).toBe('on_track');
    expect(pace.pct).toBe(53);
    expect(pace.arrival).toEqual(new Date(2027, 7, 1)); // 8 months of $350 covers $2,800
  });

  it('is behind when it arrives late, and says what monthly amount closes the gap', () => {
    const pace = goalPace(goal({ target_date: '2027-08-20', effective_monthly: 300 }), now);
    expect(pace.status).toBe('behind');
    expect(pace.neededMonthly).toBe(350); // $2,800 over 8 months
    expect(pace.monthsLate).toBe(2); // 10 months at $300
    expect(pace.pastDue).toBe(false);
  });

  it('is behind with a date and nothing set aside', () => {
    const pace = goalPace(goal({ target_date: '2027-08-20' }), now);
    expect(pace.status).toBe('behind');
    expect(pace.neededMonthly).toBe(350);
    expect(pace.arrival).toBeNull();
    expect(pace.monthsLate).toBeNull();
  });

  it('is behind with no fix amount once the date has passed', () => {
    const pace = goalPace(goal({ target_date: '2026-11-30', effective_monthly: 300 }), now);
    expect(pace.status).toBe('behind');
    expect(pace.pastDue).toBe(true);
    expect(pace.neededMonthly).toBeNull();
  });

  it('with no date, follows the monthly amount, or has no plan', () => {
    expect(goalPace(goal({ effective_monthly: 100 }), now).status).toBe('on_track');
    expect(goalPace(goal({ target_date: '' }), now).status).toBe('no_plan');
  });
});

describe('monthsUntil and roundUpMonthly', () => {
  it('counts whole months, at least one for a date still ahead', () => {
    expect(monthsUntil(new Date(2027, 8, 15), now)).toBe(8);
    expect(monthsUntil(new Date(2027, 8, 20), now)).toBe(9);
    expect(monthsUntil(new Date(2026, 11, 28), now)).toBe(1);
    expect(monthsUntil(new Date(2026, 11, 20), now)).toBe(0);
  });

  it('rounds a monthly amount up to the next $5', () => {
    expect(roundUpMonthly(350)).toBe(350);
    expect(roundUpMonthly(311.12)).toBe(315);
  });
});

describe('parseAmount', () => {
  it('accepts money and refuses the rest', () => {
    expect(parseAmount('$1,250.50')).toBe(1250.5);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('-20')).toBeNull();
    expect(parseAmount('ten')).toBeNull();
  });
});

describe('buildPath', () => {
  it('marks steps done, in progress and later, and says so in words', () => {
    const path = buildPath({
      level: 3,
      level_name: 'Build Security',
      completed_pct: 50,
      criteria: [
        { name: 'Save one month of expenses', met: true },
        { name: 'Save three months of expenses', met: false },
      ],
    });
    expect(path.steps.map((s) => s.state)).toEqual(['done', 'done', 'current', 'later', 'later']);
    expect(path.current?.name).toBe('Build security');
    expect(path.next).toBe('Save three months of expenses');
    expect(path.alt).toBe('Steps 1 and 2 done, step 3, Build security, in progress at 50%, steps 4 and 5 later.');
  });

  it('starts at step 1 and finishes when the last step is complete', () => {
    expect(buildPath({ level: 1, completed_pct: 25 }).alt).toBe('Step 1, Foundation, in progress at 25%, steps 2, 3, 4 and 5 later.');
    const done = buildPath({ level: 5, completed_pct: 100 });
    expect(done.current).toBeNull();
    expect(done.alt).toBe('All 5 steps done.');
  });
});

describe('debts', () => {
  const debts = [
    { id: 'car', name: 'Car loan', balance: 6000, original_balance: 12000, apr: 6, min_payment: 300 },
    { id: 'card', name: 'Card', balance: 1000, original_balance: 1000, apr: 24, min_payment: 50 },
    { id: 'gone', name: 'Old loan', balance: 0, original_balance: 500, apr: 5, min_payment: 0 },
  ];

  it('orders by highest interest or smallest balance, leaving out what is paid', () => {
    expect(payoffOrder(debts, 'avalanche').map((d) => d.id)).toEqual(['card', 'car']);
    expect(payoffOrder([{ ...debts[0], balance: 500 }, debts[1]], 'snowball').map((d) => d.id)).toEqual(['car', 'card']);
  });

  it('gives the share paid off from the opening balance', () => {
    expect(paidPct(debts[0])).toBe(50);
    expect(paidPct(debts[1])).toBe(0);
  });

  it('pays off sooner and with less interest when extra is added', () => {
    const base = payoff(debts, 0, 'avalanche');
    const faster = payoff(debts, 200, 'avalanche');
    expect(base.months).not.toBeNull();
    expect(faster.months!).toBeLessThan(base.months!);
    expect(faster.interest).toBeLessThan(base.interest);
    expect(faster.perDebt.card!).toBeLessThan(base.perDebt.card!);
  });

  it('clears one interest-free debt in balance over payment months', () => {
    const plan = payoff([{ id: 'a', name: 'A', balance: 1000, apr: 0, min_payment: 250 }], 0, 'avalanche');
    expect(plan.months).toBe(4);
    expect(plan.interest).toBe(0);
  });

  it('has no end date when the payments never clear the debt', () => {
    const plan = payoff([{ id: 'a', name: 'A', balance: 1000, apr: 20, min_payment: 0 }], 0, 'avalanche');
    expect(plan.months).toBeNull();
    expect(plan.perDebt.a).toBeNull();
  });
});
