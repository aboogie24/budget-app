// components/web/onboardingModel.ts
//
// How the wizard's six steps (app/onboarding/CoupleFlowWizard.tsx) map onto the five named
// stages of the web setup page, what the "Your overview is filling in" list shows, and the
// number the last step leads with. Pure functions, so they can be tested without a screen.
import type { StarterExpense } from '@/utils/onboarding';
import { leftToSpend, type LeftToSpend } from './overviewModel';

/** The wizard's own step numbers. The browser never shows WELCOME: the intro page covers it. */
export const STEP = { WELCOME: 0, JOIN: 1, HOUSEHOLD: 2, BUDGETS: 3, BANKS: 4, FINISH: 5 } as const;

export type StageKey = 'you' | 'partner' | 'budgets' | 'banks' | 'done';

/** The named progress stages, in the order the wizard really runs them. */
export const STAGES: { key: StageKey; label: string; step: number; estimate: string }[] = [
  { key: 'you', label: 'You', step: STEP.JOIN, estimate: 'about 1 minute' },
  { key: 'partner', label: 'Partner', step: STEP.HOUSEHOLD, estimate: 'about 1 minute' },
  { key: 'budgets', label: 'Budgets', step: STEP.BUDGETS, estimate: 'about 2 minutes' },
  { key: 'banks', label: 'Banks', step: STEP.BANKS, estimate: 'under a minute' },
  { key: 'done', label: 'Done', step: STEP.FINISH, estimate: 'all done' },
];

/** Which stage a wizard step belongs to (0 to 4). Welcome and join-or-start are both "You". */
export function stageIndex(step: number): number {
  if (step <= STEP.JOIN) return 0;
  return Math.min(step - 1, STAGES.length - 1);
}

/** The wizard step for `/onboarding?step=budgets`, so other pages can link to one stage. */
export function stepFromParam(param: string | string[] | undefined): number {
  const key = (Array.isArray(param) ? param[0] : param)?.toLowerCase();
  return STAGES.find((s) => s.key === key)?.step ?? STEP.JOIN;
}

export type ChecklistStatus = 'done' | 'now' | 'later' | 'todo';
export type ChecklistItem = { key: string; name: string; sub: string; status: ChecklistStatus };

export type ChecklistInput = {
  step: number;
  hhReady: boolean;
  joinedViaInvite: boolean;
  invitePending: boolean;
  budgetsCreated: boolean;
  incomeCreated: boolean;
};

/**
 * What setup has unlocked so far. An item is done only when the thing exists (a household,
 * an invite, budgets, an income); a step that was passed without doing it reads "later".
 */
export function checklist(p: ChecklistInput): ChecklistItem[] {
  const stage = stageIndex(p.step);
  const at = (i: number, done: boolean): ChecklistStatus => (done ? 'done' : stage === i ? 'now' : stage > i ? 'later' : 'todo');
  const shared = p.joinedViaInvite || p.invitePending;
  const sharedStatus = at(1, shared);
  const budgetStatus = at(2, p.budgetsCreated);
  const bankStatus = at(3, false);
  const leftStatus: ChecklistStatus = p.incomeCreated ? 'done' : stage === 4 ? 'now' : 'todo';
  return [
    { key: 'household', name: 'Your household', sub: 'Who is in, who sees what', status: at(0, p.hhReady) },
    {
      key: 'shared',
      name: 'Shared view',
      sub: p.joinedViaInvite
        ? 'You joined your partner'
        : p.invitePending
          ? 'Invite sent, waiting for your partner'
          : sharedStatus === 'later'
            ? 'Invite a partner later from Settings'
            : 'One picture for both of you',
      status: sharedStatus,
    },
    {
      key: 'budgets',
      name: 'Budgets',
      sub: budgetStatus === 'later' ? 'Skipped for now. Add them from Budgets' : 'How the month is going',
      status: budgetStatus,
    },
    {
      key: 'banks',
      name: 'Balances and transactions',
      sub: bankStatus === 'later' ? 'Link a bank from Accounts' : 'Imported once a bank is linked',
      status: bankStatus,
    },
    {
      key: 'left',
      name: 'Left to spend',
      sub: p.incomeCreated ? 'The one number' : stage === 4 ? 'Needs your income' : 'The one number',
      status: leftStatus,
    },
  ];
}

/** Digits and one decimal point from what was typed in an amount box. */
export function parseAmount(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Total of the starter budgets that are switched on. */
export function budgetedTotal(expenses: StarterExpense[]): { total: number; count: number } {
  const on = expenses.filter((e) => e.on && e.name.trim() && e.amount > 0);
  return { total: on.reduce((sum, e) => sum + e.amount, 0), count: on.length };
}

export type FinishNumber = {
  /** False when no income was saved: there is no honest number to show yet. */
  known: boolean;
  parts: LeftToSpend;
  budgeted: number;
  budgetCount: number;
};

/**
 * "Left to spend this month" from what was entered in setup. Nothing has been spent, no bill
 * is due and no goal exists yet, so it starts as the income that was saved with the budgets.
 */
export function finishNumber(p: { income: string; incomeCreated: boolean; budgetsCreated: boolean; expenses: StarterExpense[] }, now: Date): FinishNumber {
  const income = p.incomeCreated ? parseAmount(p.income) : 0;
  const b = p.budgetsCreated ? budgetedTotal(p.expenses) : { total: 0, count: 0 };
  return { known: income > 0, parts: leftToSpend({ income, spent: 0, due: 0, goals: 0 }, now), budgeted: b.total, budgetCount: b.count };
}
