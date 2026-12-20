// components/web/billsModel.ts
//
// What falls on which day for the web "Bills and calendar" page: bills that are paid (posted)
// or still due (an estimate), and money that came in or is expected. Pure functions, so the
// rules that stop a paid bill being counted twice can be tested without a screen.
import { formatMoney, formatRound } from './format';

export type Bill = {
  id: string;
  user_id?: string | null;
  name: string;
  amount_due: number;
  due_day: number;
  frequency?: string;
  payee?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  debt_account_id?: string | null;
  is_autopay?: boolean;
  is_shared?: boolean;
  status?: string;
  paid_this_period?: boolean;
  paid_transaction_id?: string | null;
};

export type Tx = {
  id: string;
  user_id?: string | null;
  type?: string;
  amount?: number;
  date?: string;
  note?: string | null;
  name?: string | null;
  merchant_name?: string | null;
  category_name?: string | null;
  frequency?: string | null;
  due_day?: number | null;
  source?: string | null;
};

/** One paid billing period of a bill, from /auth/bill-payments. */
export type Payment = { bill_id: string; period_start: string; period_end: string; transaction_id?: string | null };

/** paid and in are posted money (drawn solid); due and expected are estimates (dashed, "~"). */
export type ItemKind = 'paid' | 'due' | 'in' | 'expected';

export type CalItem = {
  key: string;
  date: Date;
  name: string;
  amount: number;
  kind: ItemKind;
  userId?: string | null;
  bill?: Bill;
  /** Due, in the billing period that is open now, and the day has passed. */
  overdue?: boolean;
  /** Due in the billing period that is open now: the only one "Mark as paid" can settle. */
  payable?: boolean;
  /** Due in a period that has closed, with no payment on record. */
  lapsed?: boolean;
};

const DAY = 86400000;

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);
const daysBetween = (from: Date, to: Date) => Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);

/** The calendar day of an API date. "2026-12-05T00:00:00Z" is December 5, whatever the time zone. */
export function parseDay(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

/** "Tue, Dec 22": bills say the weekday, because the day matters. */
export function weekdayDate(d: Date, long = false): string {
  return d.toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', month: 'short', day: 'numeric' });
}

/** The days of the weeks (Sunday first) that cover a month, so the grid has whole rows. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const start = addDays(first, -first.getDay());
  const end = addDays(last, 6 - last.getDay());
  const out: Date[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The Sunday-to-Saturday week that holds a day. */
export function weekOf(day: Date): Date[] {
  const start = addDays(day, -day.getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

const freqOf = (bill: Bill) => (bill.frequency || 'monthly').toLowerCase();

/**
 * The days a bill falls due between two days. As on the phone calendar: once a month on its due
 * day (the last day of a shorter month), and every 7 or 14 days around that day when weekly or
 * biweekly.
 */
export function billDates(bill: Bill, start: Date, end: Date): Date[] {
  const day = Math.trunc(bill.due_day);
  if (!day || day < 1) return [];
  const freq = freqOf(bill);
  const step = freq === 'weekly' ? 7 : freq === 'biweekly' ? 14 : 0;
  const out: Date[] = [];
  for (let first = new Date(start.getFullYear(), start.getMonth(), 1); first <= end; first = new Date(first.getFullYear(), first.getMonth() + 1, 1)) {
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    const anchor = new Date(first.getFullYear(), first.getMonth(), Math.min(day, last.getDate()));
    if (!step) {
      out.push(anchor);
      continue;
    }
    let d = anchor;
    while (addDays(d, -step) >= first) d = addDays(d, -step);
    for (; d <= last; d = addDays(d, step)) out.push(d);
  }
  return out.filter((d) => d >= startOfDay(start) && d <= end);
}

/** The billing period that is open now, as the server works it out when a bill is marked paid. */
export function currentPeriod(bill: Bill, now: Date): [Date, Date] {
  const today = startOfDay(now);
  const freq = freqOf(bill);
  if (freq === 'weekly') {
    const start = addDays(today, -((today.getDay() + 6) % 7)); // Monday
    return [start, addDays(start, 6)];
  }
  if (freq === 'biweekly') {
    let start = new Date(today.getFullYear(), today.getMonth(), bill.due_day);
    if (today < start) start = addDays(start, -14);
    return [start, addDays(start, 13)];
  }
  return [new Date(today.getFullYear(), today.getMonth(), 1), new Date(today.getFullYear(), today.getMonth() + 1, 0)];
}

/** The payment that settles a bill for the period holding `date`, or null when it is still owed. */
export function paymentFor(bill: Bill, date: Date, payments: Payment[], now: Date): { transaction_id?: string | null } | null {
  const key = dayKey(date);
  const hit = payments.find((p) => String(p.bill_id) === String(bill.id) && p.period_start.slice(0, 10) <= key && key <= p.period_end.slice(0, 10));
  if (hit) return hit;
  // The bill list only knows about the period that is open now.
  if (bill.paid_this_period || bill.status === 'paid') {
    const [from, to] = currentPeriod(bill, now);
    if (date >= from && date <= to) return { transaction_id: bill.paid_transaction_id };
  }
  return null;
}

const txType = (t: Tx) => (t.type || '').toLowerCase();

function txName(t: Tx): string {
  const note = (t.note || '').trim();
  // "recurring:<id>" is the server's own tag on repeated entries, not something a person wrote.
  return t.merchant_name || t.name || (note && !note.startsWith('recurring:') ? note : '') || t.category_name || 'Income';
}

/** The next date a repeating entry falls on, as the server steps it. */
function advance(from: Date, freq: string, dueDay?: number | null): Date {
  if (freq === 'weekly') return addDays(from, 7);
  if (freq === 'biweekly') return addDays(from, 14);
  if (freq === '1st-15th') return from.getDate() < 15 ? new Date(from.getFullYear(), from.getMonth(), 15) : new Date(from.getFullYear(), from.getMonth() + 1, 1);
  if (dueDay && dueDay >= 1 && dueDay <= 28) return new Date(from.getFullYear(), from.getMonth() + 1, dueDay);
  const last = new Date(from.getFullYear(), from.getMonth() + 2, 0).getDate();
  return new Date(from.getFullYear(), from.getMonth() + 1, Math.min(from.getDate(), last));
}

const REPEATS = ['weekly', 'biweekly', 'monthly', '1st-15th'];
const ORDER: Record<ItemKind, number> = { paid: 0, in: 1, due: 2, expected: 3 };

/**
 * Everything on the calendar between two days.
 *
 * A bill appears once per due date: as "paid" (with the amount and day of the real transaction
 * when it is known) or as "due". Its payment transaction is never listed as well, so marking a
 * bill paid swaps the estimate for the real figure instead of adding to it.
 *
 * Income that has a dated entry up to today "came in"; later dates of a repeating entry the
 * person set up are "expected".
 */
export function buildItems(data: { bills: Bill[]; transactions: Tx[]; payments: Payment[] }, start: Date, end: Date, now: Date): CalItem[] {
  const today = startOfDay(now);
  const from = startOfDay(start);
  const txById = new Map(data.transactions.map((t) => [String(t.id), t]));
  const items: CalItem[] = [];

  for (const bill of data.bills) {
    const [periodFrom, periodTo] = currentPeriod(bill, now);
    for (const date of billDates(bill, from, end)) {
      const base = { key: `bill-${bill.id}-${dayKey(date)}`, name: bill.name || 'Bill', userId: bill.user_id, bill };
      const paid = paymentFor(bill, date, data.payments, now);
      if (paid) {
        const tx = paid.transaction_id ? txById.get(String(paid.transaction_id)) : undefined;
        const paidOn = parseDay(tx?.date);
        items.push({ ...base, kind: 'paid', date: paidOn && paidOn >= from && paidOn <= end ? paidOn : date, amount: tx?.amount ?? bill.amount_due ?? 0 });
        continue;
      }
      const open = date >= periodFrom && date <= periodTo;
      items.push({ ...base, kind: 'due', date, amount: bill.amount_due || 0, payable: open, overdue: open && date < today, lapsed: !open && date < today });
    }
  }

  for (const t of data.transactions) {
    if (txType(t) !== 'income') continue;
    const date = parseDay(t.date);
    if (!date) continue;
    const base = { name: txName(t), amount: Math.abs(t.amount || 0), userId: t.user_id };
    if (date >= from && date <= end) items.push({ ...base, key: `tx-${t.id}`, date, kind: date <= today ? 'in' : 'expected' });
    // Only entries a person set up repeat; the server writes the past dates itself as they arrive.
    const freq = (t.frequency || '').toLowerCase();
    if ((t.source && t.source !== 'manual') || !REPEATS.includes(freq)) continue;
    let next = advance(date, freq, t.due_day);
    for (let guard = 0; next <= end && guard < 1000; guard++, next = advance(next, freq, t.due_day)) {
      if (next > today && next >= from) items.push({ ...base, key: `tx-${t.id}-${dayKey(next)}`, date: next, kind: 'expected' });
    }
  }

  return items.sort((a, b) => a.date.getTime() - b.date.getTime() || ORDER[a.kind] - ORDER[b.kind] || a.name.localeCompare(b.name));
}

export const between = (items: CalItem[], start: Date, end: Date) => items.filter((i) => i.date >= startOfDay(start) && i.date <= end);

export type Totals = Record<ItemKind, { total: number; count: number }>;

/** Totals by kind. Paid and still due stay separate figures: they are never added together. */
export function totals(items: CalItem[]): Totals {
  const out: Totals = { paid: { total: 0, count: 0 }, due: { total: 0, count: 0 }, in: { total: 0, count: 0 }, expected: { total: 0, count: 0 } };
  for (const i of items) {
    out[i.kind].total += i.amount;
    out[i.kind].count += 1;
  }
  return out;
}

/** The amount as written in a list: "$58.00", "~$186.00", "+$2,300.00", "~+$2,300.00". */
export function amountText(item: CalItem, round = false): string {
  const opts = { estimate: item.kind === 'due' || item.kind === 'expected', sign: item.kind === 'in' || item.kind === 'expected' };
  return round ? formatRound(item.amount, opts) : formatMoney(item.amount, opts);
}

export type Status = { text: string; tone: 'pos' | 'neg' | 'warn' | 'neutral' };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The state of an item in words, so it is never told by colour or outline alone. */
export function statusOf(item: CalItem, now: Date): Status {
  if (item.kind === 'paid') return { text: 'Paid', tone: 'neutral' };
  if (item.kind === 'in') return { text: 'Came in', tone: 'neutral' };
  if (item.kind === 'expected') return { text: 'Expected', tone: 'neutral' };
  if (item.lapsed) return { text: 'No payment recorded', tone: 'neutral' };
  const days = daysBetween(now, item.date);
  if (days < 0) return { text: `Overdue by ${plural(-days, 'day')}`, tone: 'neg' };
  if (days === 0) return { text: 'Due today', tone: 'warn' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'warn' };
  if (days <= 7) return { text: `Due in ${days} days`, tone: 'warn' };
  if (item.bill?.is_autopay) return { text: 'Autopay on', tone: 'pos' };
  return { text: `Due in ${days} days`, tone: 'neutral' };
}

function spoken(item: CalItem): string {
  const money = formatMoney(item.amount);
  if (item.kind === 'paid') return `${item.name}, ${money}, paid`;
  if (item.kind === 'in') return `${item.name}, ${money}, came in`;
  if (item.kind === 'expected') return `${item.name}, about ${money}, expected in`;
  return `${item.name}, about ${money}, ${item.overdue ? 'overdue' : item.lapsed ? 'no payment recorded' : 'still due'}`;
}

/** What a screen reader says for a day of the calendar: the date, then everything on it. */
export function dayLabel(date: Date, items: CalItem[], now: Date): string {
  const day = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const head = sameDay(date, now) ? `Today, ${day}` : day;
  return items.length ? `${head}: ${items.map(spoken).join('; ')}` : `${head}: nothing due`;
}

export type AgendaGroup = { key: string; label: string; sum: string; rows: CalItem[] };

/**
 * The same items as the calendar, as a list in the order they need attention: overdue, this
 * week, later, then what has been paid and what came in (newest first).
 */
export function agendaGroups(items: CalItem[], now: Date): AgendaGroup[] {
  const today = startOfDay(now);
  const weekEnd = addDays(today, 6 - today.getDay());
  const upcoming = (i: CalItem) => (i.kind === 'due' && !i.overdue && !i.lapsed) || i.kind === 'expected';
  const outIn = (rows: CalItem[]) => {
    const sum = totals(rows);
    return [sum.due.count ? `${formatRound(sum.due.total, { estimate: true })} out` : '', sum.expected.count ? `${formatRound(sum.expected.total, { estimate: true })} in` : '']
      .filter(Boolean)
      .join(' · ');
  };
  const week = items.filter((i) => upcoming(i) && i.date >= today && i.date <= weekEnd);
  const later = items.filter((i) => upcoming(i) && !week.includes(i));
  const overdue = items.filter((i) => i.overdue);
  const lapsed = items.filter((i) => i.lapsed);
  const paid = items.filter((i) => i.kind === 'paid').reverse();
  const cameIn = items.filter((i) => i.kind === 'in').reverse();
  const groups: AgendaGroup[] = [
    { key: 'overdue', label: 'Overdue', sum: outIn(overdue), rows: overdue },
    { key: 'week', label: 'This week', sum: outIn(week), rows: week },
    { key: 'later', label: items.some((i) => i.date <= weekEnd && i.date >= today) || week.length ? 'Later' : 'Coming up', sum: outIn(later), rows: later },
    { key: 'lapsed', label: 'No payment recorded', sum: outIn(lapsed), rows: lapsed },
    { key: 'paid', label: 'Paid', sum: `${plural(paid.length, 'bill')} · ${formatRound(totals(paid).paid.total)}`, rows: paid },
    { key: 'in', label: 'Money in', sum: formatRound(totals(cameIn).in.total, { sign: true }), rows: cameIn },
  ];
  return groups.filter((g) => g.rows.length > 0);
}

export type BillDraft = { name: string; amount: string; dueDay: string };

/** What is wrong with a bill form, field by field; empty when it can be saved. Same rules as the phone form. */
export function billErrors(draft: BillDraft): Partial<Record<keyof BillDraft, string>> {
  const errors: Partial<Record<keyof BillDraft, string>> = {};
  if (!draft.name.trim()) errors.name = 'Give the bill a name.';
  const amount = Number(draft.amount.replace(/[$,\s]/g, ''));
  if (!draft.amount.trim() || !Number.isFinite(amount) || amount <= 0) errors.amount = 'Enter an amount above zero, like 86.50.';
  const day = Number(draft.dueDay);
  if (!/^\d+$/.test(draft.dueDay.trim()) || day < 1 || day > 31) errors.dueDay = 'Enter a day of the month, 1 to 31.';
  return errors;
}

export const parseAmount = (text: string) => Number(text.replace(/[$,\s]/g, ''));

/** What a repeating charge comes to per month, for "about $68 a month". */
export function monthlyEquivalent(amount: number, frequency: string | null | undefined): number {
  const f = (frequency || 'monthly').toLowerCase();
  if (f === 'weekly') return (amount * 52) / 12;
  if (f === 'biweekly') return (amount * 26) / 12;
  if (f === 'quarterly') return amount / 3;
  if (f === 'yearly' || f === 'annual' || f === 'annually') return amount / 12;
  return amount;
}
