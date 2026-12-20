// components/web/WebAccounts.tsx
//
// The Accounts page of the web app at every width: net worth with its history, the accounts
// by kind, and the state of each bank connection. Opening a row goes to the account's own
// page (WebAccountDetail), addressed as /accounts?account=<id>.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { recordNetWorthSnapshot } from '@/utils/api';
import { assetsAndDebts, netWorth } from '@/utils/ledger';
import { usePaperScheme } from '@/utils/paperScheme';
import { web } from '@/utils/webLayout';
import { webDark, webLight } from '@/utils/webPalette';
import { inScope, useWebScope } from '@/utils/webScope';
import {
  allocation,
  chartPaths,
  connections,
  groupAccounts,
  historyChange,
  signedBalance,
  snapshotValues,
  staleAccountIds,
  type Account,
  type AccountGroup,
  type Connection,
  type GroupKey,
  type HistoryPoint,
} from './accountsModel';
import { formatDay, formatMoney, formatRound, initials, localDate } from './format';
import { memberFirstName, useHousehold } from './household';
import {
  Banner,
  Button,
  Card,
  Columns,
  EmptyState,
  H2,
  InlineError,
  ListRow,
  Page,
  PageHeader,
  SegmentedControl,
  Skeleton,
  SkeletonCard,
  StatusTag,
  TextLink,
  col,
  t,
  useNarrow,
} from './ui';
import { useAccounts } from './useAccounts';
import { syncLabel } from './WebShell';

type Range = '30' | '180' | '365';

const RANGES: { value: Range; label: string }[] = [
  { value: '30', label: '1M' },
  { value: '180', label: '6M' },
  { value: '365', label: '1Y' },
];

const CHART_W = 600;
const CHART_H = 160;

/** "Dec 5" for a calendar day such as "2026-12-05" (not shifted by the time zone). */
export function calendarDay(iso: string | null | undefined): string {
  const d = localDate(iso);
  if (!d) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** "Example Bank ··4471": where the account is held and the end of its number. */
export function heldAt(a: Account): string {
  return [a.institution_name, a.mask ? `··${a.mask}` : null].filter(Boolean).join(' ');
}

/**
 * When balances were last read from the banks, and the button that reads them again.
 * Over 24 hours old it turns to the warn colour, with an icon and the words to go with it.
 */
export function SyncStatus({ times, syncing, onSync }: { times: (string | null | undefined)[]; syncing: boolean; onSync: () => void }) {
  const label = syncLabel(times);
  const stale = !syncing && !!label?.stale;
  return (
    <View style={styles.sync}>
      <View style={styles.syncText}>
        {stale ? <Ionicons name="alert-circle-outline" size={16} color={web.warn} /> : null}
        <Text role="status" aria-live="polite" style={[t.meta, stale && [t.warn, t.strong]]}>
          {syncing ? 'Syncing…' : label ? label.text : 'Not synced yet'}
        </Text>
      </View>
      <Button label="Sync now" variant="secondary" onPress={onSync} loading={syncing} />
    </View>
  );
}

export default function WebAccounts() {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const scope = useWebScope();
  const data = useAccounts();
  const { accounts: all, links, error, linksError, syncing, syncError, reload, sync } = data;

  const [range, setRange] = useState<Range>('30');
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);

  // Today's net worth is recorded and the trailing window read back, as the phone screen does.
  // It is recorded from all of the person's accounts, whichever scope is on screen.
  useEffect(() => {
    if (!all || all.length === 0 || error) return;
    let live = true;
    recordNetWorthSnapshot(snapshotValues(all), Number(range))
      .then((res) => {
        if (live) setHistory(Array.isArray(res?.snapshots) ? res.snapshots : []);
      })
      .catch(() => {
        // The page works without the chart; it says the history could not be loaded.
        if (live) setHistory((previous) => previous ?? []);
      });
    return () => {
      live = false;
    };
  }, [all, range, error]);

  const accounts = useMemo(() => inScope(all ?? [], scope, household.userId), [all, scope, household.userId]);
  const groups = useMemo(() => groupAccounts(accounts), [accounts]);
  const stale = useMemo(() => staleAccountIds(links, all ?? []), [links, all]);
  const banks = useMemo(() => connections(links, all ?? []), [links, all]);
  const slices = useMemo(() => allocation(accounts), [accounts]);

  const openAccount = (a: Account) => router.push(`/accounts?account=${encodeURIComponent(a.id)}` as Href);
  const linkAccount = () => router.push('/link-account');
  const repair = (bank: Connection) => router.push(bank.revoked ? '/link-account' : '/linked-accounts');

  const loading = all === null;
  const failedFirstLoad = !loading && error && all.length === 0;
  const empty = !loading && !error && all.length === 0;
  const institutions = new Set(accounts.map((a) => a.institution_name).filter(Boolean)).size;
  const sub =
    loading || failedFirstLoad || empty
      ? undefined
      : `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'}` +
        (institutions > 0 ? ` across ${institutions} ${institutions === 1 ? 'institution' : 'institutions'}` : '');

  const syncStatus = !loading && !empty && !failedFirstLoad ? <SyncStatus times={all.map((a) => a.updated_at)} syncing={syncing} onSync={sync} /> : null;

  return (
    <Page>
      <PageHeader title="Accounts" sub={sub}>
        {narrow ? null : syncStatus}
        {narrow || empty ? null : <Button label="Link an account" icon="add" onPress={linkAccount} />}
      </PageHeader>
      {narrow ? syncStatus : null}

      {syncError ? <InlineError message="The banks could not be reached, so balances were not updated. They are shown as last read." onRetry={sync} /> : null}

      {loading ? (
        <>
          <SkeletonCard rows={3} />
          <Columns>
            <SkeletonCard rows={4} style={col(3, 540)} />
            <SkeletonCard rows={3} style={col(1, 290)} />
          </Columns>
        </>
      ) : failedFirstLoad ? (
        <Card>
          <InlineError message="Your accounts could not be loaded. Check your connection and try again." onRetry={reload} />
        </Card>
      ) : empty ? (
        <Card>
          <EmptyState
            icon="business-outline"
            title="No accounts linked yet"
            body="Link a bank, card or investment account and its balance appears here, your net worth is tracked from day to day, and new transactions arrive on their own."
            action="Link an account"
            onAction={linkAccount}
          />
        </Card>
      ) : (
        <>
          {error ? <InlineError message="Your accounts could not be refreshed. These are the balances from the last time they loaded." onRetry={reload} /> : null}

          {banks
            .filter((b) => b.broken)
            .map((bank) => (
              <Banner
                key={bank.id}
                tone="warn"
                icon="alert-circle-outline"
                title={bank.revoked ? `${bank.name} is no longer connected` : `${bank.name} needs you to sign in again`}
                body={brokenBody(bank)}
                action={bank.revoked ? 'Link again' : 'Reconnect'}
                onAction={() => repair(bank)}
              />
            ))}

          <NetWorthCard accounts={accounts} history={history} range={range} onRange={setRange} narrow={narrow} />

          <Columns style={{ alignItems: 'flex-start' }}>
            <View style={[col(3, 540), { gap: narrow ? 16 : 20 }]}>
              {groups.length === 0 ? (
                <Card>
                  <EmptyState
                    title="None of the accounts are yours alone"
                    body="Just me shows the accounts you linked. Switch to Household to see every account."
                  />
                </Card>
              ) : (
                groups.map((group) => (
                  <GroupCard
                    key={group.key}
                    group={group}
                    narrow={narrow}
                    stale={stale}
                    onOpen={openAccount}
                    ownerOf={(a) =>
                      household.isCouple && a.user_id != null && String(a.user_id) !== household.userId ? memberFirstName(household, a.user_id) : null
                    }
                  />
                ))
              )}
            </View>

            <View style={[col(1, 290), { gap: narrow ? 16 : 20 }]}>
              {banks.length > 0 || linksError ? (
                <Card style={{ paddingBottom: 10 }}>
                  <H2 style={{ marginBottom: 8 }}>Bank connections</H2>
                  {linksError ? <InlineError message="The state of your bank connections could not be loaded." onRetry={reload} /> : null}
                  {banks.map((bank) => (
                    <ConnectionRow key={bank.id} bank={bank} />
                  ))}
                  <View style={styles.cardLink}>
                    <TextLink label="Manage connections" onPress={() => router.push('/linked-accounts')} />
                  </View>
                </Card>
              ) : null}

              {slices.length > 1 ? <AllocationCard slices={slices} /> : null}
            </View>
          </Columns>

          {narrow ? <Button label="Link an account" variant="secondary" block onPress={linkAccount} /> : null}
        </>
      )}
    </Page>
  );
}

/** "Car loan balance last updated Dec 12." for the accounts a broken bank link feeds. */
function brokenBody(bank: Connection): string {
  if (bank.accounts.length === 0) return 'Balances from this bank are not updating.';
  const names = bank.accounts.map((a) => a.name);
  const list = names.length <= 2 ? names.join(' and ') : `${names.length} accounts`;
  const when = bank.lastUpdated ? formatDay(bank.lastUpdated) : '';
  const noun = names.length === 1 ? 'balance' : names.length === 2 ? 'balances' : 'have balances';
  return when ? `${list} ${noun} last updated ${when}.` : `${list} ${names.length === 1 ? 'balance is' : 'balances are'} not updating.`;
}

// ─── Net worth ──────────────────────────────────────────────────

function NetWorthCard({
  accounts,
  history,
  range,
  onRange,
  narrow,
}: {
  accounts: Account[];
  history: HistoryPoint[] | null;
  range: Range;
  onRange: (r: Range) => void;
  narrow: boolean;
}) {
  const total = netWorth(accounts);
  const { assets, debts } = assetsAndDebts(accounts);
  const change = history ? historyChange(history) : null;

  const figure = (
    <View>
      <Text style={[t.body, t.medium, { color: web.muted }]}>Net worth</Text>
      <Text style={[t.hero, narrow ? styles.heroNarrow : styles.hero]} numberOfLines={1} adjustsFontSizeToFit>
        {formatRound(total)}
      </Text>
      {change ? (
        <Text style={[t.body, t.strong, change.change > 0 ? t.pos : change.change < 0 ? t.neg : { color: web.muted }]}>
          {change.change === 0
            ? `No change since ${calendarDay(change.first.date)}`
            : `${change.change > 0 ? 'Up' : 'Down'} ${formatRound(Math.abs(change.change))} since ${calendarDay(change.first.date)}`}
        </Text>
      ) : null}
    </View>
  );

  const split = (
    <View>
      {assets + debts > 0 ? (
        <View role="img" aria-label={`Assets ${formatRound(assets)}, debts ${formatRound(debts)}`} style={styles.splitBar}>
          {assets > 0 ? <View style={[styles.splitPart, { flexGrow: assets, backgroundColor: web.accent }]} /> : null}
          {debts > 0 ? <View style={[styles.splitPart, { flexGrow: debts, backgroundColor: web.inkMuted }]} /> : null}
        </View>
      ) : null}
      <View style={styles.splitLegend}>
        <View>
          <View style={styles.legendLabel}>
            <View aria-hidden style={[styles.swatch, { backgroundColor: web.accent }]} />
            <Text style={t.meta}>Assets</Text>
          </View>
          <Text style={[styles.splitValue, t.num]}>{formatRound(assets)}</Text>
        </View>
        <View>
          <View style={styles.legendLabel}>
            <View aria-hidden style={[styles.swatch, { backgroundColor: web.inkMuted }]} />
            <Text style={t.meta}>Debts</Text>
          </View>
          <Text style={[styles.splitValue, t.num]}>{formatRound(debts)}</Text>
        </View>
      </View>
    </View>
  );

  const rangeControl = <SegmentedControl label="Range of the net worth chart" options={RANGES} value={range} onChange={onRange} style={narrow ? { alignSelf: 'stretch' } : { alignSelf: 'flex-end' }} />;
  const chart = <NetWorthChart history={history} height={narrow ? 80 : 170} />;

  if (narrow) {
    return (
      <Card pad={20} style={{ gap: 12 }}>
        {figure}
        {chart}
        {rangeControl}
        {split}
      </Card>
    );
  }
  return (
    <Card pad={24} style={styles.netWorth}>
      <View style={[col(1, 280), { gap: 22 }]}>
        {figure}
        {split}
      </View>
      <View style={[col(2, 420), { gap: 8 }]}>
        {rangeControl}
        {chart}
      </View>
    </Card>
  );
}

/** The net worth line. The figures it draws are also said in words, for screen readers and beneath it. */
function NetWorthChart({ history, height }: { history: HistoryPoint[] | null; height: number }) {
  // react-native-svg cannot read CSS variables, so the chart takes the actual colours of the scheme.
  const palette = usePaperScheme() === 'dark' ? webDark : webLight;

  if (history === null) return <Skeleton height={height} radius={10} />;

  const paths = chartPaths(
    history.map((p) => p.total),
    CHART_W,
    CHART_H,
  );
  if (!paths) {
    return (
      <View style={[styles.chartEmpty, { minHeight: height }]}>
        <Text style={[t.meta, { textAlign: 'center' }]}>
          Net worth is recorded once a day when you open the app. The chart appears after the second day.
        </Text>
      </View>
    );
  }

  const first = history[0];
  const last = history[history.length - 1];
  const label = `Net worth from ${formatRound(first.total)} on ${calendarDay(first.date)} to ${formatRound(last.total)} on ${calendarDay(last.date)}, over ${history.length} recorded days`;

  return (
    <View>
      <View role="img" aria-label={label} style={{ height }}>
        <Svg width="100%" height={height} viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none">
          <Path d={`M0 40H${CHART_W}M0 80H${CHART_W}M0 120H${CHART_W}`} stroke={palette.line} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <Path d={paths.area} fill={palette.accentSoft} />
          <Path d={paths.line} fill="none" stroke={palette.accent} strokeWidth={2.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </Svg>
      </View>
      <View style={styles.axis}>
        <Text style={[t.micro, t.num]}>
          {calendarDay(first.date)} · {formatRound(first.total)}
        </Text>
        <Text style={[t.micro, t.num, t.right]}>
          {calendarDay(last.date)} · {formatRound(last.total)}
        </Text>
      </View>
    </View>
  );
}

// ─── Account groups ─────────────────────────────────────────────

function GroupCard({
  group,
  narrow,
  stale,
  onOpen,
  ownerOf,
}: {
  group: AccountGroup;
  narrow: boolean;
  stale: Set<string>;
  onOpen: (a: Account) => void;
  ownerOf: (a: Account) => string | null;
}) {
  // What is owed shows with a minus, in the neg colour, under a heading that says what it is.
  const total = group.isDebt ? -group.total : group.total;
  const heading = (
    <View style={[styles.groupHead, narrow && styles.groupHeadNarrow]}>
      <H2 style={narrow ? { fontSize: 17 } : undefined}>{group.title}</H2>
      <Text style={[t.body, t.strong, t.num, total < 0 && t.neg]}>{formatRound(total)}</Text>
    </View>
  );
  const rows = group.accounts.map((a, i) => (
    <AccountRow key={a.id} account={a} first={narrow && i === 0} narrow={narrow} stale={stale.has(a.id)} owner={ownerOf(a)} onOpen={onOpen} />
  ));

  if (narrow) {
    return (
      <View>
        {heading}
        <Card style={styles.groupCardNarrow}>{rows}</Card>
      </View>
    );
  }
  return (
    <Card style={styles.groupCard}>
      {heading}
      {rows}
    </Card>
  );
}

function AccountRow({
  account,
  first,
  narrow,
  stale,
  owner,
  onOpen,
}: {
  account: Account;
  first: boolean;
  narrow: boolean;
  stale: boolean;
  owner: string | null;
  onOpen: (a: Account) => void;
}) {
  const balance = signedBalance(account);
  const owed = balance < 0;
  const money = formatMoney(balance);
  const where = heldAt(account);
  const updated = stale && account.updated_at ? `last updated ${formatDay(account.updated_at)}` : null;
  const meta = [where, updated].filter(Boolean).join(' · ');
  const spoken = [account.name, where, owner ? `${owner}'s account` : null, owed ? `${formatMoney(-balance)} owed` : `balance ${money}`, updated]
    .filter(Boolean)
    .join(', ');

  return (
    <ListRow first={first} onPress={() => onOpen(account)} label={spoken} style={narrow ? styles.rowNarrow : styles.row}>
      <View aria-hidden style={[styles.mark, narrow && styles.markNarrow]}>
        <Text style={styles.markText}>{initials(account.name)}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={[t.body, t.strong]} numberOfLines={1}>
          {account.name}
        </Text>
        {meta ? (
          <Text style={[t.meta, stale && t.warn]} numberOfLines={narrow ? 2 : 1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {owner ? <StatusTag tone="neutral" label={`${owner}'s`} /> : null}
      <Text style={[styles.balance, t.num, owed && t.neg]}>{money}</Text>
    </ListRow>
  );
}

// ─── Side column ────────────────────────────────────────────────

function ConnectionRow({ bank }: { bank: Connection }) {
  const count = `${bank.accounts.length} ${bank.accounts.length === 1 ? 'account' : 'accounts'}`;
  const synced = syncLabel([bank.lastUpdated]);
  const when = bank.broken
    ? bank.lastUpdated
      ? `last updated ${formatDay(bank.lastUpdated)}`
      : null
    : synced
      ? synced.text.charAt(0).toLowerCase() + synced.text.slice(1)
      : null;
  return (
    <View style={styles.connection}>
      <View aria-hidden style={[styles.dot, { backgroundColor: bank.broken ? web.warnFill : web.posFill }]} />
      <View style={styles.rowText}>
        <Text style={[t.body, t.medium]} numberOfLines={1}>
          {bank.name}
        </Text>
        <Text style={[t.meta, bank.broken && t.warn]}>{[count, when].filter(Boolean).join(' · ')}</Text>
      </View>
      <StatusTag tone={bank.broken ? 'warn' : 'pos'} label={bank.revoked ? 'Disconnected' : bank.broken ? 'Sign in again' : 'Connected'} />
    </View>
  );
}

const SLICE_COLOUR: Record<GroupKey, string> = { investments: web.ink, cash: web.posFill, other: web.inkMuted, debts: web.inkMuted };

function AllocationCard({ slices }: { slices: { key: GroupKey; label: string; pct: number }[] }) {
  return (
    <Card>
      <H2>Where your assets sit</H2>
      <View role="img" aria-label={slices.map((s) => `${s.label} ${s.pct}%`).join(', ')} style={[styles.splitBar, { marginTop: 14 }]}>
        {slices.map((s) => (
          <View key={s.key} style={[styles.splitPart, { flexGrow: Math.max(s.pct, 1), backgroundColor: SLICE_COLOUR[s.key] }]} />
        ))}
      </View>
      {slices.map((s, i) => (
        <View key={s.key} style={[styles.sliceRow, { paddingTop: i === 0 ? 12 : 8 }]}>
          <View style={styles.legendLabel}>
            <View aria-hidden style={[styles.swatch, { backgroundColor: SLICE_COLOUR[s.key] }]} />
            <Text style={t.body}>{s.label}</Text>
          </View>
          <Text style={[t.body, t.strong, t.num]}>{s.pct}%</Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  sync: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  syncText: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  netWorth: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 24, columnGap: 40 },
  hero: { fontSize: 48, lineHeight: 56 },
  heroNarrow: { fontSize: 40, lineHeight: 46 },
  splitBar: { flexDirection: 'row', gap: 3, height: 12, borderRadius: 4, overflow: 'hidden' },
  splitPart: { flexShrink: 1, flexBasis: 0, height: 12 },
  splitLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 32, rowGap: 8, marginTop: 12 },
  legendLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  splitValue: { color: web.text, fontSize: 17, lineHeight: 24, fontWeight: '600' },
  chartEmpty: { alignItems: 'center', justifyContent: 'center', padding: 16, borderRadius: 10, backgroundColor: web.surface2 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 6 },

  groupCard: { paddingTop: 20, paddingBottom: 8 },
  groupCardNarrow: { paddingVertical: 0, paddingHorizontal: 16 },
  groupHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 8 },
  groupHeadNarrow: { paddingHorizontal: 4, marginBottom: 6 },
  row: { gap: 14 },
  rowNarrow: { gap: 12, minHeight: 68, paddingVertical: 10 },
  rowText: { flex: 1, minWidth: 0 },
  mark: { width: 36, height: 36, borderRadius: 10, backgroundColor: web.line, alignItems: 'center', justifyContent: 'center' },
  markNarrow: { width: 38, height: 38, borderRadius: 11, backgroundColor: web.surface2, borderWidth: 1, borderColor: web.border },
  markText: { color: web.text2, fontSize: 12, fontWeight: '700' },
  balance: { color: web.text, fontSize: 15, lineHeight: 20, fontWeight: '600', textAlign: 'right', flexShrink: 0 },

  connection: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line },
  dot: { width: 8, height: 8, borderRadius: 4 },
  cardLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', borderTopWidth: 0 },
  sliceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
});
