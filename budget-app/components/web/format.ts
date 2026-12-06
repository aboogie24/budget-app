// components/web/format.ts

/** Money as text: "$1,240.50", "-$84.20"; with `sign`, income reads "+$3,200.00". */
export function formatMoney(amount: number, opts: { cents?: boolean; sign?: boolean } = {}): string {
  const { cents = true, sign = false } = opts;
  const digits = cents ? 2 : 0;
  const abs = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const rounded = Number(Math.abs(amount).toFixed(digits));
  if (rounded === 0) return `$${abs}`;
  if (amount < 0) return `-$${abs}`;
  return sign ? `+$${abs}` : `$${abs}`;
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
