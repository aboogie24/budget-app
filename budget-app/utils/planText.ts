/** Text helpers for the Plans screen. */

/**
 * A plan date as a local Date. The server sends calendar dates ('2026-12-19'); `new Date()`
 * reads those as midnight UTC, which is the day before in any timezone west of UTC.
 */
export function parsePlanDate(value: string | undefined | null): Date | null {
  if (!value) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const hasTime = /T\d{2}:\d{2}/.test(value);
  const midnightUtc = /T00:00:00(\.0+)?(Z|\+00:00)$/.test(value);
  if (dateOnly && (!hasTime || midnightUtc)) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12, 0, 0);
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * The rows to show under "AI Analysis". The server stores the analysis as JSON and sends
 * '{}' when there is none, so an empty result means "show nothing", not "show {}".
 */
export function analysisRows(analysis: unknown): { key: string; value: string }[] {
  let parsed = analysis;
  if (typeof parsed === 'string') {
    const text = parsed.trim();
    if (!text) return [];
    try {
      parsed = JSON.parse(text);
    } catch {
      return [{ key: '', value: text }];
    }
  }
  if (typeof parsed === 'string') return parsed.trim() ? [{ key: '', value: parsed }] : [];
  if (!parsed || typeof parsed !== 'object') return [];
  return Object.entries(parsed as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== '' && !isEmptyObject(v))
    .map(([key, v]) => ({ key, value: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }));
}

function isEmptyObject(v: unknown): boolean {
  if (Array.isArray(v)) return v.length === 0;
  return typeof v === 'object' && v !== null && Object.keys(v).length === 0;
}
