import { budgetedTotal, checklist, finishNumber, parseAmount, stageIndex, stepFromParam, STAGES, STEP } from '../onboardingModel';

const base = { step: STEP.JOIN as number, hhReady: false, joinedViaInvite: false, invitePending: false, budgetsCreated: false, incomeCreated: false };
const expenses = [
  { id: 'a', name: 'Groceries', amount: 600, on: true },
  { id: 'b', name: 'Dining out', amount: 250, on: false },
  { id: 'c', name: 'Transport', amount: 200, on: true },
  { id: 'd', name: 'Fun', amount: 0, on: true },
];

describe('stages', () => {
  it('maps the six wizard steps onto five named stages', () => {
    expect([0, 1, 2, 3, 4, 5].map(stageIndex)).toEqual([0, 0, 1, 2, 3, 4]);
    expect(STAGES.map((s) => s.label)).toEqual(['You', 'Partner', 'Budgets', 'Banks', 'Done']);
  });

  it('opens on the step named in the link, or the first one', () => {
    expect(stepFromParam('budgets')).toBe(STEP.BUDGETS);
    expect(stepFromParam(['Banks'])).toBe(STEP.BANKS);
    expect(stepFromParam(undefined)).toBe(STEP.JOIN);
    expect(stepFromParam('nonsense')).toBe(STEP.JOIN);
  });
});

describe('checklist', () => {
  const status = (p: Partial<typeof base>) => checklist({ ...base, ...p }).map((i) => i.status);

  it('starts with the household as the current item', () => {
    expect(status({})).toEqual(['now', 'todo', 'todo', 'todo', 'todo']);
  });

  it('ticks only what really exists', () => {
    expect(status({ step: STEP.BANKS, hhReady: true, invitePending: true, budgetsCreated: true, incomeCreated: true })).toEqual(['done', 'done', 'done', 'now', 'done']);
  });

  it('marks skipped steps as later, not done', () => {
    const items = checklist({ ...base, step: STEP.FINISH, hhReady: true });
    expect(items.map((i) => i.status)).toEqual(['done', 'later', 'later', 'later', 'now']);
    expect(items[2].sub).toMatch(/Skipped/);
    expect(items[4].sub).toBe('Needs your income');
  });
});

describe('amounts', () => {
  it('reads typed amounts', () => {
    expect(parseAmount('$1,800')).toBe(1800);
    expect(parseAmount('72.50')).toBe(72.5);
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('abc')).toBe(0);
  });

  it('adds up the budgets that are on and have an amount', () => {
    expect(budgetedTotal(expenses)).toEqual({ total: 800, count: 2 });
  });
});

describe('finishNumber', () => {
  const now = new Date(2026, 0, 12);

  it('is the saved income while nothing is spent, due or set aside', () => {
    const n = finishNumber({ income: '7200', incomeCreated: true, budgetsCreated: true, expenses }, now);
    expect(n.known).toBe(true);
    expect(n.parts.left).toBe(7200);
    expect(n.budgeted).toBe(800);
    expect(n.budgetCount).toBe(2);
  });

  it('is unknown when income was typed but budgets were skipped', () => {
    const n = finishNumber({ income: '7200', incomeCreated: false, budgetsCreated: false, expenses }, now);
    expect(n.known).toBe(false);
    expect(n.budgeted).toBe(0);
  });
});
