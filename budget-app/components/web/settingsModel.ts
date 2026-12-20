// components/web/settingsModel.ts
//
// The plain rules behind the web Settings page: how sharing choices map to and from the
// server, which bank connections need attention, and which sent invitations are still open.
// No React in here, so each rule can be tested on its own.

export type SharingPrefs = {
  shareBudgets: boolean;
  shareTransactions: boolean;
  shareDebts: boolean;
  shareSavings: boolean;
  sharePriorities: boolean;
  shareNotes: boolean;
  notifyPartner: boolean;
};

export type SharingKey = keyof SharingPrefs;

/** Where the phone screens cache the sharing choices; the Settings list reads its summary from it. */
export const SHARING_STORAGE_KEY = 'coupleflowSharingPrefs';

export const DEFAULT_SHARING: SharingPrefs = {
  shareBudgets: true,
  shareTransactions: true,
  shareDebts: true,
  shareSavings: true,
  sharePriorities: true,
  shareNotes: true,
  notifyPartner: true,
};

const SERVER_FIELD: Record<SharingKey, string> = {
  shareBudgets: 'share_budgets',
  shareTransactions: 'share_transactions',
  shareDebts: 'share_debts',
  shareSavings: 'share_savings',
  sharePriorities: 'share_priorities',
  shareNotes: 'share_notes',
  notifyPartner: 'notify_partner',
};

/** The server's answer as sharing choices. A field it leaves out counts as shared, as on the phone. */
export function sharingFromServer(server: Record<string, unknown> | null | undefined): SharingPrefs {
  const out = { ...DEFAULT_SHARING };
  (Object.keys(SERVER_FIELD) as SharingKey[]).forEach((k) => {
    const v = server?.[SERVER_FIELD[k]];
    out[k] = typeof v === 'boolean' ? v : true;
  });
  return out;
}

/** The body the server expects when the choices are saved (always the whole set). */
export function sharingPayload(prefs: SharingPrefs, userId: string, householdId: string | null | undefined): Record<string, unknown> {
  const body: Record<string, unknown> = { user_id: userId, household_id: householdId || undefined };
  (Object.keys(SERVER_FIELD) as SharingKey[]).forEach((k) => {
    body[SERVER_FIELD[k]] = prefs[k];
  });
  return body;
}

/** The switches under "What <partner> can see of yours", in the order they are shown. */
export function sharingRows(partner: string): { key: SharingKey; label: string; detail: string }[] {
  return [
    { key: 'shareBudgets', label: 'Budgets', detail: `Lets ${partner} view shared budgets` },
    { key: 'shareTransactions', label: 'Transactions', detail: `Shows ${partner} your spending and income activity` },
    { key: 'shareDebts', label: 'Debts', detail: 'Loans, credit cards and payoff progress' },
    { key: 'shareSavings', label: 'Savings', detail: 'Goals, balances and contributions' },
    { key: 'sharePriorities', label: 'Priorities', detail: 'Roadmap items and rankings' },
    { key: 'shareNotes', label: 'Notes and categories', detail: 'Includes labels and notes with shared items' },
  ];
}

export type LinkedAccountStatus = {
  id: string;
  institution_name?: string | null;
  item_status?: string | null;
  error_code?: string | null;
  provider?: string | null;
};

export type BankRow = { id: string; name: string; broken: boolean; meta: string };

/** A connection the bank has closed, or is about to: the person has to sign in again. */
export function bankNeedsAttention(a: { item_status?: string | null }): boolean {
  return a.item_status === 'error' || a.item_status === 'pending_expiration';
}

/** One row per bank connection, the ones that need fixing first. */
export function bankRows(accounts: LinkedAccountStatus[]): BankRow[] {
  const rows = accounts.map((a) => ({
    id: String(a.id),
    name: (a.institution_name || '').trim() || 'Bank connection',
    broken: bankNeedsAttention(a),
    meta: a.item_status === 'error' ? 'Needs you to sign in again' : a.item_status === 'pending_expiration' ? 'Sign-in expires soon' : 'Connected',
  }));
  // Array.prototype.sort is stable, so each group keeps the server's newest-first order.
  return rows.sort((x, y) => Number(y.broken) - Number(x.broken));
}

/** The warn banner's title for the broken connections; null when every bank is fine. */
export function bankBannerTitle(rows: BankRow[], brokenCount: number): string | null {
  const broken = rows.filter((r) => r.broken);
  const count = Math.max(broken.length, brokenCount);
  if (count === 0) return null;
  if (count === 1) return broken.length === 1 ? `${broken[0].name} needs you to sign in again` : 'A bank needs you to sign in again';
  return `${count} banks need you to sign in again`;
}

export type SentInvite = {
  code: string;
  invitee_email?: string | null;
  expires_at?: string | null;
  accepted_at?: string | null;
  accepted?: boolean;
  expired?: boolean;
};

/**
 * Invitations sent from this household that nobody has taken up yet: not accepted, not
 * expired, and one per email (the one that lasts longest), since inviting someone twice
 * leaves two rows on the server.
 */
export function pendingSentInvites(invites: SentInvite[], now: Date = new Date()): SentInvite[] {
  const open = invites.filter((i) => {
    if (i.accepted || i.accepted_at) return false;
    if (i.expired === true) return false;
    const t = i.expires_at ? new Date(i.expires_at).getTime() : NaN;
    return isNaN(t) || t >= now.getTime();
  });
  const byEmail = new Map<string, SentInvite>();
  open.forEach((i) => {
    const key = (i.invitee_email || '').trim().toLowerCase() || i.code;
    const kept = byEmail.get(key);
    if (!kept || (i.expires_at || '') > (kept.expires_at || '')) byEmail.set(key, i);
  });
  return Array.from(byEmail.values());
}

/** "Owner" or "Member" for a household member's role. */
export function roleLabel(role: string | null | undefined): string {
  return (role || '').trim().toLowerCase() === 'owner' ? 'Owner' : 'Member';
}

/** The share of a budget an alert may be set to, as the alerts screen on the phone offers it. */
export const ALERT_THRESHOLDS = [50, 60, 70, 80, 90];

/** "3 of 8 on" for a group of switches. */
export function countOn(values: boolean[]): string {
  return `${values.filter(Boolean).length} of ${values.length} on`;
}
