// components/web/goalsModel.ts
//
// The sums behind the web Goals page: whether a savings goal will arrive by its date and what
// monthly amount would fix it, the steps of the household's path, and when the debts are paid.
import { localDate } from './format';

export type SavingsGoal = {
  id: string;
  user_id?: string | null;
  household_id?: string | null;
  name: string;
  target_amount: number;
  current_amount: number;
  target_date?: string | null;
  priority?: number;
  is_shared?: boolean;
  linked_balance_id?: string | null;
  linked_account_name?: string;
  /** Dollars a month going to the goal from the household's active plans. */
  effective_monthly?: number;
};

export type Debt = {
  id: string;
  user_id?: string | null;
  name: string;
  balance: number;
  original_balance?: number;
  apr?: number;
  min_payment?: number;
  strategy?: string;
  is_shared?: boolean;
  debt_category?: string;
  liability_type?: string;
};

export type FrameworkLevel = {
  level: number;
  level_name?: string;
  criteria?: { name: string; met: boolean; detail?: string }[] | null;
  completed_pct?: number;
  next_steps?: string[] | null;
};

// ─── Savings goals ──────────────────────────────────────────────

export type GoalPace = {
  /** `no_plan`: nothing set aside each month and no date to work one out from. */
  status: 'funded' | 'on_track' | 'behind' | 'no_plan';
  /** Share of the target saved, 0 to 100. */
  pct: number;
  remaining: number;
  monthly: number;
  /** Behind only: the monthly amount that reaches the target by its date. */
  neededMonthly: number | null;
  /** When the goal is reached at the current monthly amount. */
  arrival: Date | null;
  /** Behind only: whole months between the target date and the arrival. */
  monthsLate: number | null;
  /** Behind only: the target date has already gone by. */
  pastDue: boolean;
};

const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();

/** Whole monthly contributions that fit between now and a date; at least one for a date still ahead. */
export function monthsUntil(target: Date, now: Date): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (target.getTime() <= start) return 0;
  const months = monthIndex(target) - monthIndex(now) - (target.getDate() < now.getDate() ? 1 : 0);
  return Math.max(1, months);
}

/** A monthly amount rounded up to the next $5, so the suggestion never falls short. */
export function roundUpMonthly(amount: number): number {
  return Math.ceil(Math.round(amount * 100) / 100 / 5) * 5;
}

export function goalPace(goal: SavingsGoal, now: Date = new Date()): GoalPace {
  const target = Math.max(0, goal.target_amount || 0);
  const saved = Math.max(0, goal.current_amount || 0);
  const remaining = Math.max(0, target - saved);
  const monthly = goal.effective_monthly && goal.effective_monthly > 0 ? goal.effective_monthly : 0;
  const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
  const base = { pct, remaining, monthly, neededMonthly: null, arrival: null, monthsLate: null, pastDue: false };

  if (target > 0 && remaining === 0) return { ...base, status: 'funded' };

  const monthsToGo = monthly > 0 ? Math.ceil(remaining / monthly) : null;
  const arrival = monthsToGo != null ? new Date(now.getFullYear(), now.getMonth() + monthsToGo, 1) : null;
  const due = localDate(goal.target_date);
  if (!due) return { ...base, arrival, status: monthly > 0 ? 'on_track' : 'no_plan' };

  const monthsLeft = monthsUntil(due, now);
  if (monthsLeft === 0) return { ...base, arrival, status: 'behind', pastDue: true };
  if (monthsToGo != null && monthsToGo <= monthsLeft) return { ...base, arrival, status: 'on_track' };

  return {
    ...base,
    arrival,
    status: 'behind',
    neededMonthly: roundUpMonthly(remaining / monthsLeft),
    monthsLate: monthsToGo != null ? monthsToGo - monthsLeft : null,
  };
}

/** An amount typed into "Add money", or null if it is not a usable amount. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= 10_000_000 ? n : null;
}

// ─── The path ───────────────────────────────────────────────────

/** The levels the API assesses, in order. It names only the current one, so the rest are kept here. */
export const PATH_STEPS = ['Foundation', 'Attack debt', 'Build security', 'Grow wealth', 'Dream big'];

export type PathStep = { n: number; name: string; state: 'done' | 'current' | 'later'; pct: number };

export type Path = {
  steps: PathStep[];
  /** The step in progress; null once every step is done. */
  current: PathStep | null;
  /** The first thing still to do on the current step. */
  next: string | null;
  /** The whole strip in words, for screen readers. */
  alt: string;
};

const list = (items: number[]) =>
  items.length === 1 ? `${items[0]}` : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export function buildPath(level: FrameworkLevel): Path {
  const total = PATH_STEPS.length;
  const at = Math.min(total, Math.max(1, Math.round(level.level || 1)));
  const pct = Math.min(100, Math.max(0, Math.round(level.completed_pct || 0)));
  // The API stays on the last level once it is complete; that is the whole path done.
  const finished = at === total && pct === 100;

  const steps: PathStep[] = PATH_STEPS.map((name, i) => {
    const n = i + 1;
    const state = n < at || finished ? 'done' : n === at ? 'current' : 'later';
    return { n, name: n === at && level.level_name ? sentenceCase(level.level_name) : name, state, pct: state === 'done' ? 100 : state === 'current' ? pct : 0 };
  });
  const current = steps.find((s) => s.state === 'current') || null;
  const next = current ? (level.criteria || []).find((c) => !c.met)?.name || null : null;

  const done = steps.filter((s) => s.state === 'done').map((s) => s.n);
  const later = steps.filter((s) => s.state === 'later').map((s) => s.n);
  const parts: string[] = [];
  if (done.length) parts.push(`${done.length === 1 ? 'Step' : 'Steps'} ${list(done)} done`);
  if (current) parts.push(`step ${current.n}, ${current.name}, in progress at ${current.pct}%`);
  if (later.length) parts.push(`${later.length === 1 ? 'step' : 'steps'} ${list(later)} later`);
  const sentence = parts.join(', ');
  const alt = finished ? `All ${total} steps done.` : `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;

  return { steps, current, next, alt };
}

function sentenceCase(name: string): string {
  const lower = name.trim().toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

// ─── Debts ──────────────────────────────────────────────────────

export type Strategy = 'avalanche' | 'snowball';

/** Debts still owed, in the order extra money goes to them. */
export function payoffOrder(debts: Debt[], strategy: Strategy): Debt[] {
  const owed = debts.filter((d) => (d.balance || 0) > 0);
  return owed.sort((a, b) =>
    strategy === 'avalanche'
      ? (b.apr || 0) - (a.apr || 0) || (a.balance || 0) - (b.balance || 0)
      : (a.balance || 0) - (b.balance || 0) || (b.apr || 0) - (a.apr || 0),
  );
}

/** Share of a debt paid off, 0 to 100. Zero when no opening balance above today's was recorded. */
export function paidPct(debt: Debt): number {
  const original = debt.original_balance || 0;
  const balance = Math.max(0, debt.balance || 0);
  if (original <= 0 || balance >= original) return 0;
  return Math.min(100, Math.round(((original - balance) / original) * 100));
}

export type Payoff = {
  /** Months until every debt is paid; null when the payments never clear them. */
  months: number | null;
  interest: number;
  /** Months until each debt is paid, by id; null when it is never cleared. */
  perDebt: Record<string, number | null>;
};

const MAX_MONTHS = 600;

/**
 * Month by month: interest, then every minimum, then the extra (plus the minimums of debts
 * already cleared) to the first debt in the order. The same sums as the payoff calculator.
 */
export function payoff(debts: Debt[], extra: number, strategy: Strategy): Payoff {
  const rows = payoffOrder(debts, strategy).map((d) => ({
    id: d.id,
    balance: d.balance,
    rate: (d.apr || 0) / 100 / 12,
    min: Math.max(0, d.min_payment || 0),
    paidIn: null as number | null,
  }));
  let interest = 0;
  let freed = 0;
  let month = 0;

  while (month < MAX_MONTHS && rows.some((r) => r.paidIn === null)) {
    month++;
    let pool = Math.max(0, extra) + freed;
    for (const r of rows) {
      if (r.paidIn !== null) continue;
      const charge = r.balance * r.rate;
      r.balance += charge;
      interest += charge;
    }
    for (const r of rows) {
      if (r.paidIn !== null) continue;
      const pay = Math.min(r.min, r.balance);
      r.balance -= pay;
      if (r.balance <= 0.01) {
        r.paidIn = month;
        // The whole minimum is free from next month; this month only the unused part of it.
        freed += r.min;
        pool += r.min - pay;
      }
    }
    for (const r of rows) {
      if (r.paidIn !== null || pool <= 0) continue;
      const pay = Math.min(pool, r.balance);
      r.balance -= pay;
      pool -= pay;
      if (r.balance <= 0.01) {
        r.paidIn = month;
        freed += r.min;
      }
    }
  }

  const cleared = rows.every((r) => r.paidIn !== null);
  return {
    months: cleared ? month : null,
    interest: Math.round(interest * 100) / 100,
    perDebt: Object.fromEntries(rows.map((r) => [r.id, r.paidIn])),
  };
}

/** The first of the month `months` from now. */
export function monthsFrom(now: Date, months: number): Date {
  return new Date(now.getFullYear(), now.getMonth() + months, 1);
}

/** "October 2027", or "Oct 2027" with `short`. */
export function monthYear(d: Date, short = false): string {
  return d.toLocaleDateString('en-US', { month: short ? 'short' : 'long', year: 'numeric' });
}
