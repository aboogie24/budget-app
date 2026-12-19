// utils/budgetAmount.ts
//
// Reading the amount someone types into a budget row, and wording a failed save.

/**
 * The amount typed into a budget field, or null when it is not an amount above zero.
 * Accepts what people actually type: "$1,200", "1 200.50", " 85 ". The server refuses zero and
 * negative amounts, so they are refused here first, with a message that says so.
 */
export function parseBudgetAmount(text: string): number | null {
  const cleaned = (text || '').replace(/[$,\s]/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const value = parseFloat(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/**
 * What to tell someone when a budget did not save. When the server refused the request and said
 * why (a 4xx with a message), that reason is shown; otherwise a general message.
 */
export function budgetSaveErrorMessage(error: unknown): string {
  const e = error as { status?: number; message?: string } | null;
  const message = (e?.message || '').trim();
  if (e?.status && e.status >= 400 && e.status < 500 && e.status !== 401 && message && !/^Request failed/.test(message)) {
    return message;
  }
  return 'Failed to save budget. Please try again.';
}
