// components/web/accountsModel.ts
//
// Turns the API's account balances, bank link statuses and net worth history into what the
// web Accounts pages show. Pure functions, so they can be tested without the app.

export type Account = {
  id: string;
  user_id?: string | null;
  linked_account_id?: string | null;
  name: string;
  official_name?: string | null;
  type: string;
  subtype?: string | null;
  current_balance: number;
  available_balance?: number | null;
  iso_currency_code?: string | null;
  institution_name?: string | null;
  mask?: string | null;
  updated_at?: string | null;
};

/** One bank link, as GET /auth/linked-accounts/status returns it. */
export type BankLink = {
  id: string;
  institution_name?: string | null;
  item_status?: string | null;
  error_code?: string | null;
  updated_at?: string | null;
};

export type HistoryPoint = { date: string; total: number };

export type GroupKey = 'cash' | 'investments' | 'other' | 'debts';

export type AccountGroup = {
  key: GroupKey;
  title: string;
  /** Sum of the balances, as a positive number even for debts. */
  total: number;
  isDebt: boolean;
  accounts: Account[];
};

const GROUP_TITLES: Record<GroupKey, string> = {
  cash: 'Cash',
  investments: 'Investments',
  other: 'Other assets',
  debts: 'Cards and loans',
};

const GROUP_ORDER: GroupKey[] = ['cash', 'investments', 'other', 'debts'];

export function groupOf(a: { type?: string }): GroupKey {
  if (a.type === 'depository') return 'cash';
  if (a.type === 'investment') return 'investments';
  if (a.type === 'credit' || a.type === 'loan') return 'debts';
  return 'other';
}

/** The accounts by kind, in page order, largest balance first. Kinds with no account are left out. */
export function groupAccounts(accounts: Account[]): AccountGroup[] {
  return GROUP_ORDER.map((key) => {
    const list = accounts.filter((a) => groupOf(a) === key).sort((a, b) => (b.current_balance || 0) - (a.current_balance || 0));
    return {
      key,
      title: GROUP_TITLES[key],
      total: list.reduce((sum, a) => sum + (a.current_balance || 0), 0),
      isDebt: key === 'debts',
      accounts: list,
    };
  }).filter((g) => g.accounts.length > 0);
}

/**
 * The balance as the page shows it: what is owed counts against you, so a card or loan
 * balance is negative.
 */
export function signedBalance(a: Account): number {
  const balance = a.current_balance || 0;
  return groupOf(a) === 'debts' ? -balance : balance;
}

/** The figures the net worth snapshot endpoint records, from the balances alone (as the phone screen sends them). */
export function snapshotValues(accounts: Account[]): { cash: number; investments: number; properties: number; debt: number; total: number } {
  const sum = (key: GroupKey) => accounts.filter((a) => groupOf(a) === key).reduce((s, a) => s + (a.current_balance || 0), 0);
  const cash = sum('cash');
  const investments = sum('investments');
  const properties = sum('other');
  const debt = sum('debts');
  return { cash, investments, properties, debt, total: cash + investments + properties - debt };
}

export type AllocationSlice = { key: GroupKey; label: string; pct: number };

/** Each kind of asset as a whole percentage of all assets, largest first. Empty when nothing is owned. */
export function allocation(accounts: Account[]): AllocationSlice[] {
  const groups = groupAccounts(accounts).filter((g) => !g.isDebt && g.total > 0);
  const total = groups.reduce((sum, g) => sum + g.total, 0);
  if (total <= 0) return [];
  return groups
    .map((g) => ({ key: g.key, label: g.title, pct: Math.round((g.total / total) * 100) }))
    .sort((a, b) => b.pct - a.pct);
}

/** A bank link that has stopped updating until the person signs in again or links it again. */
export function isBroken(link: BankLink): boolean {
  return link.item_status === 'error' || link.item_status === 'pending_expiration' || link.item_status === 'revoked';
}

function latest(times: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of times) {
    if (!v) continue;
    const ms = new Date(v).getTime();
    if (!isNaN(ms) && ms > bestMs) {
      bestMs = ms;
      best = v;
    }
  }
  return best;
}

export type Connection = {
  id: string;
  name: string;
  status: string;
  broken: boolean;
  /** A revoked link cannot be repaired: the bank has to be linked again. */
  revoked: boolean;
  accounts: Account[];
  /** When this bank's balances were last written; null when it has no account on the page. */
  lastUpdated: string | null;
};

/** The bank links with the accounts each one feeds, broken links first. */
export function connections(links: BankLink[], accounts: Account[]): Connection[] {
  return links
    .map((link) => {
      const own = accounts.filter((a) => a.linked_account_id != null && String(a.linked_account_id) === String(link.id));
      return {
        id: String(link.id),
        name: link.institution_name || 'Your bank',
        status: link.item_status || 'good',
        broken: isBroken(link),
        revoked: link.item_status === 'revoked',
        accounts: own,
        lastUpdated: latest(own.map((a) => a.updated_at)),
      };
    })
    .sort((a, b) => Number(b.broken) - Number(a.broken));
}

/** Ids of the accounts whose bank link is broken: their balances are marked "last updated". */
export function staleAccountIds(links: BankLink[], accounts: Account[]): Set<string> {
  const broken = new Set(links.filter(isBroken).map((l) => String(l.id)));
  return new Set(accounts.filter((a) => a.linked_account_id != null && broken.has(String(a.linked_account_id))).map((a) => a.id));
}

/** "Checking" from the bank's subtype, or the kind of account when the bank gives none. */
export function typeLabel(a: Account): string {
  const raw = (a.subtype || '').trim();
  if (!raw) return GROUP_TITLES[groupOf(a)];
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** The first and last totals of the history and the change between them; null under two points. */
export function historyChange(history: HistoryPoint[]): { first: HistoryPoint; last: HistoryPoint; change: number } | null {
  if (history.length < 2) return null;
  const first = history[0];
  const last = history[history.length - 1];
  return { first, last, change: last.total - first.total };
}

/**
 * The line and the filled area under it for a chart `width` by `height`, with points spread
 * evenly by position. A flat history is drawn through the middle. Null under two points.
 */
export function chartPaths(values: number[], width: number, height: number, pad = 8): { line: string; area: string } | null {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const step = width / (values.length - 1);
  const points = values.map((v, i) => {
    const x = Math.round(i * step * 10) / 10;
    const y = span === 0 ? height / 2 : pad + (1 - (v - min) / span) * (height - pad * 2);
    return `${x} ${Math.round(y * 10) / 10}`;
  });
  const line = `M${points.join(' L')}`;
  return { line, area: `${line} L${width} ${height} L0 ${height}Z` };
}
