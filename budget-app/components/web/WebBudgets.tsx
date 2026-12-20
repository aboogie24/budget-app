// components/web/WebBudgets.tsx
//
// The Budgets page of the web app, at every width: how the month is going against the calendar,
// one row per budget (a table in a wide window, stacked rows in a narrow one), and what to do
// about an overspent budget or spending that has no budget. A budget amount is changed in its row.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { web } from '@/utils/webLayout';
import { comparedWithLastMonth, coverOptions, monthKey, monthName, monthOf, monthPace, paceSentence, shiftMonth, suggestBudget, todayPctFor, type Change, type Month, type Pace } from './budgetInsights';
import { BudgetAmountInput, CoverPanel, MonthBar, barLabel, leftText } from './budgetParts';
import { flattenCategories, type BudgetRow } from './budgetRows';
import { formatRound } from './format';
import {
  Banner,
  BudgetBar,
  Button,
  Card,
  Columns,
  EmptyState,
  H2,
  IconButton,
  InlineError,
  ListRow,
  Page,
  PageHeader,
  SavedNote,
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
  type Tone,
} from './ui';
import { useBudgetData } from './useBudgetData';

const PACE_TAG: Record<Exclude<Pace['state'], 'none'>, { tone: Tone; label: string }> = {
  over: { tone: 'neg', label: 'Over budget' },
  ahead: { tone: 'warn', label: 'Spending fast' },
  on: { tone: 'pos', label: 'On pace' },
};

const barTone = (row: BudgetRow) => (row.state === 'over' ? 'over' : row.state === 'close' ? 'warn' : 'ok');

export default function WebBudgets() {
  const router = useRouter();
  const narrow = useNarrow();
  const [now] = useState(() => new Date());
  const [month, setMonth] = useState<Month>(() => monthOf(now));
  const data = useBudgetData(month);
  const { rows, household, mine } = data;
  const [editing, setEditing] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [saved, flashSaved] = useSavedFlash();
  const [notice, setNotice] = useState('');
  const [noticeOn, flashNotice] = useSavedFlash(6000);
  const [setting, setSetting] = useState<string | null>(null);
  const [setError, setSetError] = useState(false);

  const todayPct = todayPctFor(month, now);
  const planned = (rows || []).filter((r) => r.budgetId);
  const loose = (rows || []).filter((r) => !r.budgetId);
  const hasBudgets = planned.some((r) => !r.isBill);
  const pace = monthPace(rows || [], todayPct);
  // One person's spending cannot put a shared budget over, so the fix is only offered for the household.
  const cover = rows && !mine ? coverOptions(rows, todayPct) : null;
  const changes = rows && data.txs ? comparedWithLastMonth(data.txs, rows, data.categories, month, todayPct != null ? now.getDate() : undefined) : [];
  const known = new Set(flattenCategories(data.categories).map((c) => c.id));

  const announce = (text: string) => {
    setNotice(text);
    flashNotice();
  };

  const changeMonth = (by: number) => {
    setEditing(null);
    setMonth((m) => shiftMonth(m, by));
  };

  const open = (row: BudgetRow) => {
    if (row.isBill) router.push('/bills' as Href);
    else if (row.budgetId) router.push({ pathname: '/budget/detail/[id]', params: { id: row.budgetId, month: monthKey(month) } } as unknown as Href);
  };

  const setBudget = async (row: BudgetRow, amount: number) => {
    if (setting) return;
    setSetting(row.key);
    setSetError(false);
    try {
      await data.saveAmount(row, amount);
      announce(`${row.name} now has a budget of ${formatRound(amount)} a month.`);
    } catch {
      setSetError(true);
    } finally {
      setSetting(null);
    }
  };

  const coverCard = cover ? (
    <Card style={narrow ? styles.coverAlert : undefined}>
      <CoverPanel
        cover={cover}
        alert={narrow}
        onMove={async (from, amount) => {
          await data.moveBudget(from, cover.over, amount);
          announce(`Moved ${formatRound(amount)} from ${from.name} to ${cover.over.name}.`);
        }}
        onRaise={async (amount) => {
          await data.saveAmount(cover.over, amount);
          announce(`${cover.over.name} is now ${formatRound(amount)} a month.`);
        }}
      />
    </Card>
  ) : null;

  const looseCard =
    loose.length > 0 ? (
      <Card>
        <H2>No budget yet</H2>
        <Text style={[t.meta, { marginTop: 6, marginBottom: 8 }]}>
          {`${formatRound(pace.outside)} spent in ${loose.length} ${loose.length === 1 ? 'category' : 'categories'} without a plan`}
        </Text>
        {loose.map((row) => {
          const amount = suggestBudget(row.spent);
          return (
            <View key={row.key} style={styles.looseRow}>
              <View style={styles.flexText}>
                <Text style={[t.body, t.medium]} numberOfLines={1}>
                  {row.name}
                </Text>
                <Text style={[t.meta, t.num]}>{`${formatRound(row.spent)} ${todayPct != null ? 'this month' : `in ${monthName(month)}`}`}</Text>
              </View>
              {row.categoryId && known.has(row.categoryId) ? (
                <Button
                  label={`Set ${formatRound(amount)}`}
                  accessibilityLabel={`Set a ${formatRound(amount)} monthly budget for ${row.name}`}
                  variant="secondary"
                  onPress={() => setBudget(row, amount)}
                  loading={setting === row.key}
                  disabled={!!setting && setting !== row.key}
                />
              ) : null}
            </View>
          );
        })}
        {setError ? (
          <View style={{ marginVertical: 8 }}>
            <InlineError message="That budget was not set. Try again." />
          </View>
        ) : null}
      </Card>
    ) : null;

  const compareCard = changes.length > 0 ? <CompareCard changes={changes} month={month} throughDay={todayPct != null ? now.getDate() : null} /> : null;
  const side = [narrow ? null : coverCard, looseCard, compareCard].filter(Boolean);

  return (
    <Page>
      <PageHeader title="Budgets" sub={mine ? 'Just me: your own spending against each budget' : 'What you planned to spend, and how the month is going'}>
        <View style={styles.monthSwitch}>
          <IconButton icon="chevron-back" label="Previous month" onPress={() => changeMonth(-1)} color={web.text} />
          <Text style={[t.body, t.strong, styles.monthName]} aria-live="polite">
            {monthName(month, 'full')}
          </Text>
          <IconButton icon="chevron-forward" label="Next month" onPress={() => changeMonth(1)} color={web.text} />
        </View>
        <Button label="Add budget" icon="add" onPress={() => router.push('/budget/add-budget' as Href)} />
      </PageHeader>

      {noticeOn && notice ? <Banner tone="pos" icon="checkmark-circle-outline" title={notice} /> : null}
      {data.failed && rows ? <InlineError message="Budgets could not be refreshed. These are the last figures loaded." onRetry={data.reload} /> : null}
      {data.scopeMissing && rows ? <Banner tone="warn" title="Your own figures are not ready" body="These are the household's until your transactions load." /> : null}

      {!rows ? (
        data.failed ? (
          <Card>
            <InlineError message="Budgets could not be loaded. Check your connection." onRetry={data.reload} />
          </Card>
        ) : (
          <>
            <SkeletonCard rows={3} />
            <SkeletonCard rows={6} />
          </>
        )
      ) : (
        <>
          {hasBudgets ? (
            <PaceCard pace={pace} month={month} now={now} todayPct={todayPct} />
          ) : (
            <Card>
              <EmptyState
                icon="pie-chart-outline"
                title="Start with a few budgets"
                body={
                  loose.length > 0
                    ? 'Pick a category and a monthly amount, or start from what you already spend below. Spending shows here as it happens.'
                    : 'Pick a category and a monthly amount. Spending shows here as it happens.'
                }
                action="Add a budget"
                onAction={() => router.push('/budget/add-budget' as Href)}
              />
            </Card>
          )}

          {narrow ? coverCard : null}

          <Columns style={{ alignItems: 'flex-start' }}>
            {planned.length > 0 ? (
              <Card pad={0} style={col(3, 540)}>
                <View style={styles.tableHead}>
                  <H2>By category</H2>
                  {narrow ? null : (
                    <View style={styles.hint}>
                      {todayPct != null ? <View aria-hidden style={styles.hintLine} /> : null}
                      <Text style={t.meta}>{todayPct != null ? 'Line marks today. Click a budget amount to change it.' : 'Click a budget amount to change it.'}</Text>
                    </View>
                  )}
                </View>

                {narrow ? (
                  <View style={{ paddingHorizontal: 16 }}>
                    {planned.map((row, i) => (
                      <ListRow key={row.key} first={i === 0} onPress={() => open(row)} label={barLabel(row, todayPct)} style={styles.stacked}>
                        <View style={styles.stackedLine}>
                          <Text style={[t.body, t.strong, styles.flexText]} numberOfLines={1}>
                            {row.name}
                          </Text>
                          <Text style={[t.body, t.strong, t.num, { color: leftColor(row) }]}>{row.isBill && row.used >= 1 ? 'Paid' : leftText(row)}</Text>
                        </View>
                        <BudgetBar pct={row.pct} todayPct={todayPct ?? undefined} tone={barTone(row)} label={barLabel(row, todayPct)} />
                        <View style={styles.stackedLine}>
                          <Text style={[t.meta, t.num]}>{`${formatRound(row.spent)} of ${formatRound(row.budgeted)}`}</Text>
                          <Text style={[t.meta, row.state === 'over' && t.neg, row.state === 'close' && t.warn]}>{rowNote(row, todayPct, household.isCouple)}</Text>
                        </View>
                      </ListRow>
                    ))}
                  </View>
                ) : (
                  <Table label="Budgets by category" minWidth={640}>
                    <Tr head>
                      <Th flex={27}>Category</Th>
                      <Th flex={28}>Used</Th>
                      <Th width={104} right>
                        Spent
                      </Th>
                      <Th width={172} right>
                        Budget
                      </Th>
                      <Th width={104} right>
                        Left
                      </Th>
                    </Tr>
                    {planned.map((row) => {
                      const isEditing = editing === row.key;
                      const canEdit = !row.isBill && row.monthly;
                      return (
                        // While the amount is being typed the row is not a link: a click in the box would open the page.
                        <Tr key={row.key} onPress={isEditing ? undefined : () => open(row)}>
                          <Td flex={27} style={{ gap: 3 }}>
                            <Text style={[t.body, t.strong, !row.isBill && { color: web.link }]} numberOfLines={1}>
                              {row.name}
                            </Text>
                            {row.state === 'over' ? <StatusTag tone="neg" label="Over budget" /> : null}
                            {row.state === 'close' ? <StatusTag tone="warn" label="Close to limit" /> : null}
                            {rowMeta(row, household.isCouple) ? <Text style={t.micro}>{rowMeta(row, household.isCouple)}</Text> : null}
                          </Td>
                          <Td flex={28}>
                            <BudgetBar pct={row.pct} todayPct={todayPct ?? undefined} tone={barTone(row)} label={barLabel(row, todayPct)} />
                          </Td>
                          <Td width={104} right>
                            {formatRound(row.spent)}
                          </Td>
                          <Td width={172} right>
                            {!canEdit ? (
                              <Text style={[t.body, t.num, { paddingHorizontal: 11 }]}>{formatRound(row.budgeted)}</Text>
                            ) : isEditing ? (
                              <BudgetAmountInput
                                inline
                                label={`${row.name} monthly budget`}
                                amount={row.budgeted}
                                onSave={(amount) => data.saveAmount(row, amount)}
                                onDone={(ok) => {
                                  setEditing(null);
                                  if (ok) {
                                    setSavedKey(row.key);
                                    flashSaved();
                                  }
                                }}
                              />
                            ) : (
                              <View style={styles.amountCell}>
                                <SavedNote show={saved && savedKey === row.key} />
                                <Pressable
                                  onPress={() => setEditing(row.key)}
                                  accessibilityRole="button"
                                  accessibilityLabel={`Change the ${row.name} budget, now ${formatRound(row.budgeted)}`}
                                  style={({ hovered }: any) => [styles.amountButton, hovered && styles.amountButtonHover]}
                                >
                                  <Text style={[t.body, t.num]}>{formatRound(row.budgeted)}</Text>
                                </Pressable>
                              </View>
                            )}
                          </Td>
                          <Td width={104} right>
                            <Text style={[t.body, t.strong, t.num, t.right, { color: leftColor(row) }]}>{formatRound(row.remaining)}</Text>
                          </Td>
                        </Tr>
                      );
                    })}
                    <Tr style={styles.totalRow}>
                      <Td flex={27}>
                        <Text style={[t.body, t.strong]}>Total</Text>
                      </Td>
                      <Td flex={28} />
                      <Td width={104} right>
                        <Text style={[t.body, t.strong, t.num, t.right]}>{formatRound(pace.spent)}</Text>
                      </Td>
                      <Td width={172} right>
                        <Text style={[t.body, t.strong, t.num, { paddingHorizontal: 11 }]}>{formatRound(pace.budgeted)}</Text>
                      </Td>
                      <Td width={104} right>
                        <Text style={[t.body, t.strong, t.num, t.right, pace.left < 0 ? t.neg : t.pos]}>{formatRound(pace.left)}</Text>
                      </Td>
                    </Tr>
                  </Table>
                )}

                <View style={styles.tableFoot}>
                  <TextLink label="Manage categories and limits" onPress={() => router.push('/settings/budget-settings' as Href)} />
                </View>
              </Card>
            ) : null}

            {side.length > 0 ? <View style={[col(1, 290), { gap: narrow ? 16 : 20 }]}>{side.map((card, i) => <React.Fragment key={i}>{card}</React.Fragment>)}</View> : null}
          </Columns>
        </>
      )}
    </Page>
  );
}

/** The amount left in ink, amber when the budget is close to its limit, red when over. */
function leftColor(row: BudgetRow): string {
  if (row.state === 'over') return web.neg;
  if (row.state === 'close') return web.warn;
  if (row.isBill && row.used >= 1) return web.pos;
  return web.text;
}

/** The small line under a budget's name in the table. */
function rowMeta(row: BudgetRow, couple: boolean): string {
  if (row.isBill) return row.used >= 1 ? 'Bill · paid' : 'Bill';
  const parts: string[] = [];
  if (couple && !row.shared) parts.push('Private to you');
  if (!row.monthly) parts.push('Repeats within the month');
  return parts.join(' · ');
}

/** The note at the end of a stacked row: its state in words. */
function rowNote(row: BudgetRow, todayPct: number | null, couple: boolean): string {
  if (row.isBill) return 'Bill';
  if (row.state === 'over') return 'Over budget';
  if (row.state === 'close') return 'Close to limit';
  if (couple && !row.shared) return 'Private to you';
  if (todayPct == null) return '';
  if (row.pct > todayPct + 10) return 'Ahead of pace';
  if (row.pct < todayPct - 10) return 'Under pace';
  return 'On pace';
}

/** How the month is going: the pace in a sentence, the bar with today's line, and the four totals. */
function PaceCard({ pace, month, now, todayPct }: { pace: Pace; month: Month; now: Date; todayPct: number | null }) {
  const narrow = useNarrow();
  if (pace.state === 'none') return null;
  const sentence = paceSentence(pace, month, todayPct);
  const tag = todayPct == null && pace.state === 'on' ? { tone: 'pos' as Tone, label: 'Inside budget' } : PACE_TAG[pace.state];
  const bar = <MonthBar pct={pace.usedPct} todayPct={todayPct} month={month} now={now} label={sentence} tone={pace.state === 'over' ? 'over' : 'ok'} />;

  if (narrow) {
    return (
      <Card>
        <View style={styles.paceTop}>
          <Text style={[t.body2, t.medium]}>{pace.left < 0 ? 'Over your budgets' : 'Left in budgets'}</Text>
          <StatusTag tone={tag.tone} label={tag.label} />
        </View>
        <Text style={{ marginTop: 2, marginBottom: 12 }}>
          <Text style={[t.hero, t.heroNarrow, pace.left < 0 && t.neg]}>{formatRound(Math.abs(pace.left))}</Text>
          <Text style={t.muted}>{` of ${formatRound(pace.budgeted)}`}</Text>
        </Text>
        {bar}
        <Text style={[t.body2, { marginTop: 10 }]}>{sentence}</Text>
        {pace.outside > 0 ? <Text style={[t.meta, t.num, { marginTop: 6 }]}>{`${formatRound(pace.outside)} spent outside budgets.`}</Text> : null}
      </Card>
    );
  }

  return (
    <Card pad={24} style={styles.pace}>
      <View style={col(2, 360)}>
        <StatusTag tone={tag.tone} label={tag.label} icon={pace.state === 'on' ? 'checkmark' : 'alert-circle-outline'} />
        <Text style={styles.paceSentence}>{sentence}</Text>
        {bar}
      </View>
      <View style={[col(1, 320), styles.figures]}>
        <Figure label="Budgeted" value={formatRound(pace.budgeted)} />
        <Figure label="Spent" value={formatRound(pace.spent)} />
        <Figure label={pace.left < 0 ? 'Over your budgets' : 'Left in budgets'} value={formatRound(Math.abs(pace.left))} tone={pace.left < 0 ? 'neg' : 'pos'} />
        <Figure label="Spent outside budgets" value={formatRound(pace.outside)} />
      </View>
    </Card>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: 'pos' | 'neg' }) {
  return (
    <View style={styles.figure}>
      <Text style={t.meta}>{label}</Text>
      <Text style={[t.figure, tone === 'pos' && t.pos, tone === 'neg' && t.neg]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

function CompareCard({ changes, month, throughDay }: { changes: Change[]; month: Month; throughDay: number | null }) {
  const before = monthName(shiftMonth(month, -1));
  return (
    <Card>
      <H2>{`Compared with ${before}`}</H2>
      {throughDay != null ? <Text style={[t.meta, { marginTop: 2 }]}>{`The first ${throughDay} ${throughDay === 1 ? 'day' : 'days'} of each month`}</Text> : null}
      {changes.map((c) => (
        <View key={c.key} style={styles.compareRow}>
          <Text style={[t.body2, styles.flexText]} numberOfLines={1}>
            {c.name}
          </Text>
          <Text style={[t.body, t.strong, t.num, c.diff > 0 ? t.neg : t.pos]}>{`${formatRound(Math.abs(c.diff))} ${c.diff > 0 ? 'more' : 'less'}`}</Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  flexText: { flex: 1, minWidth: 0 },
  monthSwitch: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, backgroundColor: web.surface, borderWidth: 1, borderColor: web.borderStrong, borderRadius: 10 },
  monthName: { minWidth: 128, textAlign: 'center' },

  pace: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 40, rowGap: 24 },
  paceSentence: { color: web.text, fontSize: 18, lineHeight: 26, fontWeight: '500', maxWidth: 520, marginTop: 12, marginBottom: 14 },
  paceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24, rowGap: 18 },
  figure: { flexGrow: 1, flexShrink: 1, flexBasis: '40%', minWidth: 0 },

  coverAlert: { backgroundColor: web.negSoft, borderColor: web.negLine },

  tableHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 18, paddingHorizontal: 20, paddingBottom: 10 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hintLine: { width: 2, height: 14, backgroundColor: web.text },
  amountCell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  amountButton: { minHeight: 36, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: 'transparent', justifyContent: 'center' },
  amountButtonHover: { borderColor: web.borderStrong, backgroundColor: web.surface },
  totalRow: { backgroundColor: web.surface2 },
  tableFoot: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start', paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: web.line },

  stacked: { flexDirection: 'column', alignItems: 'stretch', gap: 8, paddingVertical: 14 },
  stackedLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },

  looseRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: web.line },
  compareRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingTop: 10 },
});
