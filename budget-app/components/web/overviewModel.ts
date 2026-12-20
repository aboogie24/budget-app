// components/web/overviewModel.ts
//
// The sums behind the web Overview: "left to spend this month" and what is coming up.
// Pure functions, so they can be tested without a screen.

export type LeftToSpend = {
  income: number;
  spent: number;
  /** Bills not yet paid this period: an estimate until they post. */
  due: number;
  /** Money set aside for goals this month. */
  goals: number;
  /** income − spent − due − goals. Negative when the month is overcommitted. */
  left: number;
  /** `left` spread over the days that remain, today included; 0 when nothing is left. */
  perDay: number;
  daysLeft: number;
  /** Which part pushed the month over, when `left` is negative. */
  overBecause: 'spent' | 'due' | 'goals' | null;
};

/** Days left in the month, counting today. */
export function daysLeftInMonth(now: Date): number {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return last - now.getDate() + 1;
}

/** How far through the month today is, 0 to 100. */
export function monthProgress(now: Date): number {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.round((now.getDate() / last) * 100);
}

export function leftToSpend(parts: { income: number; spent: number; due: number; goals: number }, now: Date): LeftToSpend {
  const income = Math.max(0, parts.income || 0);
  const spent = Math.max(0, parts.spent || 0);
  const due = Math.max(0, parts.due || 0);
  const goals = Math.max(0, parts.goals || 0);
  const left = income - spent - due - goals;
  const daysLeft = daysLeftInMonth(now);
  let overBecause: LeftToSpend['overBecause'] = null;
  if (left < 0) {
    // The first part that, added in order, takes the total past the income.
    if (spent > income) overBecause = 'spent';
    else if (spent + due > income) overBecause = 'due';
    else overBecause = 'goals';
  }
  return { income, spent, due, goals, left, perDay: left > 0 ? left / daysLeft : 0, daysLeft, overBecause };
}

export type BillLike = {
  id: string;
  name: string;
  amount_due?: number;
  due_day?: number;
  frequency?: string;
  paid_this_period?: boolean;
  status?: string;
  user_id?: string | number | null;
};

/** The next date a bill with this due day falls on, from today on: this month, or next if the day has passed. */
export function nextDueDate(dueDay: number, now: Date): Date {
  const day = Math.max(1, Math.min(31, Math.trunc(dueDay) || 1));
  const inMonth = (y: number, m: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisMonth = inMonth(now.getFullYear(), now.getMonth());
  return thisMonth >= today ? thisMonth : inMonth(now.getFullYear(), now.getMonth() + 1);
}

/** The total of the bills not yet paid this period. */
export function billsStillDue(bills: BillLike[]): number {
  return bills.filter((b) => !b.paid_this_period && b.status !== 'paid').reduce((sum, b) => sum + (b.amount_due || 0), 0);
}

export type IncomeLike = { id: string; name: string; amount?: number; type?: string; frequency?: string; start_date?: string };

/** The next date a repeating income is expected, from today on; null when its schedule is not known. */
export function nextIncomeDate(income: IncomeLike, now: Date): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(income.start_date || '');
  if (!m) return null;
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const freq = (income.frequency || '').toLowerCase();
  if (freq === 'weekly' || freq === 'biweekly') {
    const step = freq === 'weekly' ? 7 : 14;
    if (start >= today) return start;
    const days = Math.round((today.getTime() - start.getTime()) / 86400000);
    const next = new Date(start);
    next.setDate(start.getDate() + Math.ceil(days / step) * step);
    return next;
  }
  if (freq === '1st-15th') {
    const candidates = [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth(), 15), new Date(now.getFullYear(), now.getMonth() + 1, 1)];
    return candidates.find((d) => d >= today) ?? null;
  }
  if (freq === 'monthly') return start >= today ? start : nextDueDate(start.getDate(), now);
  return null;
}

export type Upcoming = { key: string; date: Date; name: string; kind: 'bill' | 'income'; amount: number; meta: string };

/** Unpaid bills and expected income falling in the next `days` days, soonest first. */
export function comingUp(bills: BillLike[], incomes: IncomeLike[], now: Date, days = 14): Upcoming[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(today);
  end.setDate(today.getDate() + days);
  const out: Upcoming[] = [];
  for (const b of bills) {
    if (b.paid_this_period || b.status === 'paid' || !b.due_day) continue;
    const date = nextDueDate(b.due_day, now);
    if (date <= end) out.push({ key: `bill-${b.id}`, date, name: b.name, kind: 'bill', amount: b.amount_due || 0, meta: 'Bill' });
  }
  for (const i of incomes) {
    if ((i.type || '').toLowerCase() !== 'income') continue;
    const date = nextIncomeDate(i, now);
    if (date && date <= end) out.push({ key: `income-${i.id}`, date, name: i.name, kind: 'income', amount: i.amount || 0, meta: 'Income · expected' });
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** "Good morning", "Good afternoon" or "Good evening". */
export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
