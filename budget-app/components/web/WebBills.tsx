// components/web/WebBills.tsx
//
// "Bills and calendar" in a browser, at every width: what has been paid, what is still due and
// what is expected in, on a month grid (a week strip when narrow) and as a list. Posted money
// is solid; estimates are dashed and start with "~". Shown for both /bills and /calendar.
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { fetchUserTransactions } from '@/utils/api';
import { api, ApiError } from '@/utils/apiClient';
import { web } from '@/utils/webLayout';
import { inScope, useWebScope } from '@/utils/webScope';
import {
  addDays,
  agendaGroups,
  amountText,
  between,
  buildItems,
  dayKey,
  dayLabel,
  monthGrid,
  monthlyEquivalent,
  sameDay,
  startOfDay,
  statusOf,
  totals,
  weekdayDate,
  weekOf,
  type AgendaGroup,
  type Bill,
  type CalItem,
  type Payment,
  type Tx,
} from './billsModel';
import { formatMoney, formatRound } from './format';
import { memberFirstName, useHousehold } from './household';
import {
  Button,
  Card,
  CardHeader,
  col,
  Columns,
  DateChip,
  EmptyState,
  H2,
  IconButton,
  InlineError,
  Page,
  PageHeader,
  SegmentedControl,
  Sheet,
  Skeleton,
  SkeletonCard,
  StatCard,
  StatusTag,
  t,
  TextLink,
  useNarrow,
} from './ui';
import WebBillSheet, { type BillCategory, type BillDebt } from './WebBillSheet';

type Suggestion = {
  merchant_normalized: string;
  display_name: string;
  frequency: string;
  amount: number;
  amount_variance?: 'fixed' | 'approximate';
  due_day: number;
  category_id: string | null;
  category_name: string | null;
  occurrence_count: number;
};

type Loaded = { monthKey: string; bills: Bill[]; transactions: Tx[]; payments: Payment[] };

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** How far ahead "Next up" looks. */
const AHEAD_DAYS = 35;
const CELL_ROOM = 2;

const firstOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortMonth = (d: Date) => d.toLocaleDateString('en-US', { month: 'short' });

export default function WebBills() {
  const household = useHousehold();
  const scope = useWebScope();
  const narrow = useNarrow();

  const [now, setNow] = useState(() => new Date());
  const [month, setMonth] = useState(() => firstOfMonth(new Date()));
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [monthWhenNarrow, setMonthWhenNarrow] = useState(false);
  const [sheet, setSheet] = useState<{ bill: Bill | null } | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const [categories, setCategories] = useState<BillCategory[]>([]);
  const [debts, setDebts] = useState<BillDebt[]>([]);
  const request = useRef(0);

  const today = startOfDay(now);
  const monthKey = dayKey(month);
  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const isThisMonth = sameDay(month, firstOfMonth(today));
  const grid = useMemo(() => monthGrid(month.getFullYear(), month.getMonth()), [month]);
  // One range covers the grid on screen and the weeks ahead that "Next up" reads.
  const rangeStart = grid[0] < firstOfMonth(today) ? grid[0] : firstOfMonth(today);
  const aheadEnd = addDays(today, AHEAD_DAYS);
  const rangeEnd = grid[grid.length - 1] > aheadEnd ? grid[grid.length - 1] : aheadEnd;
  const rangeKeys = `${dayKey(rangeStart)}|${dayKey(rangeEnd)}`;

  const load = useCallback(async () => {
    const mine = ++request.current;
    const [start, end] = rangeKeys.split('|');
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const [bills, transactions, paid] = await Promise.all([
        api.get<Bill[]>('/auth/bills', { user_id: userId }),
        fetchUserTransactions(),
        // Which bills are paid for the periods on screen. Without it the bill list still knows
        // about the period that is open now.
        api.get<{ payments?: Payment[] }>('/auth/bill-payments', { start, end }).catch(() => ({ payments: [] as Payment[] })),
      ]);
      if (mine !== request.current) return;
      setNow(new Date());
      setData({ monthKey, bills: Array.isArray(bills) ? bills : [], transactions: transactions as Tx[], payments: Array.isArray(paid?.payments) ? paid.payments : [] });
      setFailed(false);
    } catch {
      if (mine === request.current) setFailed(true);
    }
  }, [monthKey, rangeKeys]);

  const loadSuggestions = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const found = await api.get<{ suggestions: Suggestion[] }>('/auth/bills/suggestions', { user_id: userId });
      setSuggestions(Array.isArray(found?.suggestions) ? found.suggestions : []);
    } catch {
      // The card is left out when suggestions cannot be read.
    }
  }, []);

  const loadPickers = useCallback(async () => {
    const userId = await api.getUserId();
    if (!userId) return;
    const [cats, userDebts] = await Promise.all([
      api.get<BillCategory[]>(`/auth/categories/user/${userId}`).catch(() => []),
      api.get<BillDebt[]>('/auth/debts', { user_id: userId }).catch(() => []),
    ]);
    setCategories(Array.isArray(cats) ? cats : []);
    setDebts(Array.isArray(userDebts) ? userDebts : []);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useFocusEffect(
    useCallback(() => {
      loadSuggestions();
      loadPickers();
    }, [loadSuggestions, loadPickers]),
  );

  const ready = !!data && data.monthKey === monthKey;

  const model = useMemo(() => {
    if (!data) return null;
    const bills = inScope(data.bills, scope, household.userId);
    const transactions = inScope(data.transactions, scope, household.userId);
    const [start, end] = rangeKeys.split('|').map((k) => new Date(`${k}T00:00:00`));
    const items = buildItems({ bills, transactions, payments: data.payments }, start, end, now);
    return { bills, items };
  }, [data, scope, household.userId, rangeKeys, now]);

  const items = model?.items ?? [];
  const gridItems = between(items, grid[0], grid[grid.length - 1]);
  const sum = totals(between(items, month, monthEnd));
  const groups = agendaGroups(gridItems, now);
  const nextUp = items.filter((i) => i.kind === 'due' && !i.lapsed && i.date <= aheadEnd).slice(0, 3);
  const byDay = useMemo(() => {
    const map = new Map<string, CalItem[]>();
    for (const i of between(model?.items ?? [], grid[0], grid[grid.length - 1])) map.set(dayKey(i.date), [...(map.get(dayKey(i.date)) || []), i]);
    return map;
  }, [model, grid]);

  const privateTag = (item: CalItem): string | null => {
    if (!household.isCouple || !item.bill || item.bill.is_shared !== false) return null;
    const mineToo = String(item.bill.user_id) === household.userId;
    return `Private to ${mineToo ? 'you' : memberFirstName(household, item.bill.user_id) || 'your partner'}`;
  };

  // ── Actions ──

  const markPaid = async (item: CalItem) => {
    if (!item.bill || paying) return;
    setPaying(item.key);
    setPayError(null);
    try {
      // The server writes the payment as a transaction and ties it to the bill's period, so the
      // estimate is replaced, not added to.
      await api.post(`/auth/bills/${item.bill.id}/pay`, { amount: item.bill.amount_due });
      setNotice(`${item.name} is marked as paid. Its estimate is now the real transaction.`);
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setNotice(`${item.name} was already paid for this period.`);
        await load();
      } else {
        setPayError(item.key);
      }
    } finally {
      setPaying(null);
    }
  };

  const detect = async () => {
    if (detecting) return;
    setDetecting(true);
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const result = await api.post<{ count: number }>(`/auth/bills/auto-detect?user_id=${userId}`, undefined);
      const count = result?.count ?? 0;
      setNotice(count > 0 ? `Matched ${plural(count, 'bill payment')} from your bank transactions.` : 'No bank transaction matches a bill that is still due.');
      if (count > 0) await load();
      loadSuggestions();
    } catch {
      setNotice("Couldn't check the bank transactions. Try again.");
    } finally {
      setDetecting(false);
    }
  };

  const acceptSuggestion = async (s: Suggestion) => {
    if (accepting) return;
    setAccepting(s.merchant_normalized);
    setSuggestionError(null);
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      await api.post(`/auth/bills/suggestions/accept?user_id=${userId}`, {
        merchant_normalized: s.merchant_normalized,
        name: s.display_name,
        amount_due: s.amount,
        due_day: s.due_day,
        frequency: s.frequency,
        category_id: s.category_id,
        payee: s.display_name,
        is_shared: !!household.householdId,
      });
      setSuggestions((prev) => prev.filter((x) => x.merchant_normalized !== s.merchant_normalized));
      setNotice(`${s.display_name} is now tracked as a bill.`);
      load();
    } catch {
      setSuggestionError(`Couldn't add ${s.display_name}. Try again.`);
    } finally {
      setAccepting(null);
    }
  };

  const dismissSuggestion = async (s: Suggestion) => {
    setSuggestions((prev) => prev.filter((x) => x.merchant_normalized !== s.merchant_normalized));
    try {
      const userId = await api.getUserId();
      if (userId) await api.post(`/auth/bills/suggestions/dismiss?user_id=${userId}`, { merchant_normalized: s.merchant_normalized });
    } catch {
      // It comes back on the next visit if the server did not hear about it.
    }
  };

  const closeSheet = useCallback(() => setSheet(null), []);
  const closeReview = useCallback(() => setReviewing(false), []);
  const sheetDone = (message: string) => {
    setSheet(null);
    setNotice(message);
    load();
  };

  const shiftMonth = (by: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  const goToday = () => setMonth(firstOfMonth(new Date()));

  // ── Pieces ──

  const monthName = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  // The week strip is this week; any other month is shown as a month.
  const showStrip = narrow && !monthWhenNarrow && isThisMonth;
  const showGrid = narrow ? !showStrip : view === 'calendar';
  const rowProps = { now, narrow, paying, payError, privateTag, onPay: markPaid, onEdit: (bill: Bill) => setSheet({ bill }) };

  const monthBar = (
    <View style={styles.monthBar}>
      <View style={styles.monthNav}>
        <IconButton icon="chevron-back" label="Previous month" onPress={() => shiftMonth(-1)} color={web.text} />
        <H2 style={styles.monthName}>{monthName}</H2>
        <IconButton icon="chevron-forward" label="Next month" onPress={() => shiftMonth(1)} color={web.text} />
        {!isThisMonth ? <TextLink label="Today" onPress={goToday} small accessibilityLabel="Go to this month" /> : null}
      </View>
      {narrow ? (
        <TextLink
          label="Week view"
          onPress={() => {
            setMonthWhenNarrow(false);
            goToday();
          }}
        />
      ) : null}
    </View>
  );

  const calendar = showGrid ? (
    <Card pad={narrow ? 14 : 20}>
      {monthBar}
      {ready ? <MonthGrid days={grid} month={month} byDay={byDay} now={now} label={monthName} /> : <Skeleton height={320} radius={10} />}
      <Legend />
    </Card>
  ) : showStrip ? (
    <Card pad={14}>
      <View style={styles.monthBar}>
        <H2>This week</H2>
        <TextLink label="Month view" onPress={() => setMonthWhenNarrow(true)} />
      </View>
      {ready ? <WeekStrip days={weekOf(today)} byDay={byDay} now={now} /> : <Skeleton height={64} radius={10} />}
      <Legend />
    </Card>
  ) : (
    <Card pad={12}>{monthBar}</Card>
  );

  const list = !ready ? (
    failed ? null : (
      <>
        <SkeletonCard rows={4} />
        <SkeletonCard rows={3} />
      </>
    )
  ) : (
    <>
      {model && model.bills.length === 0 ? (
        <Card>
          <EmptyState
            icon="calendar-outline"
            title="No bills yet"
            body="Add rent, a utility or a loan payment. Each one shows here on its due date, as an estimate until it is paid."
            action="Add bill"
            onAction={() => setSheet({ bill: null })}
          />
        </Card>
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState title={`Nothing falls in ${month.toLocaleDateString('en-US', { month: 'long' })}`} body="Bills and expected income show here on the days they are due." />
        </Card>
      ) : null}
      {groups.map((g) => (
        <Group key={g.key} group={g} {...rowProps} />
      ))}
      {model && model.bills.length > 0 ? (
        <View style={styles.detect}>
          <Text style={[t.meta, styles.detectText]}>Paid a bill from a linked account? Its bank transaction can settle the estimate.</Text>
          <Button label="Check the bank for payments" variant="text" onPress={detect} loading={detecting} small />
        </View>
      ) : null}
    </>
  );

  const monthlyTotal = suggestions.reduce((s, x) => s + monthlyEquivalent(x.amount, x.frequency), 0);
  const suggestionsCard =
    suggestions.length > 0 ? (
      <Card>
        <CardHeader title="Subscriptions spotted" />
        <Text style={[t.body2, { marginBottom: 12 }]}>
          {suggestions.length === 1 ? '1 repeating charge is' : `${suggestions.length} repeating charges are`} not tracked as bills yet, about {formatRound(monthlyTotal)} a month.
        </Text>
        <Button label="Review and track them" variant="secondary" onPress={() => setReviewing(true)} block />
      </Card>
    ) : null;

  return (
    <>
      <Page>
        <PageHeader title="Bills and calendar" sub="What has cleared, what is still coming, and when">
          {!narrow ? (
            <SegmentedControl
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'calendar', label: 'Calendar' },
                { value: 'list', label: 'List' },
              ]}
            />
          ) : null}
          <Button label="Add bill" icon="add" onPress={() => setSheet({ bill: null })} />
        </PageHeader>

        <Text role="status" aria-live="polite" style={[t.meta, t.strong, t.pos, !notice && styles.hidden]}>
          {notice}
        </Text>

        {failed ? (
          <InlineError message={data ? "Couldn't refresh. This is what loaded last." : "Couldn't load your bills. Check your connection."} onRetry={load} />
        ) : null}

        <Columns gap={narrow ? 10 : 16}>
          {ready ? (
            <>
              <StatCard
                style={col(1, narrow ? 150 : 220)}
                label={isThisMonth ? 'Bills paid so far' : 'Bills paid'}
                value={formatRound(sum.paid.total)}
                sub={`${sum.paid.count} of ${sum.paid.count + sum.due.count} in ${month.toLocaleDateString('en-US', { month: 'long' })}`}
              />
              <StatCard
                style={[col(1, narrow ? 150 : 220), styles.dashed]}
                label={`Still due through ${shortMonth(monthEnd)} ${monthEnd.getDate()}`}
                value={formatRound(sum.due.total, { estimate: sum.due.count > 0 })}
                sub={sum.due.count > 0 ? `${plural(sum.due.count, 'bill')}, estimated` : 'Nothing left to pay'}
              />
              <StatCard
                style={[col(1, narrow ? 150 : 220), styles.dashed, styles.dashedPos]}
                label="Expected in"
                value={formatRound(sum.expected.total, { estimate: sum.expected.count > 0 })}
                valueTone="pos"
                sub={
                  sum.expected.count > 0
                    ? `${plural(sum.expected.count, 'payment')}, estimated`
                    : sum.in.count > 0
                      ? `${formatRound(sum.in.total, { sign: true })} has come in`
                      : 'Nothing expected'
                }
              />
            </>
          ) : failed ? null : (
            [0, 1, 2].map((i) => <SkeletonCard key={i} rows={1} style={col(1, narrow ? 150 : 220)} />)
          )}
        </Columns>

        {narrow ? (
          <>
            {calendar}
            {list}
            {suggestionsCard}
          </>
        ) : (
          <Columns style={{ alignItems: 'flex-start' }}>
            <View style={[col(3, 540), styles.stack]}>
              {calendar}
              {list}
            </View>
            <View style={[col(1, 290), styles.stack]}>
              <Card style={{ paddingBottom: 10 }}>
                <CardHeader title="Next up" sub="Marking a bill paid swaps the estimate for the real transaction, so nothing is counted twice." />
                {!ready ? (
                  failed ? null : <Skeleton height={120} radius={10} style={{ marginBottom: 12 }} />
                ) : nextUp.length === 0 ? (
                  <Text style={[t.meta, styles.nextEmpty]}>
                    {model && model.bills.length === 0 ? 'Bills you add show here as they come due.' : `Nothing is due in the next ${AHEAD_DAYS} days.`}
                  </Text>
                ) : (
                  nextUp.map((item) => <NextRow key={item.key} item={item} {...rowProps} />)
                )}
              </Card>
              {suggestionsCard}
            </View>
          </Columns>
        )}
      </Page>

      {sheet ? (
        <WebBillSheet
          key={sheet.bill?.id ?? 'new'}
          bill={sheet.bill}
          categories={categories}
          debts={debts}
          canShare={household.isCouple}
          hasHousehold={!!household.householdId}
          onClose={closeSheet}
          onDone={sheetDone}
        />
      ) : null}

      {reviewing ? (
        <Sheet title="Repeating charges" onClose={closeReview}>
          <Text style={t.body2}>These charges repeat in your transactions. Track one as a bill and it shows on the calendar before it is due.</Text>
          {suggestionError ? <InlineError message={suggestionError} /> : null}
          {suggestions.length === 0 ? <Text style={t.meta}>Nothing left to review.</Text> : null}
          <View>
            {suggestions.map((s, i) => (
              <View key={s.merchant_normalized} style={[styles.suggestion, i > 0 && styles.rule]}>
                <View style={[styles.rowText, { flexBasis: 180 }]}>
                  <Text style={[t.body, t.strong]} numberOfLines={1}>
                    {s.display_name}
                  </Text>
                  <Text style={[t.meta, t.num]}>
                    {formatMoney(s.amount, { estimate: s.amount_variance === 'approximate' })} · {s.frequency} · {plural(s.occurrence_count, 'charge')}
                    {s.category_name ? ` · ${s.category_name}` : ''}
                  </Text>
                </View>
                <Button
                  label="Track as a bill"
                  variant="secondary"
                  small
                  loading={accepting === s.merchant_normalized}
                  onPress={() => acceptSuggestion(s)}
                  accessibilityLabel={`Track ${s.display_name} as a bill`}
                />
                <Button label="Dismiss" variant="text" small onPress={() => dismissSuggestion(s)} accessibilityLabel={`Dismiss ${s.display_name}`} />
              </View>
            ))}
          </View>
        </Sheet>
      ) : null}
    </>
  );
}

// ─── Calendar ───────────────────────────────────────────────────

function Legend() {
  return (
    <View style={styles.legend}>
      {(
        [
          ['paid', 'Paid'],
          ['due', 'Still due (~)'],
          ['in', 'Came in'],
          ['expected', 'Expected in (~)'],
        ] as const
      ).map(([kind, label]) => (
        <View key={kind} style={styles.legendItem}>
          <View aria-hidden style={[styles.swatch, entryStyle[kind]]} />
          <Text style={t.meta}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The month as a grid. Each day is one cell whose label says the date and what falls on it, so
 * the grid reads without sight; the list under it holds the same items with their actions.
 */
function MonthGrid({ days, month, byDay, now, label }: { days: Date[]; month: Date; byDay: Map<string, CalItem[]>; now: Date; label: string }) {
  const weeks: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return (
    <ScrollView horizontal contentContainerStyle={styles.gridScroll} showsHorizontalScrollIndicator>
      <View role="table" aria-label={`${label}: bills and money in, day by day`} style={styles.grid}>
        <View role="row" style={styles.gridRow}>
          {DOW.map((d) => (
            <View key={d} role="columnheader" style={styles.gridCol}>
              <Text style={[t.micro, t.strong]}>{d}</Text>
            </View>
          ))}
        </View>
        {weeks.map((week) => (
          <View key={dayKey(week[0])} role="row" style={styles.gridRow}>
            {week.map((day) => {
              const dayItems = byDay.get(dayKey(day)) || [];
              const inMonth = day.getMonth() === month.getMonth();
              const isToday = sameDay(day, now);
              const more = dayItems.length - CELL_ROOM;
              return (
                <View key={dayKey(day)} role="cell" aria-label={dayLabel(day, dayItems, now)} style={[styles.gridCol, styles.cell, !inMonth && styles.cellOut, isToday && styles.cellToday]}>
                  <View aria-hidden style={styles.cellInner}>
                    <Text style={[styles.cellDay, !inMonth && { color: web.muted }, isToday && t.strong]} numberOfLines={1}>
                      {isToday ? `Today, ${day.getDate()}` : inMonth ? day.getDate() : `${shortMonth(day)} ${day.getDate()}`}
                    </Text>
                    {dayItems.slice(0, CELL_ROOM).map((item) => (
                      <View key={item.key} style={[styles.entry, entryStyle[item.kind]]}>
                        <Text style={[styles.entryName, { color: ENTRY_TEXT[item.kind] }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.entryAmount, { color: ENTRY_TEXT[item.kind] }]} numberOfLines={1}>
                          {amountText(item, true)}
                          {item.overdue ? ' late' : ''}
                        </Text>
                      </View>
                    ))}
                    {more > 0 ? <Text style={t.micro}>+{more} more</Text> : null}
                  </View>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/** The week in the phone-width layout: a day number and one mark per kind of item on it. */
function WeekStrip({ days, byDay, now }: { days: Date[]; byDay: Map<string, CalItem[]>; now: Date }) {
  return (
    <View role="list" aria-label="This week, day by day" style={styles.strip}>
      {days.map((day) => {
        const dayItems = byDay.get(dayKey(day)) || [];
        const kinds = (['paid', 'due', 'in', 'expected'] as const).filter((k) => dayItems.some((i) => i.kind === k));
        const isToday = sameDay(day, now);
        return (
          <View key={dayKey(day)} role="listitem" aria-label={dayLabel(day, dayItems, now)} style={[styles.stripDay, isToday && styles.stripToday]}>
            <View aria-hidden style={styles.stripInner}>
              <Text style={t.micro}>{DOW[day.getDay()]}</Text>
              <Text style={[t.body, isToday ? { fontWeight: '700' } : t.medium]}>{day.getDate()}</Text>
              <View style={styles.dots}>
                {kinds.map((k) => (
                  <View key={k} style={[styles.dot, entryStyle[k]]} />
                ))}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

// ─── List ───────────────────────────────────────────────────────

type RowProps = {
  now: Date;
  narrow: boolean;
  paying: string | null;
  payError: string | null;
  privateTag: (item: CalItem) => string | null;
  onPay: (item: CalItem) => void;
  onEdit: (bill: Bill) => void;
};

/** "Mark as paid" is offered for the open period only; autopay bills get it once they are late. */
const canPay = (item: CalItem) => !!item.bill && !!item.payable && (!item.bill.is_autopay || !!item.overdue);

const TONE_STYLE = { pos: t.pos, neg: t.neg, warn: t.warn, neutral: null } as const;

function Tile({ item }: { item: CalItem }) {
  const month = shortMonth(item.date);
  const day = String(item.date.getDate());
  if (item.kind !== 'in') return <DateChip month={month} day={day} state={item.kind === 'paid' ? 'paid' : item.kind === 'due' ? 'due' : 'income'} />;
  // Money that has come in is solid, like a paid bill; the kit's tile only has the dashed one.
  return (
    <View aria-hidden style={styles.tileIn}>
      <Text style={[styles.tileMonth, t.pos]}>{month}</Text>
      <Text style={[styles.tileDay, t.pos]}>{day}</Text>
    </View>
  );
}

function Group({ group, ...row }: { group: AgendaGroup } & RowProps) {
  return (
    <View role="region" aria-label={group.label} style={styles.group}>
      <View style={styles.groupHead}>
        <H2 style={row.narrow ? { fontSize: 17 } : undefined}>{group.label}</H2>
        <Text style={[t.meta, t.num]}>{group.sum}</Text>
      </View>
      <Card pad={0} style={styles.groupCard}>
        {group.rows.map((item, i) => (
          <ItemRow key={item.key} item={item} first={i === 0} {...row} />
        ))}
      </Card>
    </View>
  );
}

function ItemRow({ item, first, now, narrow, paying, payError, privateTag, onPay, onEdit }: { item: CalItem; first: boolean } & RowProps) {
  const status = statusOf(item, now);
  const tag = privateTag(item);
  const bill = item.bill;
  const pay = canPay(item) ? (
    <Button
      label="Mark as paid"
      variant="secondary"
      small={!narrow}
      block={narrow}
      loading={paying === item.key}
      disabled={!!paying && paying !== item.key}
      onPress={() => onPay(item)}
      accessibilityLabel={`Mark ${item.name} as paid`}
    />
  ) : null;
  const details = [bill?.payee && bill.payee !== item.name ? bill.payee : '', bill?.is_autopay && status.text !== 'Autopay on' && item.kind === 'due' ? 'Autopay on' : ''].filter(Boolean);
  return (
    <View style={[styles.item, !first && styles.rule]}>
      <View style={styles.itemMain}>
        <Tile item={item} />
        <View style={styles.rowText}>
          <View style={styles.nameLine}>
            <Text style={[t.body, t.strong, { flexShrink: 1 }]} numberOfLines={1}>
              {item.name}
            </Text>
            {tag ? <StatusTag tone="neutral" icon="lock-closed-outline" label={tag} /> : null}
          </View>
          <Text style={t.meta}>
            {weekdayDate(item.date)} · <Text style={[t.medium, TONE_STYLE[status.tone]]}>{status.text}</Text>
            {details.map((d) => ` · ${d}`).join('')}
          </Text>
        </View>
        <Text style={[t.body, t.strong, t.num, (item.kind === 'in' || item.kind === 'expected') && t.pos]}>{amountText(item)}</Text>
        {!narrow ? pay : null}
        {bill ? <IconButton icon="create-outline" label={`Edit ${item.name}`} onPress={() => onEdit(bill)} /> : null}
      </View>
      {narrow ? pay : null}
      {payError === item.key ? <InlineError message={`Couldn't mark ${item.name} as paid.`} onRetry={() => onPay(item)} /> : null}
    </View>
  );
}

function NextRow({ item, now, paying, payError, privateTag, onPay, onEdit }: { item: CalItem } & RowProps) {
  const status = statusOf(item, now);
  const tag = privateTag(item);
  const bill = item.bill;
  if (!bill) return null;
  return (
    <View style={[styles.next, styles.rule]}>
      <View style={styles.nextTop}>
        <View style={[styles.rowText, { flexBasis: 150 }]}>
          <Text style={[t.body, t.strong]} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={t.meta}>
            {weekdayDate(item.date, true)}
            {bill.payee && bill.payee !== item.name ? ` · ${bill.payee}` : ''}
          </Text>
          {tag ? <Text style={t.micro}>{tag}</Text> : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[t.body, t.strong, t.num]}>{amountText(item, true)}</Text>
          <Text style={[t.micro, t.strong, TONE_STYLE[status.tone]]}>{status.text}</Text>
        </View>
      </View>
      {canPay(item) ? (
        <Button
          label="Mark as paid"
          variant="secondary"
          block
          loading={paying === item.key}
          disabled={!!paying && paying !== item.key}
          onPress={() => onPay(item)}
          accessibilityLabel={`Mark ${item.name} as paid`}
        />
      ) : (
        <Button label={bill.is_autopay ? 'Edit estimate' : 'Edit bill'} variant="secondary" block onPress={() => onEdit(bill)} accessibilityLabel={`Edit ${item.name}`} />
      )}
      {payError === item.key ? <InlineError message={`Couldn't mark ${item.name} as paid.`} onRetry={() => onPay(item)} /> : null}
    </View>
  );
}

const ENTRY_TEXT = { paid: web.onInk, due: web.text, in: web.pos, expected: web.pos } as const;

// Posted money is a solid block; an estimate is a dashed outline. Shared by the grid entries,
// the week marks and the legend so the three always agree.
const entryStyle = StyleSheet.create({
  paid: { backgroundColor: web.ink, borderWidth: 1, borderColor: web.ink },
  due: { backgroundColor: web.surface, borderWidth: 1.5, borderStyle: 'dashed', borderColor: web.muted },
  in: { backgroundColor: web.posLine, borderWidth: 1, borderColor: web.posLine },
  expected: { backgroundColor: web.surface, borderWidth: 1.5, borderStyle: 'dashed', borderColor: web.pos },
});

const styles = StyleSheet.create({
  stack: { gap: 20 },
  hidden: { height: 0, overflow: 'hidden' },
  dashed: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: web.muted },
  dashedPos: { borderColor: web.pos },

  monthBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  monthNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  monthName: { minWidth: 128, textAlign: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, marginTop: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 20, height: 10, borderRadius: 4 },

  gridScroll: { flexGrow: 1 },
  grid: { flex: 1, minWidth: 640, gap: 6 },
  gridRow: { flexDirection: 'row', gap: 6 },
  gridCol: { flex: 1, flexBasis: 0, minWidth: 0 },
  cell: { minHeight: 104, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface2 },
  cellOut: { backgroundColor: web.surface },
  cellToday: { borderWidth: 2, borderColor: web.accent, backgroundColor: web.accentSoft, padding: 7 },
  cellInner: { gap: 5 },
  cellDay: { color: web.text, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  entry: { paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  entryName: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  entryAmount: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },

  strip: { flexDirection: 'row', gap: 4 },
  stripDay: { flex: 1, flexBasis: 0, minWidth: 0, paddingTop: 6, paddingBottom: 8, borderRadius: 10, borderWidth: 2, borderColor: 'transparent' },
  stripToday: { borderColor: web.accent, backgroundColor: web.accentSoft },
  stripInner: { alignItems: 'center' },
  dots: { flexDirection: 'row', gap: 3, minHeight: 9, marginTop: 4 },
  dot: { width: 9, height: 9, borderRadius: 5 },

  group: { gap: 6 },
  groupHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, paddingHorizontal: 4 },
  groupCard: { paddingHorizontal: 16 },
  item: { paddingVertical: 12, gap: 10 },
  itemMain: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  rule: { borderTopWidth: 1, borderTopColor: web.line },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  nameLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 },
  tileIn: { width: 44, paddingVertical: 4, borderRadius: 8, alignItems: 'center', borderWidth: 1, borderColor: web.posLine, backgroundColor: web.posLine },
  tileMonth: { fontSize: 12, lineHeight: 16, textTransform: 'uppercase' },
  tileDay: { fontSize: 14, lineHeight: 18, fontWeight: '600' },

  detect: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  detectText: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },

  next: { paddingVertical: 12, gap: 10 },
  nextTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 8 },
  nextEmpty: { paddingBottom: 12 },

  suggestion: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 12 },
});
