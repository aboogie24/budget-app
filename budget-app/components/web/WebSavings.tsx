// components/web/WebSavings.tsx
//
// The Savings goals page in the web app: three figures for the goals together, then one row per
// goal (a table in a wide window, stacked rows at phone width). Goals are added and changed in
// SavingsGoalDialog; a goal tracked by hand has its saved amount set here.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { api } from '@/utils/apiClient';
import { fetchAccountBalances } from '@/utils/api';
import { formatRound, localDate } from './format';
import { goalPace, type GoalPace, type SavingsGoal } from './goalsModel';
import SavingsGoalDialog, { type GoalAccount } from './SavingsGoalDialog';
import {
  BudgetBar,
  Button,
  Card,
  Columns,
  EmptyState,
  Field,
  InlineError,
  Input,
  ListRow,
  Page,
  PageHeader,
  Sheet,
  SkeletonCard,
  StatCard,
  StatusTag,
  Table,
  Td,
  Th,
  Tr,
  col,
  t,
  useNarrow,
  type Tone,
} from './ui';

const TAGS: Record<GoalPace['status'], { tone: Tone; label: string }> = {
  funded: { tone: 'pos', label: 'Reached' },
  on_track: { tone: 'pos', label: 'On track' },
  behind: { tone: 'warn', label: 'Behind' },
  no_plan: { tone: 'neutral', label: 'No plan yet' },
};

/** "Feb 28, 2027" from the goal's date, read as a calendar day; "No date" without one. */
export function goalDateLabel(iso: string | null | undefined): string {
  const d = localDate(iso);
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No date';
}

/** An amount of zero or more, or null when the text is not an amount. */
export function parseSaved(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** Saved, still to save and the monthly amount from plans, over every goal. */
export function savingsTotals(goals: SavingsGoal[]): { saved: number; toGo: number; monthly: number } {
  return goals.reduce(
    (sum, g) => {
      const pace = goalPace(g);
      return { saved: sum.saved + Math.max(0, g.current_amount || 0), toGo: sum.toGo + pace.remaining, monthly: sum.monthly + pace.monthly };
    },
    { saved: 0, toGo: 0, monthly: 0 },
  );
}

type Form = { name: string; target: string; date: string; linkedId: string | null; current: string; priority: string };
const EMPTY: Form = { name: '', target: '', date: '', linkedId: null, current: '', priority: '' };

export default function WebSavings() {
  const router = useRouter();
  const narrow = useNarrow();
  const [goals, setGoals] = useState<SavingsGoal[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [accounts, setAccounts] = useState<GoalAccount[]>([]);
  const accountsLoaded = useRef(false);

  // null: the dialog is closed. `editing` is the goal being changed, or null for a new one.
  const [form, setForm] = useState<Form | null>(null);
  const [editing, setEditing] = useState<SavingsGoal | null>(null);
  const [touched, setTouched] = useState({ name: false, target: false });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<SavingsGoal | null>(null);

  const load = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      const data = userId ? await api.get<SavingsGoal[]>('/auth/savings-goals', { user_id: userId }) : [];
      setGoals(Array.isArray(data) ? data : []);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const open = (goal: SavingsGoal | null) => {
    if (!accountsLoaded.current) {
      accountsLoaded.current = true;
      // Without the list the form still works; it just offers no account to follow.
      fetchAccountBalances()
        .then((list) => setAccounts(Array.isArray(list) ? list : []))
        .catch(() => {});
    }
    setEditing(goal);
    setTouched({ name: false, target: false });
    setSaveError(null);
    setForm(
      goal
        ? {
            name: goal.name,
            target: String(goal.target_amount),
            date: (goal.target_date || '').slice(0, 10),
            linkedId: goal.linked_balance_id || null,
            current: String(goal.current_amount),
            priority: goal.priority ? String(goal.priority) : '',
          }
        : EMPTY,
    );
  };

  const set = (part: Partial<Form>) => setForm((f) => (f ? { ...f, ...part } : f));
  const target = form ? Number(form.target) : NaN;
  const nameOk = !!form && form.name.trim().length > 0;
  const targetOk = !!form && !!form.target && Number.isFinite(target) && target > 0;

  const save = async () => {
    if (!form || saving) return;
    if (!nameOk || !targetOk) {
      setTouched({ name: true, target: true });
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const payload = {
        user_id: await api.getUserId(),
        name: form.name.trim(),
        target_amount: target,
        current_amount: parseFloat(form.current) || 0,
        target_date: form.date.trim(),
        priority: parseInt(form.priority, 10) || 0,
        is_shared: false,
        // null clears the link; with a link the server takes the saved amount from the account.
        linked_balance_id: form.linkedId,
      };
      if (editing) await api.put(`/auth/savings-goals/${editing.id}`, payload);
      else await api.post('/auth/savings-goals', payload);
      setForm(null);
      load();
    } catch (e: any) {
      setSaveError(e?.status === 409 ? 'That account already belongs to another goal.' : 'That did not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const totals = savingsTotals(goals || []);
  const header = (
    <PageHeader title="Savings goals" sub="What you are saving for, and how far along each one is" breadcrumb={[{ label: 'Goals', onPress: () => router.push('/(tabs)/goals' as Href) }, { label: 'Savings goals' }]}>
      <Button label="Add a goal" icon="add" onPress={() => open(null)} />
    </PageHeader>
  );

  return (
    <>
      <Page>
        {header}
        {failed ? <InlineError message={goals ? 'Goals did not refresh. These figures may be out of date.' : 'Your goals did not load.'} onRetry={load} /> : null}

        {!goals ? (
          failed ? null : (
            <>
              <SkeletonCard rows={1} />
              <SkeletonCard rows={4} />
            </>
          )
        ) : goals.length === 0 ? (
          <Card>
            <EmptyState
              icon="flag-outline"
              title="No goals yet"
              body="A goal sets money aside for something specific, like a trip or an emergency fund, and shows whether you will get there by your date."
              action="Add a goal"
              onAction={() => open(null)}
            />
          </Card>
        ) : (
          <>
            <Columns>
              <StatCard label="Saved" value={formatRound(totals.saved)} sub={`across ${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}`} style={col(1, 200)} />
              <StatCard label="Still to save" value={formatRound(totals.toGo)} style={col(1, 200)} />
              <StatCard label="Set aside each month" value={formatRound(totals.monthly)} sub="from your plans" style={col(1, 200)} />
            </Columns>

            <Card pad={0}>
              {narrow ? (
                <View style={{ paddingHorizontal: 16 }}>
                  {goals.map((g, i) => (
                    <GoalStack key={g.id} goal={g} first={i === 0} onEdit={() => open(g)} onUpdate={() => setUpdating(g)} />
                  ))}
                </View>
              ) : (
                <Table label="Savings goals" minWidth={760}>
                  <Tr head>
                    <Th flex={3}>Goal</Th>
                    <Th flex={4}>Progress</Th>
                    <Th flex={2}>By</Th>
                    <Th flex={2}>Kept in</Th>
                    <Th width={210} />
                  </Tr>
                  {goals.map((g) => {
                    const pace = goalPace(g);
                    return (
                      <Tr key={g.id}>
                        <Td flex={3}>
                          <View style={styles.nameCell}>
                            <Text style={[t.body, t.strong]} numberOfLines={1}>
                              {g.name}
                            </Text>
                            <StatusTag tone={TAGS[pace.status].tone} label={TAGS[pace.status].label} />
                          </View>
                          <Text style={t.meta}>{fundingLine(pace)}</Text>
                        </Td>
                        <Td flex={4}>
                          <Text style={[t.body2, t.num, { marginBottom: 6 }]}>{`${formatRound(g.current_amount || 0)} of ${formatRound(g.target_amount || 0)} · ${pace.pct}%`}</Text>
                          <BudgetBar pct={pace.pct} tone={pace.status === 'funded' ? 'pos' : 'accent'} label={progressLabel(g, pace)} />
                        </Td>
                        <Td flex={2}>{goalDateLabel(g.target_date)}</Td>
                        <Td flex={2}>{keptIn(g)}</Td>
                        <Td width={210} right>
                          <Actions goal={g} onEdit={() => open(g)} onUpdate={() => setUpdating(g)} />
                        </Td>
                      </Tr>
                    );
                  })}
                </Table>
              )}
            </Card>
          </>
        )}
      </Page>

      {form ? (
        <SavingsGoalDialog
          editing={!!editing}
          name={form.name}
          onName={(name) => set({ name })}
          nameError={touched.name && !nameOk ? 'Name your goal' : null}
          onNameBlur={() => setTouched((v) => ({ ...v, name: true }))}
          target={form.target}
          onTarget={(v) => set({ target: v })}
          targetError={touched.target && !targetOk ? 'Enter a target amount, like 3000' : null}
          onTargetBlur={() => setTouched((v) => ({ ...v, target: true }))}
          date={form.date}
          onDate={(date) => set({ date })}
          accounts={accounts}
          linkedId={form.linkedId}
          onLinked={(linkedId) => set({ linkedId })}
          current={form.current}
          onCurrent={(current) => set({ current })}
          priority={form.priority}
          onPriority={(priority) => set({ priority })}
          saving={saving}
          saveError={saveError}
          onSave={save}
          onClose={() => setForm(null)}
        />
      ) : null}

      {updating ? (
        <UpdateSavedSheet
          goal={updating}
          onClose={() => setUpdating(null)}
          onSaved={() => {
            setUpdating(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}

const keptIn = (g: SavingsGoal) => (g.linked_balance_id ? g.linked_account_name || 'A linked account' : 'Tracked by hand');
const fundingLine = (pace: GoalPace) => (pace.monthly > 0 ? `${formatRound(pace.monthly)} a month from plans` : pace.status === 'funded' ? 'Target reached' : 'Not funded by a plan yet');
const progressLabel = (g: SavingsGoal, pace: GoalPace) =>
  `${g.name}: ${formatRound(g.current_amount || 0)} saved of ${formatRound(g.target_amount || 0)}, ${pace.pct}%. ${TAGS[pace.status].label}.`;

function Actions({ goal, onEdit, onUpdate }: { goal: SavingsGoal; onEdit: () => void; onUpdate: () => void }) {
  return (
    <View style={styles.actions}>
      {/* A goal that follows an account takes its saved amount from the balance. */}
      {goal.linked_balance_id ? null : <Button label="Update saved" variant="secondary" small onPress={onUpdate} accessibilityLabel={`Update what is saved for ${goal.name}`} />}
      <Button label="Edit" variant="secondary" small onPress={onEdit} accessibilityLabel={`Edit ${goal.name}`} />
    </View>
  );
}

/** One goal at phone width: the table's cells stacked. */
function GoalStack({ goal, first, onEdit, onUpdate }: { goal: SavingsGoal; first: boolean; onEdit: () => void; onUpdate: () => void }) {
  const pace = goalPace(goal);
  return (
    <ListRow first={first}>
      <View style={{ flex: 1, minWidth: 0, gap: 8, paddingVertical: 4 }}>
        <View style={styles.nameCell}>
          <Text style={[t.body, t.strong, { flexShrink: 1 }]} numberOfLines={1}>
            {goal.name}
          </Text>
          <StatusTag tone={TAGS[pace.status].tone} label={TAGS[pace.status].label} />
        </View>
        <Text style={[t.body2, t.num]}>{`${formatRound(goal.current_amount || 0)} of ${formatRound(goal.target_amount || 0)} · ${pace.pct}%`}</Text>
        <BudgetBar pct={pace.pct} tone={pace.status === 'funded' ? 'pos' : 'accent'} label={progressLabel(goal, pace)} />
        <Text style={t.meta}>{[goalDateLabel(goal.target_date), keptIn(goal), fundingLine(pace)].join(' · ')}</Text>
        <Actions goal={goal} onEdit={onEdit} onUpdate={onUpdate} />
      </View>
    </ListRow>
  );
}

function UpdateSavedSheet({ goal, onClose, onSaved }: { goal: SavingsGoal; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(String(goal.current_amount || 0));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    const amount = parseSaved(text);
    if (amount === null) {
      setError('Enter an amount, like 1500.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/auth/savings-goals/${goal.id}/progress`, { current_amount: amount });
      onSaved();
    } catch {
      setError('That did not save. Try again.');
      setSaving(false);
    }
  };

  return (
    <Sheet title={`Saved for ${goal.name}`} onClose={onClose} width={440}>
      <Text style={t.body2}>{`The target is ${formatRound(goal.target_amount || 0)}. Enter the total you have put aside so far; this does not move money between accounts.`}</Text>
      <Field label="Saved so far" error={error}>
        <Input
          label="Saved so far, in dollars"
          value={text}
          onChangeText={(v) => {
            setText(v);
            setError(null);
          }}
          onSubmitEditing={save}
          inputMode="decimal"
          invalid={!!error}
          autoFocus
        />
      </Field>
      <View style={[styles.actions, { marginTop: 4 }]}>
        <Button label="Cancel" variant="secondary" onPress={onClose} />
        <Button label="Save" onPress={save} loading={saving} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  nameCell: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
});
