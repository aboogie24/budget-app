// components/web/WebOverview.tsx
//
// The web Overview (docs/design/specs/web-redesign-handoff.md). One number first: what is left
// to spend this month, after the bills still due and the money set aside for goals. Then what
// needs attention, net worth, six months of cash flow, budgets, what is coming up and the
// latest activity. Posted money is drawn solid; expected money is dashed and prefixed "~".
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import Svg, { Path } from 'react-native-svg';
import { loadCoupleFlowDashboard, type DashboardLoadResult } from '@/components/dashboard/loadCoupleFlowDashboard';
import { fetchAccountBalances, type AttentionItem } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { assetsAndDebts, cashFlowByMonth, monthTotals, type LedgerAccount } from '@/utils/ledger';
import { usePaperScheme } from '@/utils/paperScheme';
import { needsReview } from '@/utils/reviewQueue';
import { web } from '@/utils/webLayout';
import { webDark, webLight } from '@/utils/webPalette';
import { inScope, useWebScope } from '@/utils/webScope';
import { budgetRows, type BudgetRow, type Category, type Summary } from './budgetRows';
import { formatMoney, formatRelativeDay, formatRound } from './format';
import { memberFirstName, useHousehold } from './household';
import { billsStillDue, comingUp, greeting, leftToSpend, monthProgress, type BillLike, type IncomeLike } from './overviewModel';
import {
  AttentionRow,
  Avatar,
  BudgetBar,
  Button,
  Card,
  CardHeader,
  Columns,
  DateChip,
  EmptyState,
  InlineError,
  ListRow,
  Page,
  PageHeader,
  SearchField,
  SkeletonCard,
  StatusTag,
  TextLink,
  col,
  t,
  useNarrow,
  type IconName,
  type Tone,
} from './ui';

type Tx = DashboardLoadResult['transactions'][number] & { user_verified?: boolean; match_confidence?: string | null; merchant_name?: string; name?: string };
type Goal = { effective_monthly?: number; user_id?: string | number | null };

type Loaded = {
  dash: DashboardLoadResult;
  accounts: LedgerAccount[];
  goals: Goal[];
  budgets: BudgetRow[];
};

const RECENT_COUNT = 5;
const CHART_HEIGHT = 150;

export default function WebOverview() {
  const router = useRouter();
  const narrow = useNarrow();
  // A wide window gets a right-hand rail, and the page then fills the window.
  const { width: windowWidth } = useWindowDimensions();
  const rail = windowWidth >= RAIL_MIN_WIDTH;
  const scope = useWebScope();
  const household = useHousehold();
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    const now = new Date();
    try {
      const dash = await loadCoupleFlowDashboard(scope, now.getMonth(), now.getFullYear());
      const userId = dash.userId;
      // Each of these fills one card; without it the rest of the page still shows.
      const [accounts, goals, summary, categories] = await Promise.all([
        fetchAccountBalances().catch(() => []),
        userId ? api.get<Goal[]>('/auth/savings-goals', { user_id: userId }).catch(() => []) : [],
        userId ? api.get<Summary>(`/auth/budgets/user/${userId}/summary`, { month: now.getMonth() + 1, year: now.getFullYear() }).catch(() => null) : null,
        userId ? api.get<Category[]>(`/auth/categories/user/${userId}`).catch(() => []) : [],
      ]);
      setData({
        dash,
        accounts: accounts as LedgerAccount[],
        goals: Array.isArray(goals) ? goals : [],
        budgets: budgetRows(summary || {}, Array.isArray(categories) ? categories : []),
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [scope]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const now = useMemo(() => new Date(), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstName = (household.userName || '').trim().split(/\s+/)[0];
  const title = firstName ? `${greeting(now)}, ${firstName}` : greeting(now);
  const dateLine = `${now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} · ${daysLeftText(now)}`;
  const search = () => {
    const q = query.trim();
    router.push((q ? `/transaction/list?q=${encodeURIComponent(q)}` : '/transaction/list') as Href);
  };

  const header = (
    <PageHeader title={title} sub={dateLine}>
      {narrow ? null : (
        <SearchField value={query} onChangeText={setQuery} onSubmit={search} placeholder="Search merchants, categories, amounts" label="Search transactions" style={styles.search} />
      )}
      {narrow ? null : <Button label="Add transaction" icon="add" onPress={() => router.push('/add-transaction')} />}
    </PageHeader>
  );

  if (!data) {
    return (
      <Page>
        {header}
        {failed ? (
          <Card>
            <InlineError message="Your overview did not load. Check your connection and try again." onRetry={load} />
          </Card>
        ) : (
          <>
            <Columns>
              <SkeletonCard rows={4} style={col(2, 460)} />
              <SkeletonCard rows={3} style={col(1, 320)} />
            </Columns>
            <Columns>
              <SkeletonCard rows={3} style={col(1, 340)} />
              <SkeletonCard rows={3} style={col(2, 460)} />
            </Columns>
          </>
        )}
      </Page>
    );
  }

  const { dash, accounts, goals, budgets } = data;
  const userId = dash.userId;
  const mine = scope === 'me' || !household.isCouple;
  const transactions = inScope(dash.transactions as Tx[], scope, userId);
  const bills = inScope(dash.billsData as BillLike[], scope, userId);
  const month = monthTotals(transactions, now);
  const goalsMonthly = inScope(goals, scope, userId).reduce((sum, g) => sum + (g.effective_monthly || 0), 0);
  const lts = leftToSpend({ income: month.income, spent: month.spent, due: billsStillDue(bills), goals: goalsMonthly }, now);
  const monthName = now.toLocaleDateString('en-US', { month: 'long' });
  const isEmpty = dash.transactions.length === 0 && dash.budgetsData.length === 0 && accounts.length === 0;

  const flow = cashFlowByMonth(transactions, 6, now);
  const peak = Math.max(1, ...flow.map((m) => Math.max(m.income, m.spent)));
  const kept = flow.reduce((sum, m) => sum + m.saved, 0) / flow.length;
  const { assets, debts } = assetsAndDebts(accounts);
  const budgeted = budgets.filter((b) => b.budgetId && b.budgeted > 0).slice(0, 5);
  const today = monthProgress(now);
  const upcoming = comingUp(bills, dash.budgetsData as IncomeLike[], now).slice(0, 5);
  const upcomingDue = upcoming.filter((u) => u.kind === 'bill').reduce((s, u) => s + u.amount, 0);
  const upcomingIn = upcoming.filter((u) => u.kind === 'income').reduce((s, u) => s + u.amount, 0);
  const recent = [...transactions].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, RECENT_COUNT);
  const toReview = transactions.filter(needsReview).length;

  if (isEmpty) {
    return (
      <Page>
        {header}
        <GettingStarted onGo={(href) => router.push(href)} />
      </Page>
    );
  }

  const heroCard = (
    <Card style={[!rail && col(2, 460), { gap: 18 }]} pad={narrow ? 18 : 26}>
      <View style={styles.tagRow}>
        <StatusTag {...statusOf(lts.left, lts.income)} />
        <Text style={t.muted}>
          {monthName}, {mine ? 'just you' : 'household'}
        </Text>
      </View>
      <View>
        <Text style={[t.muted, t.medium]}>Left to spend this month</Text>
        <Text style={[t.hero, narrow && t.heroNarrow, lts.left < 0 && t.neg]} numberOfLines={1} adjustsFontSizeToFit>
          {formatRound(lts.left)}
        </Text>
        <Text style={[t.body2, styles.heroLine]}>{heroLine(lts, now)}</Text>
      </View>
      <LeftToSpendBar lts={lts} />
    </Card>
  );

  const attentionCard = (
    <Card style={[!rail && col(1, 320), { gap: 0 }]}>
      <CardHeader title="Needs your attention" />
      <Attention items={dash.attention} toReview={toReview} overBecause={lts.overBecause} onDone={load} />
    </Card>
  );

  const netWorthCard = (
    <Card style={col(1, 340)}>
      <CardHeader title="Net worth" action="Accounts" onAction={() => router.push('/accounts')} />
      {accounts.length === 0 ? (
        <EmptyState title="No accounts linked yet" body="Link a bank account and your balances and net worth show here." action="Link an account" onAction={() => router.push('/link-account')} />
      ) : (
        <>
          <Text style={[t.figure, { fontSize: 34, lineHeight: 40 }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatRound(assets - debts)}
          </Text>
          <NetWorthTrend history={dash.netWorthHistory} />
          <View style={styles.assetRow}>
            <View>
              <Text style={t.meta}>Assets</Text>
              <Text style={[t.body, t.strong, t.num]}>{formatRound(assets)}</Text>
            </View>
            <View>
              <Text style={t.meta}>Debts</Text>
              <Text style={[t.body, t.strong, t.num]}>{formatRound(debts)}</Text>
            </View>
          </View>
        </>
      )}
    </Card>
  );

  const flowCard = (
    <Card style={col(2, 460)}>
      <View style={styles.flowHead}>
        <Text role="heading" aria-level={2} style={t.h2}>
          Cash flow
        </Text>
        <View style={styles.legend}>
          <View aria-hidden style={[styles.dot, { backgroundColor: web.accent }]} />
          <Text style={t.meta}>Income</Text>
          <View aria-hidden style={[styles.dot, { backgroundColor: web.inkMuted, marginLeft: 10 }]} />
          <Text style={t.meta}>Spent</Text>
        </View>
      </View>
      <View style={styles.chart}>
        {flow.map((m) => (
          <View
            key={m.month.toISOString()}
            role="img"
            aria-label={`${m.label}: income ${formatRound(m.income)}, spent ${formatRound(m.spent)}, ${m.saved < 0 ? 'short' : 'kept'} ${formatRound(Math.abs(m.saved))}`}
            style={styles.chartMonth}
          >
            <Text style={[t.micro, t.strong, t.num, { color: m.saved < 0 ? web.negFill : web.pos }]} numberOfLines={1}>
              {m.income === 0 && m.spent === 0 ? ' ' : formatRound(m.saved, { sign: true })}
            </Text>
            <View style={styles.bars}>
              <View style={[styles.bar, { height: Math.max(2, (m.income / peak) * CHART_HEIGHT), backgroundColor: web.accent }]} />
              <View style={[styles.bar, { height: Math.max(2, (m.spent / peak) * CHART_HEIGHT), backgroundColor: web.inkMuted }]} />
            </View>
            <Text style={t.micro}>{m.label}</Text>
          </View>
        ))}
      </View>
      <Text style={[t.body2, styles.flowNote]}>
        {kept >= 0 ? 'You kept an average of ' : 'You were short by an average of '}
        <Text style={t.strong}>{formatRound(Math.abs(kept))} a month</Text> over the last six. {monthName} is partial.
      </Text>
    </Card>
  );

  const budgetsCard = (
    <Card style={col(1, 380)}>
      <CardHeader title="Budgets" action="All budgets" onAction={() => router.push('/(tabs)/budget')} sub={budgeted.length ? `The line marks today, ${today}% through the month` : undefined} />
      {budgeted.length === 0 ? (
        <EmptyState title="No budgets yet" body="Set a limit for a few categories and this card shows how each is doing." action="Start with a few budgets" onAction={() => router.push('/(tabs)/budget')} />
      ) : (
        <View style={{ gap: 16 }}>
          {budgeted.map((b) => {
            const pct = b.budgeted > 0 ? (b.spent / b.budgeted) * 100 : 0;
            const over = b.remaining < 0;
            const close = !over && pct >= 90;
            const left = over ? `${formatRound(-b.remaining)} over` : `${formatRound(b.remaining)} left`;
            return (
              <View key={b.key}>
                <View style={styles.budgetLine}>
                  <Text style={[t.body, t.medium, { flexShrink: 1 }]} numberOfLines={1}>
                    {b.name}
                  </Text>
                  <Text style={[t.body, t.medium, t.num, { color: over ? web.neg : close ? web.warn : web.text2 }]}>{left}</Text>
                </View>
                <View style={{ marginTop: 7 }}>
                  <BudgetBar pct={pct} todayPct={today} label={`${b.name}: ${formatRound(b.spent)} of ${formatRound(b.budgeted)} spent, ${left}`} />
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Card>
  );

  const comingCard = (
    <Card style={rail ? undefined : col(1, 380)}>
      <CardHeader
        title="Coming up"
        action="Calendar"
        onAction={() => router.push('/bills')}
        sub={
          upcoming.length
            ? `Next 14 days · ${formatRound(upcomingDue, { estimate: true })} still due${upcomingIn > 0 ? `, ${formatRound(upcomingIn)} expected in` : ''}`
            : undefined
        }
      />
      {upcoming.length === 0 ? (
        <EmptyState title="Nothing due in the next 14 days" body="Bills you add show here before they are due, and expected pay shows beside them." action="Add a bill" onAction={() => router.push('/bills')} />
      ) : (
        upcoming.map((u) => (
          <ListRow key={u.key} style={{ paddingVertical: 10 }}>
            <DateChip month={u.date.toLocaleDateString('en-US', { month: 'short' })} day={String(u.date.getDate())} state={u.kind === 'income' ? 'income' : 'due'} />
            <View style={styles.flexText}>
              <Text style={[t.body, t.medium]} numberOfLines={1}>
                {u.name}
              </Text>
              <Text style={t.meta}>
                {u.meta} · {u.date.toLocaleDateString('en-US', { weekday: 'long' })}
              </Text>
            </View>
            <Text style={[t.body, t.medium, t.num, u.kind === 'income' && t.pos]}>
              {u.kind === 'income' ? formatRound(u.amount, { sign: true, estimate: true }) : formatRound(u.amount, { estimate: true })}
            </Text>
          </ListRow>
        ))
      )}
    </Card>
  );

  const recentCard = (
    <Card style={[rail && col(1, 380), { paddingBottom: 10 }]}>
      <CardHeader title="Recent activity" action="All transactions" onAction={() => router.push('/transaction/list')} />
      {recent.length === 0 ? (
        <EmptyState title="No transactions yet" body="Add one by hand, or link a bank and they arrive on their own." action="Add transaction" onAction={() => router.push('/add-transaction')} />
      ) : (
        recent.map((tx) => {
          const income = tx.type === 'income';
          const amount = Math.abs(tx.amount || 0);
          const who = household.isCouple ? memberFirstName(household, tx.user_id) : null;
          return (
            <ListRow key={tx.id} onPress={() => router.push(`/transaction/${tx.id}` as Href)} style={styles.recentRow}>
              {household.isCouple ? <Avatar name={who} /> : null}
              <View style={styles.recentName}>
                <Text style={[t.body, t.medium]} numberOfLines={1}>
                  {tx.merchant_name || tx.name || tx.note || 'Transaction'}
                </Text>
                <Text style={t.meta} numberOfLines={1}>
                  {[formatRelativeDay(tx.date, now), tx.source === 'manual' ? 'Added by hand' : tx.source ? 'From your bank' : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {narrow ? null : (
                <Text style={[t.body2, styles.recentCategory]} numberOfLines={1}>
                  {tx.category_name || 'No category'}
                </Text>
              )}
              <Text style={[t.body, t.strong, t.num, styles.recentAmount, income && t.pos]}>{formatMoney(income ? amount : -amount, { sign: true })}</Text>
            </ListRow>
          );
        })
      )}
    </Card>
  );

  return (
    <Page fluid={rail}>
      {header}
      {failed ? <InlineError message="Could not refresh. Showing what loaded last." onRetry={load} /> : null}
      {narrow ? <SearchField value={query} onChangeText={setQuery} onSubmit={search} placeholder="Search transactions" label="Search transactions" /> : null}

      {rail ? (
        <View style={styles.railRow}>
          <View style={styles.railMain}>
            {heroCard}
            <Columns>
              {netWorthCard}
              {flowCard}
            </Columns>
            <Columns>
              {budgetsCard}
              {recentCard}
            </Columns>
          </View>
          <View style={[styles.rail, windowWidth < RAIL_WIDE_WIDTH && styles.railSlim]}>
            {attentionCard}
            {comingCard}
          </View>
        </View>
      ) : (
        <>
          <Columns style={styles.top}>
            {heroCard}
            {attentionCard}
          </Columns>
          <Columns>
            {netWorthCard}
            {flowCard}
          </Columns>
          <Columns>
            {budgetsCard}
            {comingCard}
          </Columns>
          {recentCard}
        </>
      )}
    </Page>
  );
}

function daysLeftText(now: Date): string {
  const left = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  if (left === 0) return 'last day of the month';
  return `${left} ${left === 1 ? 'day' : 'days'} left in the month`;
}

function statusOf(left: number, income: number): { tone: Tone; label: string; icon: IconName } {
  if (left < 0) return { tone: 'neg', label: 'Over', icon: 'alert-circle-outline' };
  if (income > 0 && left / income < 0.05) return { tone: 'warn', label: 'Tight', icon: 'alert-circle-outline' };
  return { tone: 'pos', label: 'On track', icon: 'checkmark' };
}

function heroLine(l: ReturnType<typeof leftToSpend>, now: Date): string {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (l.income === 0 && l.spent === 0) return 'No income or spending recorded yet this month.';
  if (l.left < 0) {
    const why = l.overBecause === 'spent' ? 'Spending has passed this month’s income.' : l.overBecause === 'due' ? 'The bills still due take it past this month’s income.' : 'What is set aside for goals takes it past this month’s income.';
    return `${why} You are ${formatRound(-l.left)} over.`;
  }
  const after = 'After the bills still due and what you set aside for goals.';
  if (l.daysLeft <= 1) return `${after} That is for today, the last day of the month.`;
  return `${after} That is about ${formatRound(l.perDay)} a day until the ${last}${ordinal(last)}.`;
}

function ordinal(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return 'th';
  return n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
}

/** The four-part bar: spent, bills still due (dashed), goals, left. Its label states the amounts. */
function LeftToSpendBar({ lts }: { lts: ReturnType<typeof leftToSpend> }) {
  const left = Math.max(0, lts.left);
  const total = lts.spent + lts.due + lts.goals + left;
  const label = `Income ${formatRound(lts.income)}: spent ${formatRound(lts.spent)}, still due ${formatRound(lts.due)}, goals ${formatRound(lts.goals)}, left ${formatRound(lts.left)}`;
  const parts: { key: string; label: string; value: string; amount: number; style: object }[] = [
    { key: 'spent', label: 'Spent so far', value: formatRound(lts.spent), amount: lts.spent, style: { backgroundColor: web.ink } },
    { key: 'due', label: 'Bills still due', value: formatRound(lts.due, { estimate: true }), amount: lts.due, style: styles.hatch },
    { key: 'goals', label: 'Set aside for goals', value: formatRound(lts.goals), amount: lts.goals, style: { backgroundColor: web.accent } },
    { key: 'left', label: 'Left to spend', value: formatRound(lts.left), amount: left, style: { backgroundColor: web.posFill } },
  ];
  return (
    <View>
      <View role="img" aria-label={label} style={styles.split}>
        {total > 0 ? parts.filter((p) => p.amount > 0).map((p) => <View key={p.key} style={[{ flexGrow: p.amount, flexBasis: 0 }, p.style]} />) : <View style={{ flex: 1, backgroundColor: web.line }} />}
      </View>
      <View style={styles.splitLegend}>
        {parts.map((p) => (
          <View key={p.key} style={styles.legendItem}>
            <View aria-hidden style={[styles.swatch, p.style]} />
            <View>
              <Text style={t.meta}>{p.label}</Text>
              <Text style={[t.body, t.strong, t.num]}>{p.value}</Text>
            </View>
          </View>
        ))}
        <View style={styles.legendIncome}>
          <Text style={[t.meta, t.right]}>Income this month</Text>
          <Text style={[t.body, t.strong, t.num, t.right]}>{formatRound(lts.income)}</Text>
        </View>
      </View>
    </View>
  );
}

const ATTENTION_ICON: Record<string, { tone: Tone; icon: IconName }> = {
  reconnect: { tone: 'warn', icon: 'link-outline' },
  mark_paid: { tone: 'accent', icon: 'calendar-outline' },
  review: { tone: 'warn', icon: 'list-outline' },
  open_budget: { tone: 'neg', icon: 'alert-outline' },
  ai_categorize: { tone: 'accent', icon: 'pricetags-outline' },
  ask_ai: { tone: 'accent', icon: 'chatbox-outline' },
  navigate: { tone: 'accent', icon: 'arrow-forward-outline' },
};

/** Each row links to where the problem is fixed. */
function Attention({ items, toReview, overBecause, onDone }: { items: AttentionItem[]; toReview: number; overBecause: string | null; onDone: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (item: AttentionItem) => {
    if (busy) return;
    setError(null);
    switch (item.action) {
      case 'reconnect': {
        const id = item.payload?.enrollment_id;
        router.push((id ? `/link-account?enrollment_id=${encodeURIComponent(String(id))}` : '/link-account') as Href);
        return;
      }
      case 'mark_paid': {
        if (!item.payload?.bill_id) return router.push('/bills');
        setBusy(item.id);
        try {
          await api.post(`/auth/bills/${item.payload.bill_id}/pay`, { amount: item.payload.amount });
          onDone();
        } catch {
          setError('That bill could not be marked as paid. Try again from Bills.');
        } finally {
          setBusy(null);
        }
        return;
      }
      case 'review':
      case 'ai_categorize':
        return router.push('/transactions/review' as Href);
      case 'open_budget':
        return router.push('/(tabs)/budget');
      case 'navigate':
        if (item.payload?.href) return router.push(String(item.payload.href) as Href);
        return;
      default: {
        const seed = String(item.payload?.seed || `Help me with this: "${item.title}"${item.body ? `. ${item.body}` : ''}. What should we do?`);
        return router.push({ pathname: '/(tabs)/ai-chat', params: { seed } } as unknown as Href);
      }
    }
  };

  // The to-review count comes from the transactions themselves; drop the server's copy of it.
  const rest = [...items].filter((i) => i.action !== 'review').sort((a, b) => a.priority - b.priority).slice(0, toReview > 0 ? 3 : 4);

  if (toReview === 0 && rest.length === 0 && !overBecause) {
    return (
      <View style={styles.allClear}>
        <StatusTag tone="pos" label="All clear" icon="checkmark" />
        <Text style={t.meta}>Nothing needs you right now. Bills, budgets and new transactions show here when they do.</Text>
      </View>
    );
  }

  return (
    <View>
      {error ? <InlineError message={error} /> : null}
      {overBecause ? (
        <AttentionRow
          tone="neg"
          icon="alert-outline"
          title="This month is overcommitted"
          sub={overBecause === 'spent' ? 'Spending is past this month’s income.' : overBecause === 'due' ? 'Bills still due take it past this month’s income.' : 'Goal contributions take it past this month’s income.'}
          action={overBecause === 'goals' ? 'Review goals' : overBecause === 'due' ? 'See bills' : 'Adjust budgets'}
          onPress={() => router.push(overBecause === 'goals' ? '/(tabs)/goals' : overBecause === 'due' ? '/bills' : '/(tabs)/budget')}
        />
      ) : null}
      {toReview > 0 ? (
        <AttentionRow
          tone="warn"
          mark={toReview > 99 ? '99+' : String(toReview)}
          title={toReview === 1 ? 'Transaction to review' : 'Transactions to review'}
          sub="Check the category the app chose for each."
          action="Review now"
          onPress={() => router.push('/transactions/review' as Href)}
        />
      ) : null}
      {rest.map((item) => {
        const look = ATTENTION_ICON[item.action] ?? ATTENTION_ICON.ask_ai;
        return <AttentionRow key={item.id} tone={look.tone} icon={look.icon} title={item.title} sub={item.body} action={busy === item.id ? 'Working…' : item.cta_label} onPress={() => act(item)} />;
      })}
    </View>
  );
}

/** The net worth line over the saved snapshots, and how it moved across them. */
function NetWorthTrend({ history }: { history: { date: string; total: number }[] }) {
  const scheme = usePaperScheme();
  const palette = scheme === 'dark' ? webDark : webLight;
  const [width, setWidth] = useState(0);
  // A line needs two points; a new account has one snapshot.
  if (history.length < 2) return <Text style={[t.meta, { marginTop: 4 }]}>The trend line appears once there are a few days of balances.</Text>;
  const first = history[0];
  const last = history[history.length - 1];
  const change = last.total - first.total;
  const min = Math.min(...history.map((h) => h.total));
  const max = Math.max(...history.map((h) => h.total));
  const span = max - min || 1;
  const H = 84;
  const pts = history.map((h, i) => [(i / (history.length - 1)) * width, 6 + (1 - (h.total - min) / span) * (H - 12)] as const);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return (
    <View>
      <Text style={[t.meta, t.strong, { color: change < 0 ? web.neg : web.pos }]}>
        {change === 0 ? 'No change' : `${change > 0 ? 'Up' : 'Down'} ${formatRound(Math.abs(change))}`} since {day(first.date)}
      </Text>
      <View
        role="img"
        aria-label={`Net worth from ${formatRound(first.total)} on ${day(first.date)} to ${formatRound(last.total)} on ${day(last.date)}`}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: H, marginTop: 14 }}
      >
        {width > 0 ? (
          <Svg width={width} height={H}>
            <Path d={`${line} L${width} ${H} L0 ${H} Z`} fill={palette.accentSoft} />
            <Path d={line} fill="none" stroke={palette.accent} strokeWidth={2.5} />
          </Svg>
        ) : null}
      </View>
      <View style={styles.axis}>
        <Text style={t.micro}>{day(first.date)}</Text>
        <Text style={t.micro}>{day(last.date)}</Text>
      </View>
    </View>
  );
}

/** A new household: the steps that fill the overview, in place of empty cards. */
function GettingStarted({ onGo }: { onGo: (href: Href) => void }) {
  const steps: { title: string; body: string; action: string; href: Href; icon: IconName }[] = [
    { title: 'Link a bank account', body: 'Balances, net worth and new transactions then arrive on their own.', action: 'Link an account', href: '/link-account', icon: 'business-outline' },
    { title: 'Add a transaction', body: 'Or start by hand: one entry is enough to see the month take shape.', action: 'Add transaction', href: '/add-transaction', icon: 'add-outline' },
    { title: 'Start with a few budgets', body: 'A limit on two or three categories is what "left to spend" is measured against.', action: 'Set budgets', href: '/(tabs)/budget', icon: 'pie-chart-outline' },
    { title: 'Add your bills', body: 'What is still due this month is taken off before anything counts as spare.', action: 'Add a bill', href: '/bills', icon: 'calendar-outline' },
  ];
  return (
    <Card>
      <CardHeader title="Your overview is filling in" sub="Each step fills one part of this page. Do them in any order." />
      {steps.map((s, i) => (
        <ListRow key={s.title} first={i === 0} style={styles.startRow}>
          <View style={styles.flexText}>
            <Text style={[t.body, t.strong]}>{s.title}</Text>
            <Text style={t.meta}>{s.body}</Text>
          </View>
          <Button label={s.action} variant={i === 0 ? 'primary' : 'secondary'} small onPress={() => onGo(s.href)} />
        </ListRow>
      ))}
      <View style={{ marginTop: 12, alignSelf: 'flex-start' }}>
        <TextLink label="Go through the guided setup instead" onPress={() => onGo('/onboarding')} small />
      </View>
    </Card>
  );
}

/** From this window width, Needs your attention and Coming up move into a right-hand rail. */
const RAIL_MIN_WIDTH = 1180;
/** From this window width the rail is its full width. */
const RAIL_WIDE_WIDTH = 1500;

const styles = StyleSheet.create({
  railRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 20 },
  railMain: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, gap: 20 },
  rail: { width: 400, flexShrink: 0, gap: 20 },
  railSlim: { width: 340 },
  // The hero keeps its own height instead of stretching to the card beside it.
  top: { alignItems: 'flex-start' },
  search: { flexGrow: 1, flexShrink: 1, flexBasis: 280, maxWidth: 380 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  heroLine: { fontSize: 15, lineHeight: 22, marginTop: 6, maxWidth: 520 },
  split: { flexDirection: 'row', gap: 3, height: 14, borderRadius: 4, overflow: 'hidden' },
  hatch: {
    backgroundImage: `repeating-linear-gradient(135deg, ${web.hatchA} 0 3px, ${web.hatchB} 3px 7px)`,
    outlineWidth: 1,
    outlineStyle: 'dashed',
    outlineColor: web.muted,
    outlineOffset: -1,
  } as object,
  splitLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 12, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  legendIncome: { marginLeft: 'auto' },
  swatch: { width: 10, height: 10, borderRadius: 3, marginTop: 5 },
  allClear: { gap: 10, paddingTop: 4 },
  assetRow: { flexDirection: 'row', gap: 24, marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: web.line },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  flowHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 3 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 20, flexGrow: 1 },
  chartMonth: { flex: 1, alignItems: 'center', gap: 8, minWidth: 0 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 5, height: CHART_HEIGHT },
  bar: { width: 22, maxWidth: '45%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  flowNote: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: web.line },
  budgetLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  flexText: { flex: 1, minWidth: 0 },
  recentRow: { gap: 14 },
  recentName: { flexGrow: 2, flexShrink: 1, flexBasis: 180, minWidth: 0 },
  recentCategory: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
  recentAmount: { flexBasis: 96, flexShrink: 0, textAlign: 'right' },
  startRow: { paddingVertical: 14, gap: 16 },
});
