// components/web/bills.ts
//
// The sums and labels behind the web bills page.

export type BillLike = { amount_due?: number | null; due_day?: number | null; frequency?: string | null };

const PER_MONTH: Record<string, number> = {
  weekly: 52 / 12,
  biweekly: 26 / 12,
  monthly: 1,
  quarterly: 1 / 3,
  yearly: 1 / 12,
};

/** What the bills cost in an average month: a yearly bill counts as a twelfth, a weekly one as 52/12. */
export function monthlyBillTotal(bills: BillLike[]): number {
  return bills.reduce((sum, b) => sum + (b.amount_due || 0) * (PER_MONTH[b.frequency || 'monthly'] ?? 1), 0);
}

/**
 * The next date a monthly bill falls due, on or after today. A due day past the end of a month
 * (the 31st in a 30-day month) lands on that month's last day.
 */
export function nextMonthlyDue(dueDay: number, now: Date): Date {
  const day = Math.min(31, Math.max(1, Math.round(dueDay)));
  const inMonth = (year: number, month: number) => {
    const last = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, last));
  };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisMonth = inMonth(now.getFullYear(), now.getMonth());
  return thisMonth >= today ? thisMonth : inMonth(now.getFullYear(), now.getMonth() + 1);
}

/** Whole days from today until `date`; 0 means today. */
export function daysUntil(date: Date, now: Date): number {
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const b = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((b - a) / 86_400_000);
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
}

// The API counts a weekly bill's due day as 1 (Monday) to 7 (Sunday).
const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** When a bill falls due, in words, and whether that is within three days (monthly bills only). */
export function dueLabel(bill: BillLike, now: Date): { text: string; soon: boolean } {
  const day = bill.due_day || 1;
  const frequency = bill.frequency || 'monthly';
  if (frequency === 'monthly') {
    const days = daysUntil(nextMonthlyDue(day, now), now);
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
    return { text: `The ${ordinal(day)} · ${when}`, soon: days <= 3 };
  }
  if (frequency === 'weekly' && WEEKDAYS[day]) {
    return { text: `${WEEKDAYS[day]}s`, soon: false };
  }
  return { text: `The ${ordinal(day)}`, soon: false };
}

export const FREQUENCIES = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Biweekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
] as const;

export function frequencyLabel(value: string | null | undefined): string {
  return FREQUENCIES.find((f) => f.value === value)?.label || 'Monthly';
}

/** A due day typed by the user: a whole number from 1 to 31, or null. */
export function parseDueDay(text: string): number | null {
  if (!/^\d{1,2}$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= 1 && n <= 31 ? n : null;
}
