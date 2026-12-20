import {
  allocation,
  chartPaths,
  connections,
  groupAccounts,
  historyChange,
  signedBalance,
  snapshotValues,
  staleAccountIds,
  typeLabel,
  type Account,
  type BankLink,
} from '../accountsModel';

const accounts: Account[] = [
  { id: 'a1', name: 'Everyday checking', type: 'depository', subtype: 'checking', current_balance: 2000, linked_account_id: 'l1', updated_at: '2026-03-10T08:00:00Z' },
  { id: 'a2', name: 'Rainy day', type: 'depository', subtype: 'savings', current_balance: 6000, linked_account_id: 'l1', updated_at: '2026-03-10T09:00:00Z' },
  { id: 'a3', name: 'Brokerage', type: 'investment', current_balance: 32000, linked_account_id: 'l2', updated_at: '2026-03-10T07:00:00Z' },
  { id: 'a4', name: 'Travel card', type: 'credit', subtype: 'credit card', current_balance: 500, linked_account_id: 'l1', updated_at: '2026-03-10T09:00:00Z' },
  { id: 'a5', name: 'Car loan', type: 'loan', current_balance: 9500, linked_account_id: 'l3', updated_at: '2026-03-02T09:00:00Z' },
];

const links: BankLink[] = [
  { id: 'l1', institution_name: 'Example Bank', item_status: 'good' },
  { id: 'l2', institution_name: 'Sample Invest', item_status: 'good' },
  { id: 'l3', institution_name: 'Made-up Loans', item_status: 'error' },
];

describe('groupAccounts', () => {
  const groups = groupAccounts(accounts);

  it('puts accounts in page order and leaves out empty kinds', () => {
    expect(groups.map((g) => g.title)).toEqual(['Cash', 'Investments', 'Cards and loans']);
  });

  it('sorts each kind largest first and totals it', () => {
    expect(groups[0].accounts.map((a) => a.id)).toEqual(['a2', 'a1']);
    expect(groups[0].total).toBe(8000);
    expect(groups[2].total).toBe(10000);
    expect(groups[2].isDebt).toBe(true);
  });
});

describe('signedBalance', () => {
  it('counts what is owed against you', () => {
    expect(signedBalance(accounts[0])).toBe(2000);
    expect(signedBalance(accounts[3])).toBe(-500);
  });
});

describe('snapshotValues', () => {
  it('adds up each kind and the net total', () => {
    expect(snapshotValues(accounts)).toEqual({ cash: 8000, investments: 32000, properties: 0, debt: 10000, total: 30000 });
  });
});

describe('allocation', () => {
  it('gives each kind of asset as a percentage, largest first, without debts', () => {
    expect(allocation(accounts)).toEqual([
      { key: 'investments', label: 'Investments', pct: 80 },
      { key: 'cash', label: 'Cash', pct: 20 },
    ]);
  });

  it('is empty when nothing is owned', () => {
    expect(allocation([accounts[3]])).toEqual([]);
  });
});

describe('connections', () => {
  const list = connections(links, accounts);

  it('lists broken links first with the accounts they feed', () => {
    expect(list[0].name).toBe('Made-up Loans');
    expect(list[0].broken).toBe(true);
    expect(list[0].accounts.map((a) => a.id)).toEqual(['a5']);
    expect(list[0].lastUpdated).toBe('2026-03-02T09:00:00Z');
  });

  it('takes the newest balance time of a bank', () => {
    const bank = list.find((c) => c.id === 'l1');
    expect(bank?.accounts).toHaveLength(3);
    expect(bank?.lastUpdated).toBe('2026-03-10T09:00:00Z');
  });

  it('marks a revoked link as one to link again', () => {
    const [revoked] = connections([{ id: 'l9', item_status: 'revoked' }], []);
    expect(revoked).toMatchObject({ name: 'Your bank', broken: true, revoked: true, lastUpdated: null });
  });
});

describe('staleAccountIds', () => {
  it('names the accounts fed by a broken link', () => {
    expect([...staleAccountIds(links, accounts)]).toEqual(['a5']);
  });
});

describe('typeLabel', () => {
  it('uses the subtype, or the kind of account without one', () => {
    expect(typeLabel(accounts[0])).toBe('Checking');
    expect(typeLabel(accounts[4])).toBe('Cards and loans');
    expect(typeLabel(accounts[2])).toBe('Investments');
  });
});

describe('historyChange', () => {
  it('needs two points', () => {
    expect(historyChange([{ date: '2026-03-01', total: 10 }])).toBeNull();
  });

  it('gives the change from the first point to the last', () => {
    const change = historyChange([
      { date: '2026-03-01', total: 28000 },
      { date: '2026-03-05', total: 27500 },
      { date: '2026-03-10', total: 30000 },
    ]);
    expect(change?.change).toBe(2000);
    expect(change?.first.date).toBe('2026-03-01');
  });
});

describe('chartPaths', () => {
  it('draws nothing under two points', () => {
    expect(chartPaths([5], 600, 160)).toBeNull();
  });

  it('puts the highest value at the top and the lowest at the bottom', () => {
    const paths = chartPaths([100, 300, 200], 600, 160, 10);
    expect(paths?.line).toBe('M0 150 L300 10 L600 80');
    expect(paths?.area).toBe('M0 150 L300 10 L600 80 L600 160 L0 160Z');
  });

  it('draws a flat history through the middle', () => {
    expect(chartPaths([50, 50], 600, 160)?.line).toBe('M0 80 L600 80');
  });
});
