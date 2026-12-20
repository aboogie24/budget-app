// components/web/WebGoals.tsx
//
// The Goals page of the web app: the household's path, one card per savings goal that says
// whether it will arrive on time (and what fixes it when it will not), and the debts in the
// order they get paid. Goals, debts and plans are added and edited on their own screens.
import React, { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '@/utils/apiClient';
import { web } from '@/utils/webLayout';
import { inScope, useWebScope } from '@/utils/webScope';
import { formatDay, formatRound } from './format';
import {
  buildPath,
  goalPace,
  monthsFrom,
  monthYear,
  paidPct,
  parseAmount,
  payoff,
  payoffOrder,
  type Debt,
  type FrameworkLevel,
  type GoalPace,
  type Path,
  type SavingsGoal,
  type Strategy,
} from './goalsModel';
import { memberFirstName, useHousehold } from './household';
import {
  BudgetBar,
  Button,
  Card,
  col,
  Columns,
  EmptyState,
  Field,
  H2,
  InlineError,
  Input,
  Page,
  PageHeader,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  StatusTag,
  t,
  TextLink,
  useNarrow,
  type Tone,
} from './ui';

const EXTRAS = [
  { value: '0', label: 'None' },
  { value: '100', label: '$100' },
  { value: '250', label: '$250' },
  { value: '500', label: '$500' },
];

const STRATEGIES: { value: Strategy; label: string }[] = [
  { value: 'avalanche', label: 'Highest interest first' },
  { value: 'snowball', label: 'Smallest balance first' },
];

export default function WebGoals() {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const scope = useWebScope();

  const [goals, setGoals] = useState<SavingsGoal[] | null>(null);
  const [debts, setDebts] = useState<Debt[] | null>(null);
  const [level, setLevel] = useState<FrameworkLevel | null>(null);
  const [failed, setFailed] = useState({ goals: false, debts: false, level: false });
  const [strategy, setStrategy] = useState<Strategy>('avalanche');
  const [extra, setExtra] = useState('0');
  const [adding, setAdding] = useState<SavingsGoal | null>(null);

  const load = useCallback(async () => {
    const userId = await api.getUserId().catch(() => null);
    if (!userId) {
      setGoals((g) => g ?? []);
      setDebts((d) => d ?? []);
      return;
    }
    const mark = (key: 'goals' | 'debts' | 'level', bad: boolean) => setFailed((f) => (f[key] === bad ? f : { ...f, [key]: bad }));
    await Promise.all([
      api
        .get<SavingsGoal[]>('/auth/savings-goals', { user_id: userId })
        .then((data) => {
          setGoals(Array.isArray(data) ? data : []);
          mark('goals', false);
        })
        .catch(() => mark('goals', true)),
      api
        .get<Debt[]>('/auth/debts', { user_id: userId })
        .then((data) => {
          setDebts(Array.isArray(data) ? data : []);
          mark('debts', false);
        })
        .catch(() => mark('debts', true)),
      api
        .get<FrameworkLevel>('/auth/ai/framework-level')
        .then((data) => {
          setLevel(data && typeof data.level === 'number' ? data : null);
          mark('level', false);
        })
        .catch(() => mark('level', true)),
    ]);
  }, []);

  // Goals and debts are edited on other screens, so read again each time this one is shown.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shownGoals = useMemo(() => {
    const rows = inScope(goals || [], scope, household.userId).map((goal) => ({ goal, pace: goalPace(goal) }));
    // What needs a decision comes first; within a group, the household's own priority order.
    const rank = { behind: 0, no_plan: 1, on_track: 2, funded: 3 };
    return rows.sort((a, b) => rank[a.pace.status] - rank[b.pace.status] || (a.goal.priority || 99) - (b.goal.priority || 99) || a.goal.name.localeCompare(b.goal.name));
  }, [goals, scope, household.userId]);
  const shownDebts = useMemo(() => inScope(debts || [], scope, household.userId), [debts, scope, household.userId]);

  const path = useMemo(() => (level ? buildPath(level) : null), [level]);
  const savedTotal = shownGoals.reduce((s, r) => s + Math.max(0, r.goal.current_amount || 0), 0);
  const monthlyTotal = shownGoals.reduce((s, r) => s + r.pace.monthly, 0);

  return (
    <>
      <Page>
        <PageHeader title="Goals" sub="What you are saving for and what you are paying off">
          <Button label="Add a goal" icon="add" onPress={() => router.push('/savings')} />
        </PageHeader>

        {failed.level && !path ? (
          <Card>
            <H2 style={{ marginBottom: 10 }}>Your path</H2>
            <InlineError message="Your path did not load." onRetry={load} />
          </Card>
        ) : !path ? (
          <SkeletonCard rows={2} />
        ) : (
          <PathStrip path={path} narrow={narrow} stale={failed.level} onRetry={load} onOpen={() => router.push('/framework')} />
        )}

        <View role="region" aria-label="Saving for" style={{ gap: 12 }}>
          <SectionHeader
            title="Saving for"
            sub={goals && shownGoals.length > 0 ? `${formatRound(monthlyTotal)} a month set aside · ${formatRound(savedTotal)} saved in total` : undefined}
          />
          {failed.goals ? <InlineError message={goals ? 'Goals did not refresh. These figures may be out of date.' : 'Your goals did not load.'} onRetry={load} /> : null}
          {!goals ? (
            failed.goals ? null : (
              <Columns>
                <SkeletonCard style={col(1, 280)} />
                <SkeletonCard style={col(1, 280)} />
              </Columns>
            )
          ) : shownGoals.length === 0 ? (
            <Card>
              <EmptyState
                icon="flag-outline"
                title={goals.length > 0 ? 'No goals of your own yet' : 'No goals yet'}
                body="A goal sets money aside each month for something specific, like a trip or an emergency fund, and tells you whether you will get there by your date."
                action="Add a goal"
                onAction={() => router.push('/savings')}
              />
            </Card>
          ) : (
            <Columns>
              {shownGoals.map(({ goal, pace }) => (
                <GoalCard
                  key={goal.id}
                  goal={goal}
                  pace={pace}
                  narrow={narrow}
                  privateTo={household.isCouple && !goal.is_shared && !goal.household_id ? memberFirstName(household, goal.user_id) : null}
                  onAddMoney={() => setAdding(goal)}
                  onEdit={() => router.push('/savings')}
                  onPlan={() => router.push('/plans')}
                />
              ))}
            </Columns>
          )}
        </View>

        <View role="region" aria-label="Paying off" style={{ gap: 12 }}>
          <DebtsSection
            debts={debts ? shownDebts : null}
            failed={failed.debts}
            narrow={narrow}
            strategy={strategy}
            onStrategy={setStrategy}
            extra={extra}
            onExtra={setExtra}
            onRetry={load}
            onEdit={() => router.push('/debts')}
            onCalculator={() => router.push('/payoff-calculator')}
          />
        </View>
      </Page>

      {adding ? (
        <AddMoneySheet
          goal={adding}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}

function SectionHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <View style={styles.sectionHeader}>
      <H2 style={{ fontSize: 18, lineHeight: 24 }}>{title}</H2>
      {sub ? <Text style={[t.muted, t.num]}>{sub}</Text> : null}
    </View>
  );
}

// ─── The path ───────────────────────────────────────────────────

function PathStrip({ path, narrow, stale, onRetry, onOpen }: { path: Path; narrow: boolean; stale: boolean; onRetry: () => void; onOpen: () => void }) {
  const total = path.steps.length;
  const current = path.current;
  const position = current ? `Step ${current.n} of ${total}` : `All ${total} steps done`;
  const next = current ? (path.next ? `Next: ${path.next}.` : 'Everything on this step is done.') : 'You have finished the path.';

  if (narrow) {
    return (
      <Card>
        <View style={styles.pathTop}>
          <H2>Your path</H2>
          <Text style={[t.meta, t.strong, { color: web.linkStrong }]}>{position}</Text>
        </View>
        <View role="img" aria-label={path.alt} style={styles.strip}>
          {path.steps.map((s) => (
            <View key={s.n} style={[styles.segment, s.state === 'current' && { backgroundColor: web.accentLine }]}>
              {s.state !== 'later' ? <View style={[styles.segmentFill, { width: `${s.pct}%`, backgroundColor: s.state === 'done' ? web.posFill : web.accent }]} /> : null}
            </View>
          ))}
        </View>
        {current ? <Text style={[t.body, t.strong, { marginTop: 12 }]}>{`${current.name} · ${current.pct}%`}</Text> : null}
        <Text style={[t.body2, !current && { marginTop: 12 }]}>{next}</Text>
        <View style={styles.pathLink}>
          <TextLink label="See all the steps" onPress={onOpen} />
        </View>
        {stale ? <InlineError message="Your path did not refresh." onRetry={onRetry} /> : null}
      </Card>
    );
  }

  return (
    <Card pad={24}>
      <View style={styles.pathTop}>
        <H2>{`Your path · ${position.charAt(0).toLowerCase()}${position.slice(1)}`}</H2>
        <View style={styles.pathNext}>
          <Text style={[t.body2, { flexShrink: 1 }]}>{next}</Text>
          <TextLink label="See the steps" onPress={onOpen} small />
        </View>
      </View>
      <View role="list" aria-label={path.alt} style={styles.steps}>
        {path.steps.map((s) => (
          <View key={s.n} role="listitem" style={[styles.step, s.state === 'done' ? styles.stepDone : s.state === 'current' ? styles.stepCurrent : styles.stepLater]}>
            <View style={styles.stepTop}>
              <View aria-hidden style={[styles.dot, { backgroundColor: s.state === 'done' ? web.pos : s.state === 'current' ? web.accent : web.track }]}>
                <Text style={[styles.dotText, { color: s.state === 'later' ? web.text2 : web.onAccent }]}>{s.n}</Text>
              </View>
              <Text style={[t.micro, t.strong, { color: s.state === 'done' ? web.pos : s.state === 'current' ? web.linkStrong : web.muted }]}>
                {s.state === 'done' ? 'Done' : s.state === 'current' ? `In progress · ${s.pct}%` : 'Later'}
              </Text>
            </View>
            <Text style={[t.body, t.strong, { marginTop: 8 }]}>{s.name}</Text>
          </View>
        ))}
      </View>
      {stale ? (
        <View style={{ marginTop: 14 }}>
          <InlineError message="Your path did not refresh." onRetry={onRetry} />
        </View>
      ) : null}
    </Card>
  );
}

// ─── Savings goals ──────────────────────────────────────────────

const TAGS: Record<GoalPace['status'], { tone: Tone; label: string }> = {
  funded: { tone: 'pos', label: 'Reached' },
  on_track: { tone: 'pos', label: 'On track' },
  behind: { tone: 'warn', label: 'Behind' },
  no_plan: { tone: 'neutral', label: 'No plan yet' },
};

/** One plain sentence on where the goal stands, and the fix when it is behind. */
function paceLine(goal: SavingsGoal, pace: GoalPace): string {
  const monthly = `${formatRound(pace.monthly)} a month`;
  const due = formatDay(goal.target_date);
  if (pace.status === 'funded') return 'Fully saved.';
  if (pace.status === 'no_plan') return 'Nothing is set aside each month and there is no date yet. Add either to see when you get there.';
  if (pace.status === 'on_track') return pace.arrival ? `${monthly} gets you there in ${monthYear(pace.arrival)}.` : '';
  if (pace.pastDue) return `The date${due ? `, ${due},` : ''} has passed with ${formatRound(pace.remaining)} still to save. Pick a new date.`;
  const fix = formatRound(pace.neededMonthly || 0);
  if (!pace.arrival || pace.monthsLate == null) return `Nothing is set aside each month yet. ${fix} a month gets you there by ${due}.`;
  const late = pace.monthsLate === 1 ? 'a month' : `${pace.monthsLate} months`;
  return `At ${monthly} you arrive in ${monthYear(pace.arrival)}, ${late} after your date. ${fix} a month closes the gap.`;
}

function GoalCard({
  goal,
  pace,
  narrow,
  privateTo,
  onAddMoney,
  onEdit,
  onPlan,
}: {
  goal: SavingsGoal;
  pace: GoalPace;
  narrow: boolean;
  privateTo: string | null;
  onAddMoney: () => void;
  onEdit: () => void;
  onPlan: () => void;
}) {
  const tag = TAGS[pace.status];
  const saved = formatRound(Math.max(0, goal.current_amount || 0));
  const target = formatRound(Math.max(0, goal.target_amount || 0));
  const linked = !!goal.linked_balance_id;

  // When behind, the fix leads: the monthly amount is set in the plan, a passed date on the goal.
  const fix =
    pace.status !== 'behind'
      ? null
      : pace.pastDue
        ? { label: 'Set a new date', onPress: onEdit }
        : { label: pace.monthly > 0 ? `Raise to ${formatRound(pace.neededMonthly || 0)}` : `Set aside ${formatRound(pace.neededMonthly || 0)} a month`, onPress: onPlan };

  return (
    <Card style={[col(1, 280), styles.goal]}>
      <View style={styles.goalTop}>
        <Text role="heading" aria-level={3} style={[t.h2, { flex: 1, minWidth: 0 }]} numberOfLines={2}>
          {goal.name}
        </Text>
        <StatusTag tone={tag.tone} label={tag.label} />
      </View>
      {privateTo ? <StatusTag tone="neutral" icon="lock-closed-outline" label={`Private to ${privateTo}`} /> : null}
      <Text style={t.muted}>
        <Text style={[t.figure, !narrow && { fontSize: 30, lineHeight: 36 }]}>{saved}</Text>
        {` of ${target}`}
      </Text>
      <BudgetBar pct={pace.pct} tone="accent" label={`${goal.name}: ${saved} saved of ${target}, ${pace.pct}%. ${tag.label}.`} />
      <Text style={t.body2}>{paceLine(goal, pace)}</Text>
      {linked ? <Text style={t.meta}>{`Follows the balance of ${goal.linked_account_name || 'a linked account'}.`}</Text> : null}
      <View style={styles.goalActions}>
        {fix ? <Button label={fix.label} onPress={fix.onPress} accessibilityLabel={`${fix.label}: ${goal.name}`} style={styles.goalButton} /> : null}
        {/* A linked goal takes its amount from the account, so there is nothing to add by hand. */}
        {!linked && pace.status !== 'funded' ? (
          <Button label="Add money" variant="secondary" onPress={onAddMoney} accessibilityLabel={`Add money to ${goal.name}`} style={styles.goalButton} />
        ) : null}
        <Button label="Edit" variant="secondary" onPress={onEdit} accessibilityLabel={`Edit ${goal.name}`} style={styles.goalButton} />
      </View>
    </Card>
  );
}

/** "Add money": raises what is saved, through the same call the savings screen uses. */
function AddMoneySheet({ goal, onClose, onSaved }: { goal: SavingsGoal; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const amount = parseAmount(text);
  const saved = Math.max(0, goal.current_amount || 0);

  const save = async () => {
    if (saving) return;
    if (amount === null) {
      setError('Enter an amount, like 150.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/auth/savings-goals/${goal.id}/progress`, { current_amount: Math.round((saved + amount) * 100) / 100 });
      onSaved();
    } catch {
      setError('That did not save. Try again.');
      setSaving(false);
    }
  };

  return (
    <Sheet title={`Add money to ${goal.name}`} onClose={onClose} width={440}>
      <Text style={t.body2}>{`${formatRound(saved)} saved of ${formatRound(goal.target_amount || 0)}. This records money you have already put aside; it does not move money between accounts.`}</Text>
      <Field label="Amount to add" error={error} hint={amount !== null ? `Saved becomes ${formatRound(saved + amount)}.` : undefined}>
        <Input
          label="Amount to add"
          value={text}
          onChangeText={(v) => {
            setText(v);
            setError(null);
          }}
          onSubmitEditing={save}
          inputMode="decimal"
          placeholder="150"
          invalid={!!error}
          autoFocus
        />
      </Field>
      <View style={styles.sheetActions}>
        <Button label="Cancel" variant="secondary" onPress={onClose} />
        <Button label="Add money" onPress={save} loading={saving} />
      </View>
    </Sheet>
  );
}

// ─── Debts ──────────────────────────────────────────────────────

function DebtsSection({
  debts,
  failed,
  narrow,
  strategy,
  onStrategy,
  extra,
  onExtra,
  onRetry,
  onEdit,
  onCalculator,
}: {
  debts: Debt[] | null;
  failed: boolean;
  narrow: boolean;
  strategy: Strategy;
  onStrategy: (s: Strategy) => void;
  extra: string;
  onExtra: (e: string) => void;
  onRetry: () => void;
  onEdit: () => void;
  onCalculator: () => void;
}) {
  const now = useMemo(() => new Date(), []);
  const order = useMemo(() => payoffOrder(debts || [], strategy), [debts, strategy]);
  const base = useMemo(() => payoff(order, 0, strategy), [order, strategy]);
  const extraAmount = Number(extra) || 0;
  const faster = useMemo(() => (extraAmount > 0 ? payoff(order, extraAmount, strategy) : null), [order, extraAmount, strategy]);

  const owed = order.reduce((s, d) => s + d.balance, 0);
  const monthly = order.reduce((s, d) => s + Math.max(0, d.min_payment || 0), 0);
  const cleared = (debts || []).filter((d) => !((d.balance || 0) > 0));

  const header = <SectionHeader title="Paying off" sub={order.length > 0 ? `${formatRound(owed)} owed · ${formatRound(monthly)} a month going to debts` : undefined} />;
  const error = failed ? <InlineError message={debts ? 'Debts did not refresh. These figures may be out of date.' : 'Your debts did not load.'} onRetry={onRetry} /> : null;

  if (!debts) {
    return (
      <>
        {header}
        {error || (
          <Columns>
            <SkeletonCard rows={4} style={col(3, 520)} />
            <SkeletonCard rows={2} style={col(1, 300)} />
          </Columns>
        )}
      </>
    );
  }

  if (debts.length === 0) {
    return (
      <>
        {header}
        {error}
        <Card>
          <EmptyState
            icon="card-outline"
            title="No debts added"
            body="Add a loan or a card you are paying down to see the order to pay them in and the month you will be debt-free."
            action="Add a debt"
            onAction={onEdit}
          />
        </Card>
      </>
    );
  }

  const sooner = faster && faster.months != null && base.months != null ? base.months - faster.months : 0;
  const savedInterest = faster ? Math.max(0, base.interest - faster.interest) : 0;

  const list = (
    <Card style={[col(3, 520), { paddingBottom: 8 }]}>
      <View style={styles.debtsTop}>
        <Text role="heading" aria-level={3} style={t.h2}>
          Payoff order
        </Text>
        {order.length > 1 ? <SegmentedControl options={STRATEGIES} value={strategy} onChange={onStrategy} label="Payoff order" style={narrow ? { alignSelf: 'stretch' } : undefined} /> : null}
      </View>
      {order.length === 0 ? <Text style={[t.body2, { paddingVertical: 12 }]}>Every debt here is paid off.</Text> : null}
      {order.map((d, i) => {
        const months = base.perDebt[d.id];
        const pct = paidPct(d);
        const original = d.original_balance && d.original_balance > d.balance ? d.original_balance : null;
        const meta = [
          d.apr ? `${Number(d.apr.toFixed(2))}% APR` : 'No interest recorded',
          d.min_payment ? `${formatRound(d.min_payment)} a month` : 'No monthly payment set',
          i === 0 && order.length > 1 ? 'extra goes here first' : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const done = months != null ? monthYear(monthsFrom(now, months), true) : null;
        const bar = <BudgetBar pct={pct} tone="pos" label={`${d.name}: ${pct}% paid off, ${formatRound(d.balance)} left${original ? ` of ${formatRound(original)}` : ''}.`} />;
        return (
          <View key={d.id} style={styles.debtRow}>
            <View aria-hidden style={styles.order}>
              <Text style={styles.orderText}>{i + 1}</Text>
            </View>
            {narrow ? (
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.debtNameRow}>
                  <Text style={[t.body, t.strong, { flex: 1, minWidth: 0 }]} numberOfLines={1}>
                    {d.name}
                  </Text>
                  <Text style={[t.body, t.strong, t.num]}>{formatRound(d.balance)}</Text>
                </View>
                <Text style={t.meta}>{meta}</Text>
                <View style={{ marginTop: 8 }}>{bar}</View>
                <Text style={[t.meta, { marginTop: 4 }]}>{done ? `Paid off ${done}` : 'No end date at this payment'}</Text>
              </View>
            ) : (
              <>
                <View style={col(2, 220)}>
                  <Text style={[t.body, t.strong]} numberOfLines={1}>
                    {d.name}
                  </Text>
                  <Text style={t.meta}>{meta}</Text>
                  <View style={{ marginTop: 8 }}>{bar}</View>
                </View>
                <View style={[col(1, 110), { alignItems: 'flex-end' }]}>
                  <Text style={[t.body, t.strong, t.num]}>{formatRound(d.balance)}</Text>
                  <Text style={[t.meta, t.num]}>{original ? `left of ${formatRound(original)}` : 'left'}</Text>
                </View>
                <View style={[col(1, 110), { alignItems: 'flex-end' }]}>
                  <Text style={[t.body, t.strong]}>{done || 'No end date'}</Text>
                  <Text style={t.meta}>{done ? 'paid off' : 'at this payment'}</Text>
                </View>
              </>
            )}
          </View>
        );
      })}
      {cleared.length > 0 ? (
        <Text style={[t.meta, styles.debtFoot]}>{`Already paid off: ${cleared.map((d) => d.name).join(', ')}.`}</Text>
      ) : null}
      <View style={[styles.debtFoot, styles.debtLinks]}>
        <Text style={[t.meta, { flex: 1, minWidth: 180 }]}>Extra payments go to the top of the list. Dates assume the monthly payments shown.</Text>
        <TextLink label="Edit debts" onPress={onEdit} small />
      </View>
    </Card>
  );

  const side = (
    <Card style={[col(1, 300), { alignSelf: 'flex-start', gap: 12 }]}>
      <View>
        <Text role="heading" aria-level={3} style={t.h2}>
          Debt-free by
        </Text>
        <Text style={[t.figure, { fontSize: narrow ? 26 : 34, lineHeight: narrow ? 32 : 40, marginTop: 6 }]}>
          {order.length === 0 ? 'Done' : base.months != null ? monthYear(monthsFrom(now, base.months)) : 'No end date'}
        </Text>
        <Text style={[t.body2, { marginTop: 4 }]}>
          {order.length === 0
            ? 'Nothing left to pay.'
            : base.months != null
              ? 'On your current payments.'
              : 'At least one debt has a monthly payment that does not cover its interest.'}
        </Text>
      </View>
      {order.length > 0 ? (
        <>
          <View style={{ gap: 6 }}>
            <Text style={[t.body, t.strong]}>Pay extra each month</Text>
            <SegmentedControl options={EXTRAS} value={extra} onChange={onExtra} label="Pay extra each month" style={{ alignSelf: 'stretch' }} />
          </View>
          <View role="status" aria-live="polite">
            {faster && faster.months != null ? (
              <View style={styles.sooner}>
                <Text style={[t.body, t.strong, t.pos]}>
                  {sooner > 0 ? `Debt-free ${sooner === 1 ? 'a month' : `${sooner} months`} sooner` : base.months == null ? `Debt-free with ${formatRound(extraAmount)} extra` : 'Debt-free in the same month'}
                </Text>
                <Text style={[t.meta, t.pos]}>
                  {`${monthYear(monthsFrom(now, faster.months))}${base.months != null && savedInterest >= 1 ? `, saving about ${formatRound(savedInterest)} in interest` : ''}`}
                </Text>
              </View>
            ) : faster ? (
              <Text style={t.meta}>Even with this extra, the payments do not clear every debt.</Text>
            ) : (
              <Text style={t.meta}>Pick an amount to see how much sooner you would finish.</Text>
            )}
          </View>
        </>
      ) : null}
      <Button label="Payoff calculator" variant="secondary" block onPress={onCalculator} />
    </Card>
  );

  return (
    <>
      {header}
      {error}
      {/* The phone-width mock leads with the date, then the list. */}
      <Columns style={{ alignItems: 'flex-start' }}>
        {narrow ? side : list}
        {narrow ? list : side}
      </Columns>
    </>
  );
}

const styles = StyleSheet.create({
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 12, rowGap: 2 },

  pathTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: 20, rowGap: 8 },
  pathNext: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 4, flexShrink: 1 },
  pathLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  strip: { flexDirection: 'row', gap: 4, marginTop: 12 },
  segment: { flex: 1, height: 8, borderRadius: 4, backgroundColor: web.track, overflow: 'hidden' },
  segmentFill: { height: 8, borderRadius: 4 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 18 },
  step: { flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1 },
  stepDone: { borderColor: web.posLine, backgroundColor: web.posSoft },
  // The thicker border marks the step in progress; the padding gives back the extra pixel.
  stepCurrent: { borderWidth: 2, borderColor: web.accent, backgroundColor: web.accentSoft, paddingVertical: 11, paddingHorizontal: 13 },
  stepLater: { borderStyle: 'dashed', borderColor: web.dash, backgroundColor: web.surface },
  stepTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dotText: { fontSize: 12, fontWeight: '700' },

  goal: { gap: 12 },
  goalTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  goalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 'auto' },
  goalButton: { flexGrow: 1, flexShrink: 1, flexBasis: 110, alignSelf: 'auto' },
  sheetActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },

  debtsTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 8 },
  debtRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 8, paddingVertical: 14, borderTopWidth: 1, borderTopColor: web.line },
  debtNameRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  debtFoot: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line },
  debtLinks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  order: { width: 26, height: 26, borderRadius: 13, backgroundColor: web.ink, alignItems: 'center', justifyContent: 'center' },
  orderText: { color: web.onInk, fontSize: 12, fontWeight: '700' },
  sooner: { padding: 14, borderRadius: 10, backgroundColor: web.posSoft, gap: 2 },
});
