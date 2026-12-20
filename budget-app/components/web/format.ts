// components/web/format.ts

const MINUS = '−'; // A true minus sign, the width of a plus.

/**
 * Money as text: "$1,240.50", "−$84.20"; with `sign`, income reads "+$3,200.00"; with
 * `estimate`, an expected amount reads "~$186".
 */
export function formatMoney(amount: number, opts: { cents?: boolean; sign?: boolean; estimate?: boolean } = {}): string {
  const { cents = true, sign = false, estimate = false } = opts;
  const digits = cents ? 2 : 0;
  const abs = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const rounded = Number(Math.abs(amount).toFixed(digits));
  const tilde = estimate ? '~' : '';
  if (rounded === 0) return `${tilde}$${abs}`;
  if (amount < 0) return `${tilde}${MINUS}$${abs}`;
  return sign ? `${tilde}+$${abs}` : `${tilde}$${abs}`;
}

/** A round figure for cards and summaries: "$1,240". */
export function formatRound(amount: number, opts: { sign?: boolean; estimate?: boolean } = {}): string {
  return formatMoney(amount, { ...opts, cents: false });
}

/** A date from the API as a local calendar day. A bare "2026-12-05" is that day, not midnight UTC. */
export function localDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T00:00:00(?:\.000)?Z$)/.exec(iso);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

/** "Dec 5" for a date this year, "Dec 5, 2025" otherwise. Empty for a missing or bad date. */
export function formatDay(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** "Today", "Yesterday", then "Dec 17". Empty for a missing or bad date. */
export function formatRelativeDay(iso: string | null | undefined, now: Date = new Date()): string {
  const d = localDate(iso);
  if (!d) return '';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** The month and day of a date, for a date tile: { month: "Dec", day: "22" }. */
export function dateParts(iso: string | null | undefined): { month: string; day: string } | null {
  const d = localDate(iso);
  if (!d) return null;
  return { month: d.toLocaleDateString('en-US', { month: 'short' }), day: String(d.getDate()) };
}

/** Up to two initials for an avatar: "Sam Rivera" gives "SR". */
export function initials(name: string | null | undefined): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
