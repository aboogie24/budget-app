// components/web/WebBudgetDetail.tsx
//
// One budget's page in the web app: what is spent against it this month and where that is
// heading, the transactions behind the figure, the last six months, and (for a couple) who
// spent it. The monthly amount is changed in the page header.
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { CONTENT_READING_WIDTH, web } from '@/utils/webLayout';
import {
  budgetTransactions,
  coverSources,
  historyLine,
  monthName,
  monthOf,
  parseMonth,
  projection,
  sixMonths,
  sixMonthsLabel,
  todayPctFor,
  whereItWent,
  whoSpent,
  type Month,
  type MonthBar as Bar,
  type Tx,
} from './budgetInsights';
import { BudgetAmountInput, CoverPanel, MonthBar, barLabel, leftText } from './budgetParts';
import { formatMoney, formatRelativeDay, formatRound } from './format';
import { memberFirstName } from './household';
import {
  Avatar,
  Banner,
  Breadcrumb,
  Button,
  Card,
  Columns,
  EmptyState,
  H1,
  H2,
  InlineError,
  ListRow,
  Page,
  SavedNote,
  Skeleton,
  SkeletonCard,
  StatusTag,
  Table,
  Td,
  TextLink,
  Th,
  Tr,
  col,
  t,
  useNarrow,
  useSavedFlash,
} from './ui';
import { useBudgetData } from './useBudgetData';

/** How many of the month's transactions the page lists; the rest are on Transactions. */
const LATEST = 6;
const AMOUNT_ID = 'budget-detail-amount';

export default function WebBudgetDetail({ budgetId, month: monthParam }: { budgetId: string; month?: string }) {
  const router = useRouter();
  const narrow = useNarrow();
  const [now] = useState(() => new Date());
  const month: Month = parseMonth(monthParam) || monthOf(now);
  const data = useBudgetData(month);
  const { rows, household, mine, txs } = data;
  const [saved, flashSaved] = useSavedFlash();
  const [notice, setNotice] = useState('');
  const [noticeOn, flashNotice] = useSavedFlash(6000);
  const [left, setLeft] = useState(false);
  const [raising, setRaising] = useState(false);
  const [raiseError, setRaiseError] = useState(false);

  const row = rows?.find((r) => r.budgetId === budgetId && !r.isBill) || null;
  const todayPct = todayPctFor(month, now);
  const back = () => router.push('/(tabs)/budget' as Href);
  const crumbs = (name: string) => <Breadcrumb items={[{ label: 'Budgets', onPress: back }, { label: name }]} />;

  if (!rows) {
    return (
      <Page maxWidth={CONTENT_READING_WIDTH}>
        {crumbs('Budget')}
        <H1>Budget</H1>
        {data.failed ? (
          <Card>
            <InlineError message="This budget could not be loaded. Check your connection." onRetry={data.reload} />
          </Card>
        ) : (
          <>
            <SkeletonCard rows={4} />
            <SkeletonCard rows={6} />
          </>
        )}
      </Page>
    );
  }

  if (!row) {
    return (
      <Page maxWidth={CONTENT_READING_WIDTH}>
        {crumbs('Budget')}
        <H1>Budget</H1>
        <Card>
          <EmptyState title="This budget is not here" body="It may have been removed, or it belongs to another month." action="Back to Budgets" onAction={back} />
        </Card>
      </Page>
    );
  }

  const list = txs ? budgetTransactions(txs, row, data.categories, month) : null;
  const bars = txs ? sixMonths(txs, row, data.categories, month) : null;
  const heading = projection(row.spent, row.budgeted, month, now);
  // One person's spending cannot put a shared budget over, so the fix is only offered for the household.
  const cover = !mine && row.remaining < 0 ? coverSources(rows, row, todayPct) : null;
  const shares = list && household.isCouple && !mine ? whoSpent(list) : [];
  const places = list ? whereItWent(list) : [];
  const allInCategory = row.categoryId ? () => router.push({ pathname: '/transaction/list', params: { category_id: row.categoryId } } as unknown as Href) : undefined;

  const announce = (text: string) => {
    setNotice(text);
    flashNotice();
  };

  const subParts = [monthName(month, 'full')];
  if (household.isCouple) subParts.push(mine ? 'your own spending' : row.shared ? 'shared budget' : 'private to you');
  if (list) subParts.push(`${list.length} ${list.length === 1 ? 'transaction' : 'transactions'}`);

  const tone = row.state === 'over' ? 'neg' : row.state === 'close' ? 'warn' : 'pos';
  const raiseTo = heading && heading.overBy >= 1 ? Math.ceil(heading.projected / 25) * 25 : 0;
  const showWarning = !left && !cover && heading != null && heading.overBy >= 1 && row.remaining >= 0 && now.getDate() >= 3 && row.monthly;

  return (
    <Page maxWidth={CONTENT_READING_WIDTH}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          {crumbs(row.name)}
          <H1>{row.name}</H1>
          <Text style={[t.muted, { marginTop: 2 }]}>{subParts.join(' · ')}</Text>
        </View>
        {row.monthly ? (
          <View style={styles.amount}>
            <SavedNote show={saved} />
            <Text style={[t.body, t.strong]}>Monthly budget</Text>
            <Text aria-hidden style={t.muted}>
              $
            </Text>
            <BudgetAmountInput
              id={AMOUNT_ID}
              label={`Monthly budget for ${row.name}, in dollars`}
              amount={row.budgeted}
              onSave={async (amount) => {
                await data.saveAmount(row, amount);
                flashSaved();
              }}
            />
          </View>
        ) : (
          <Button label="Edit budget" variant="secondary" onPress={() => router.push({ pathname: '/budget/edit/[id]', params: { id: budgetId } } as unknown as Href)} />
        )}
      </View>

      {noticeOn && notice ? <Banner tone="pos" icon="checkmark-circle-outline" title={notice} /> : null}
      {data.failed ? <InlineError message="This budget could not be refreshed. These are the last figures loaded." onRetry={data.reload} /> : null}
      {data.scopeMissing ? <Banner tone="warn" title="Your own figures are not ready" body="These are the household's until your transactions load." /> : null}

      <Columns style={{ alignItems: 'flex-start' }}>
        <View style={[col(3, 540), { gap: narrow ? 16 : 20 }]}>
          <Card pad={narrow ? undefined : 24}>
            <View style={styles.figureTop}>
              <View>
                <Text style={[t.body2, t.medium]}>{todayPct != null ? 'Spent this month' : `Spent in ${monthName(month)}`}</Text>
                <Text>
                  <Text style={[t.hero, { fontSize: 40, lineHeight: 46 }]}>{formatRound(row.spent)}</Text>
                  <Text style={t.muted}>{` of ${formatRound(row.budgeted)}`}</Text>
                </Text>
              </View>
              <StatusTag tone={tone} label={`${leftText(row)} · ${row.pct}% used`} />
            </View>
            <View style={{ marginTop: 14 }}>
              <MonthBar pct={row.pct} todayPct={todayPct} month={month} now={now} label={barLabel(row, todayPct)} tone={row.state === 'over' ? 'over' : row.state === 'close' ? 'warn' : 'ok'} />
            </View>

            {cover ? (
              <View style={[styles.box, styles.boxNeg]}>
                <CoverPanel
                  cover={cover}
                  alert
                  onMove={async (from, amount) => {
                    await data.moveBudget(from, row, amount);
                    announce(`Moved ${formatRound(amount)} from ${from.name} to ${row.name}.`);
                  }}
                  onRaise={async (amount) => {
                    await data.saveAmount(row, amount);
                    announce(`${row.name} is now ${formatRound(amount)} a month.`);
                  }}
                />
              </View>
            ) : showWarning && heading ? (
              <View style={[styles.box, styles.boxWarn]}>
                <Text style={[t.body, t.strong, t.warn]}>{`At this pace you would finish about ${formatRound(heading.overBy)} over`}</Text>
                <Text style={t.body2}>{perDayLine(heading.perDay, heading.daysLeft)}</Text>
                <View style={styles.boxActions}>
                  <Button
                    label={`Raise budget to ${formatRound(raiseTo)}`}
                    variant="secondary"
                    loading={raising}
                    onPress={async () => {
                      if (raising) return;
                      setRaising(true);
                      setRaiseError(false);
                      try {
                        await data.saveAmount(row, raiseTo);
                        announce(`${row.name} is now ${formatRound(raiseTo)} a month.`);
                      } catch {
                        setRaiseError(true);
                      } finally {
                        setRaising(false);
                      }
                    }}
                  />
                  <Button label="Leave it" variant="secondary" onPress={() => setLeft(true)} />
                </View>
                {raiseError ? (
                  <Text role="alert" style={[t.meta, t.neg, { marginTop: 6 }]}>
                    That did not save. Try again.
                  </Text>
                ) : null}
              </View>
            ) : heading && row.remaining >= 0 ? (
              <Text style={[t.body2, { marginTop: 14 }]}>
                {heading.overBy >= 1 ? '' : `On pace to finish about ${formatRound(-heading.overBy)} under. `}
                {perDayLine(heading.perDay, heading.daysLeft)}
              </Text>
            ) : null}
          </Card>

          <Card pad={0}>
            <View style={styles.tableHead}>
              <H2>Transactions in this category</H2>
              {allInCategory && list && list.length > 0 ? <TextLink label={`All ${list.length} in Transactions`} onPress={allInCategory} /> : null}
            </View>
            {!list ? (
              <View style={styles.tablePad}>
                <Skeleton height={14} width="80%" />
                <Skeleton height={14} width="64%" />
                <Skeleton height={14} width="72%" />
              </View>
            ) : list.length === 0 ? (
              <EmptyState
                title={`Nothing spent on ${row.name} ${todayPct != null ? 'this month' : `in ${monthName(month)}`}`}
                body="Transactions filed under this category show here as they come in."
                action="Add a transaction"
                onAction={() => router.push('/add-transaction' as Href)}
              />
            ) : narrow ? (
              <View style={{ paddingHorizontal: 16 }}>
                {list.slice(0, LATEST).map((tx, i) => (
                  <ListRow key={tx.id} first={i === 0} onPress={() => openTx(router, tx)}>
                    {household.isCouple ? <Avatar name={memberFirstName(household, tx.user_id)} size={32} /> : null}
                    <View style={styles.flexText}>
                      <Text style={[t.body, t.strong]} numberOfLines={1}>
                        {tx.note?.trim() || row.name}
                      </Text>
                      <Text style={t.meta}>{[formatRelativeDay(tx.date, now), household.isCouple ? memberFirstName(household, tx.user_id) : null].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Text style={[t.body, t.strong, t.num]}>{formatMoney(-tx.amount)}</Text>
                  </ListRow>
                ))}
              </View>
            ) : (
              <Table label={`${row.name} transactions`} minWidth={520}>
                <Tr head>
                  <Th width={116}>Date</Th>
                  <Th flex={3}>Description</Th>
                  {household.isCouple ? <Th flex={1}>Who</Th> : null}
                  <Th width={120} right>
                    Amount
                  </Th>
                </Tr>
                {list.slice(0, LATEST).map((tx) => (
                  <Tr key={tx.id} onPress={() => openTx(router, tx)}>
                    <Td width={116}>{formatRelativeDay(tx.date, now)}</Td>
                    <Td flex={3}>
                      <Text style={[t.body, t.strong]} numberOfLines={1}>
                        {tx.note?.trim() || row.name}
                      </Text>
                    </Td>
                    {household.isCouple ? <Td flex={1}>{memberFirstName(household, tx.user_id) || ''}</Td> : null}
                    <Td width={120} right>
                      <Text style={[t.body, t.strong, t.num, t.right]}>{formatMoney(-tx.amount)}</Text>
                    </Td>
                  </Tr>
                ))}
              </Table>
            )}
            {list && list.length > LATEST ? <Text style={[t.meta, styles.tableNote]}>{`Showing the latest ${LATEST} of ${list.length}.`}</Text> : null}
          </Card>
        </View>

        <View role="complementary" style={[col(1, 290), { gap: narrow ? 16 : 20 }]}>
          <Card pad={20}>
            <H2>Last six months</H2>
            {bars ? <SixMonths name={row.name} bars={bars} budget={row.budgeted} inProgress={todayPct != null} /> : <Skeleton height={120} style={{ marginTop: 14 }} />}
          </Card>

          {shares.length > 0 ? (
            <Card pad={20} style={{ paddingBottom: 10 }}>
              <H2 style={{ marginBottom: 8 }}>Who spent it</H2>
              {shares.map((s) => {
                const name = memberFirstName(household, s.userId) || 'Someone else';
                return (
                  <View key={s.userId} style={styles.sideRow}>
                    <Avatar name={name} size={28} />
                    <Text style={[t.muted, styles.flexText]} numberOfLines={1}>
                      {name}
                    </Text>
                    <Text style={[t.body, t.strong, t.num]}>{`${formatRound(s.total)} · ${s.pct}%`}</Text>
                  </View>
                );
              })}
            </Card>
          ) : null}

          {places.length > 0 ? (
            <Card pad={20} style={{ paddingBottom: 10 }}>
              <H2 style={{ marginBottom: 8 }}>Where it went</H2>
              {places.map((p) => (
                <View key={p.name} style={styles.sideRow}>
                  <Text style={[t.muted, styles.flexText]} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={[t.body, t.strong, t.num]}>{`${formatRound(p.total)} · ${p.count} ${p.count === 1 ? 'payment' : 'payments'}`}</Text>
                </View>
              ))}
              <View style={styles.sideLink}>
                <TextLink label="Category rules for these places" onPress={() => router.push('/settings/category-rules' as Href)} />
              </View>
            </Card>
          ) : null}
        </View>
      </Columns>
    </Page>
  );
}

function openTx(router: ReturnType<typeof useRouter>, tx: Tx) {
  router.push({ pathname: '/transaction/[id]', params: { id: tx.id } } as unknown as Href);
}

function perDayLine(perDay: number, daysLeft: number): string {
  const days = daysLeft === 1 ? 'today' : `for the next ${daysLeft} days`;
  return `Staying inside the budget means about ${formatRound(Math.floor(perDay))} a day ${days}.`;
}

const CHART_HEIGHT = 120;

/** Six bars against the budget's dashed line. The numbers are in the label and the sentence beneath. */
function SixMonths({ name, bars, budget, inProgress }: { name: string; bars: Bar[]; budget: number; inProgress: boolean }) {
  const top = Math.max(budget, ...bars.map((b) => b.total), 1) * 1.1;
  const history = historyLine(bars, budget);
  return (
    <View>
      <View role="img" aria-label={sixMonthsLabel(name, bars, budget, inProgress)} style={styles.chart}>
        {bars.map((b) => (
          <View
            key={b.key}
            style={[
              styles.chartBar,
              { height: Math.max(2, Math.round((b.total / top) * CHART_HEIGHT)) },
              b.current && inProgress ? styles.chartBarCurrent : { backgroundColor: budget > 0 && b.total > budget ? web.warnFill : web.ink },
            ]}
          />
        ))}
        {budget > 0 ? <View style={[styles.chartLine, { bottom: Math.round((budget / top) * CHART_HEIGHT) }]} /> : null}
      </View>
      <View aria-hidden style={styles.chartLabels}>
        {bars.map((b) => (
          <Text key={b.key} style={[t.micro, styles.chartLabel]}>
            {b.label}
          </Text>
        ))}
      </View>
      <Text style={[t.meta, { color: web.text2, marginTop: 10 }]}>
        {budget > 0 ? `Dashed line is the ${formatRound(budget)} budget. ` : ''}
        {inProgress ? 'The outlined bar is this month so far. ' : ''}
        {history || ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flexText: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  headerText: { flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0 },
  amount: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  figureTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 },
  box: { marginTop: 16, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, gap: 2 },
  boxWarn: { backgroundColor: web.warnSoft, borderColor: web.warnLine },
  boxNeg: { backgroundColor: web.negSoft, borderColor: web.negLine },
  boxActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },

  tableHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 16, paddingHorizontal: 20 },
  tablePad: { paddingHorizontal: 20, paddingBottom: 20, gap: 12 },
  tableNote: { paddingVertical: 12, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: web.line },

  sideRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: web.line },
  sideLink: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start', borderTopWidth: 1, borderTopColor: web.line },

  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: CHART_HEIGHT, marginTop: 14 },
  chartBar: { flex: 1, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  chartBarCurrent: { backgroundColor: web.surface, borderWidth: 1.5, borderBottomWidth: 0, borderStyle: 'dashed', borderColor: web.muted },
  chartLine: { position: 'absolute', left: 0, right: 0, height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderTopColor: web.text },
  chartLabels: { flexDirection: 'row', gap: 10, marginTop: 6 },
  chartLabel: { flex: 1, textAlign: 'center' },
});
