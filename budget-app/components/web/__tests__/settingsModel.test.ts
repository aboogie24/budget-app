import {
  bankBannerTitle,
  bankRows,
  countOn,
  DEFAULT_SHARING,
  pendingSentInvites,
  roleLabel,
  sharingFromServer,
  sharingPayload,
  sharingRows,
} from '../settingsModel';

describe('sharing choices', () => {
  it('reads the server fields and counts a missing one as shared', () => {
    const prefs = sharingFromServer({ share_budgets: false, notify_partner: false, share_debts: true });
    expect(prefs.shareBudgets).toBe(false);
    expect(prefs.notifyPartner).toBe(false);
    expect(prefs.shareDebts).toBe(true);
    expect(prefs.shareSavings).toBe(true);
    expect(sharingFromServer(null)).toEqual(DEFAULT_SHARING);
  });

  it('sends the whole set back under the server names', () => {
    const body = sharingPayload({ ...DEFAULT_SHARING, shareNotes: false }, 'u1', 'h1');
    expect(body).toMatchObject({ user_id: 'u1', household_id: 'h1', share_notes: false, share_budgets: true, notify_partner: true });
    expect(Object.keys(body)).toHaveLength(9);
  });

  it('round-trips', () => {
    const prefs = { ...DEFAULT_SHARING, shareTransactions: false, sharePriorities: false };
    expect(sharingFromServer(sharingPayload(prefs, 'u1', null))).toEqual(prefs);
  });

  it('names the partner in the rows', () => {
    const rows = sharingRows('Riley');
    expect(rows).toHaveLength(6);
    expect(rows[0].detail).toBe('Lets Riley view shared budgets');
  });
});

describe('bank connections', () => {
  const accounts = [
    { id: 'a', institution_name: 'First Harbor Bank', item_status: 'good' },
    { id: 'b', institution_name: 'Northway Loans', item_status: 'error' },
    { id: 'c', institution_name: '', item_status: 'pending_expiration' },
  ];

  it('puts the ones that need fixing first and says why', () => {
    const rows = bankRows(accounts);
    expect(rows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    expect(rows[0]).toMatchObject({ name: 'Northway Loans', broken: true, meta: 'Needs you to sign in again' });
    expect(rows[1]).toMatchObject({ name: 'Bank connection', meta: 'Sign-in expires soon' });
    expect(rows[2]).toMatchObject({ broken: false, meta: 'Connected' });
  });

  it('titles the banner by how many are broken', () => {
    expect(bankBannerTitle(bankRows([accounts[0]]), 0)).toBeNull();
    expect(bankBannerTitle(bankRows(accounts.slice(0, 2)), 1)).toBe('Northway Loans needs you to sign in again');
    expect(bankBannerTitle(bankRows(accounts), 2)).toBe('2 banks need you to sign in again');
    // The count is known but the list has not loaded.
    expect(bankBannerTitle([], 1)).toBe('A bank needs you to sign in again');
  });
});

describe('pendingSentInvites', () => {
  const now = new Date('2026-12-20T12:00:00Z');

  it('drops accepted and expired invitations', () => {
    const open = pendingSentInvites(
      [
        { code: '1', invitee_email: 'riley@example.com', expires_at: '2026-12-27T00:00:00Z' },
        { code: '2', invitee_email: 'old@example.com', expires_at: '2026-12-01T00:00:00Z' },
        { code: '3', invitee_email: 'in@example.com', expires_at: '2026-12-27T00:00:00Z', accepted_at: '2026-12-19T00:00:00Z' },
        { code: '4', invitee_email: 'flag@example.com', expired: true },
      ],
      now,
    );
    expect(open.map((i) => i.code)).toEqual(['1']);
  });

  it('keeps one per email, the one that lasts longest', () => {
    const open = pendingSentInvites(
      [
        { code: '1', invitee_email: 'Riley@example.com', expires_at: '2026-12-22T00:00:00Z' },
        { code: '2', invitee_email: 'riley@example.com', expires_at: '2026-12-27T00:00:00Z' },
      ],
      now,
    );
    expect(open.map((i) => i.code)).toEqual(['2']);
  });
});

describe('labels', () => {
  it('names the role', () => {
    expect(roleLabel('owner')).toBe('Owner');
    expect(roleLabel('member')).toBe('Member');
    expect(roleLabel(undefined)).toBe('Member');
  });

  it('counts the switches that are on', () => {
    expect(countOn([true, false, true])).toBe('2 of 3 on');
  });
});
