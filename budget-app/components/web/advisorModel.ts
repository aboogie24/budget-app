// components/web/advisorModel.ts
//
// The pure parts of the web Advisor screen: reading the reply stream, what the advisor can
// see (the linked banks and their state), the weekly free allowance, and small bits of copy.

export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'pending_action'; action_id: string; tool_name: string; summary: string }
  | { type: 'error'; error: string };

/**
 * Reads the complete `data: {...}` lines out of what has arrived of a reply so far.
 * A line cut in half by the network stays in `rest` until its other half arrives.
 */
export function readStream(buffer: string): { events: StreamEvent[]; rest: string } {
  const cut = buffer.lastIndexOf('\n');
  if (cut === -1) return { events: [], rest: buffer };
  const events: StreamEvent[] = [];
  for (const raw of buffer.slice(0, cut).split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('data: ')) continue;
    try {
      const event = JSON.parse(line.slice(6));
      if (event?.type === 'text' && typeof event.text === 'string') {
        events.push({ type: 'text', text: event.text });
      } else if (event?.type === 'pending_action' && event.action_id) {
        events.push({
          type: 'pending_action',
          action_id: String(event.action_id),
          tool_name: String(event.tool_name ?? ''),
          summary: String(event.summary ?? ''),
        });
      } else if (event?.type === 'error') {
        events.push({ type: 'error', error: String(event.error ?? '') });
      }
    } catch {
      // Not JSON (a keep-alive or "[DONE]"): nothing to show.
    }
  }
  return { events, rest: buffer.slice(cut + 1) };
}

// ─── What the advisor can see ───────────────────────────────────

export type LinkedBank = {
  id: string;
  institution_name?: string | null;
  item_status?: string | null;
  updated_at?: string | null;
};

export type SeeRow = { id: string; name: string; state: string; tone: 'pos' | 'warn' | 'neutral'; broken: boolean };

/** One row per linked bank, the ones that need attention first. */
export function seeRows(banks: LinkedBank[] | null | undefined): SeeRow[] {
  const rows = (Array.isArray(banks) ? banks : []).map((bank): SeeRow => {
    const name = (bank.institution_name || '').trim() || 'Linked bank';
    const id = String(bank.id);
    switch (bank.item_status) {
      case 'good':
        return { id, name, state: 'Connected', tone: 'pos', broken: false };
      case 'error':
      case 'pending_expiration':
        return { id, name, state: 'Out of date', tone: 'warn', broken: true };
      case 'revoked':
        return { id, name, state: 'Disconnected', tone: 'warn', broken: true };
      default:
        return { id, name, state: 'Not checked', tone: 'neutral', broken: false };
    }
  });
  // A stable sort: broken banks rise, the rest keep the order the API gave.
  return rows.map((row, i) => ({ row, i })).sort((a, b) => Number(b.row.broken) - Number(a.row.broken) || a.i - b.i).map((x) => x.row);
}

// ─── The free allowance ─────────────────────────────────────────

export type MessageBudget = { limit?: number; used?: number; remaining?: number; window_days?: number };

export type Allowance = { limit: number; used: number; remaining: number; pct: number; period: string };

/** "week" for 7 days, "month" for 30, otherwise "14 days". */
export function periodWords(days: number | null | undefined): string {
  if (days === 7) return 'week';
  if (days === 30) return 'month';
  return typeof days === 'number' && days > 0 ? `${days} days` : 'period';
}

/** The allowance as numbers that can be shown, or null when the API gave no usable limit. */
export function allowance(budget: MessageBudget | null | undefined): Allowance | null {
  const limit = budget?.limit;
  if (typeof limit !== 'number' || !(limit > 0)) return null;
  const used = Math.max(0, Math.min(limit, typeof budget?.used === 'number' ? budget.used : limit - (budget?.remaining ?? limit)));
  const remaining = Math.max(0, typeof budget?.remaining === 'number' ? Math.min(limit, budget.remaining) : limit - used);
  return { limit, used, remaining, pct: Math.round((used / limit) * 100), period: periodWords(budget?.window_days) };
}

/** "3 of 10 questions left." */
export function allowanceLine(a: Allowance): string {
  return `${a.remaining} of ${a.limit} ${a.limit === 1 ? 'question' : 'questions'} left.`;
}

// ─── Copy ───────────────────────────────────────────────────────

/**
 * Where an approved change shows up. The API words this for the phone's menus
 * ("Savings (Home menu → Savings)"); the web keeps the name and drops the directions.
 */
export function placeName(visibleAt: string | null | undefined): string {
  if (typeof visibleAt !== 'string') return '';
  const name = visibleAt.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*→\s*/g, ', ').replace(/\s+/g, ' ').trim();
  return name.replace(/ tab$/i, '');
}

/** The line that replaces an approval card once the change is made. */
export function approvedNote(visibleAt: string | null | undefined): string {
  const place = placeName(visibleAt);
  return place ? `Done. You can see it in ${place}.` : 'Done. The change is made.';
}

/** The reason a request failed, when the API gave one in plain words. */
export function failureReason(message: string | null | undefined): string {
  if (!message || typeof message !== 'string') return '';
  const text = message.trim();
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return typeof parsed?.error === 'string' ? parsed.error : '';
    } catch {
      return '';
    }
  }
  // Anything long or marked up is a server page, not a sentence for a person.
  return text.length <= 140 && !text.includes('<') ? text : '';
}

/** A conversation's title; the API's untouched default reads as "New conversation". */
export function conversationTitle(title: string | null | undefined): string {
  const text = (title || '').trim();
  return !text || text.toLowerCase() === 'new conversation' ? 'New conversation' : text;
}

/** Questions offered above the composer. A solo user is "I", a couple is "we". */
export function starterPrompts(isCouple: boolean): string[] {
  const who = isCouple ? 'we' : 'I';
  return [`Where did ${who} overspend this month?`, 'Are any subscriptions unused?', 'What if rent goes up $100?'];
}
