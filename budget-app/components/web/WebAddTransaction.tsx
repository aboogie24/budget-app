// components/web/WebAddTransaction.tsx
//
// Add transaction on the web: a page with the form beside "What this changes" in a wide
// window, a bottom sheet over the page ground in a narrow one. It saves through the same
// payload builder as the phone screen (app/add-transaction.tsx).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { FREQUENCY_OPTIONS, buildTransactionPayload, needsDueDay, type TxType } from '@/app/add-transaction';
import { fetchBudgetSummary, fetchUserTransactions } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { goBackOr } from '@/utils/navigation';
import { CONTENT_READING_WIDTH, DISPLAY_FONT, web } from '@/utils/webLayout';
import { inScope, useWebScope } from '@/utils/webScope';
import { formatMoney, formatRelativeDay, formatRound, localDate } from './format';
import { useHousehold } from './household';
import { billsStillDue, leftToSpend, type BillLike } from './overviewModel';
import { budgetEffect, budgetForCategory, findLikelyDuplicate, monthTotals, parseAmount, txTitle, type SummaryBudget, type Tx } from './transactionsModel';
import { DateInput, Select, todayValue, useCategories } from './txControls';
import { BudgetBar, Button, Card, Chip, Columns, Field, H2, InlineError, Input, Page, PageHeader, SavedNote, SegmentedControl, Sheet, TextLink, col, t, useNarrow, useSavedFlash } from './ui';

const TYPES: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
];

const LIST = '/transaction/list';

export default function WebAddTransaction() {
  const params = useLocalSearchParams<{ type?: string }>();
  const router = useRouter();
  const narrow = useNarrow();
  const { userId, isCouple } = useHousehold();
  const scope = useWebScope();

  const [type, setType] = useState<TxType>(params.type === 'income' ? 'income' : 'expense');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [frequency, setFrequency] = useState('one-time');
  const [dueDay, setDueDay] = useState('');
  const [day, setDay] = useState(() => todayValue());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [saved, flashSaved] = useSavedFlash(3000);

  const categories = useCategories(type);

  // What the side panel needs. Each part is optional: a part that fails is left out of the panel.
  const [budgets, setBudgets] = useState<SummaryBudget[] | null>(null);
  const [spentByCategory, setSpentByCategory] = useState<Record<string, number> | null>(null);
  const [transactions, setTransactions] = useState<Tx[] | null>(null);
  const [bills, setBills] = useState<BillLike[] | null>(null);

  const loadContext = useCallback(async () => {
    const now = new Date();
    fetchBudgetSummary(now.getMonth() + 1, now.getFullYear())
      .then((data: any) => {
        setBudgets(Array.isArray(data?.budgets) ? data.budgets : []);
        setSpentByCategory(data?.spent_by_category || null);
      })
      .catch(() => {});
    fetchUserTransactions()
      .then((data) => setTransactions(data as Tx[]))
      .catch(() => {});
    api
      .getUserId()
      .then((uid) => (uid ? api.get<BillLike[]>('/auth/bills', { user_id: uid }) : []))
      .then((data) => setBills(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  // The router is read through a ref so `close` keeps one identity: the sheet re-runs its
  // focus handling whenever its onClose changes.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);
  const close = useCallback(() => goBackOr(routerRef.current, LIST), []);

  const changeType = (next: TxType) => {
    if (next === type) return;
    setType(next);
    // A category belongs to one type, as on the phone screen.
    setCategoryId('');
  };

  // ── Validation (shown after the first try, not while typing) ──
  const amountNum = parseAmount(amount);
  const category = categories.options.find((c) => c.id === categoryId) ?? null;
  const showDueDay = needsDueDay(type, frequency);
  const dueDayNum = parseInt(dueDay, 10);
  const dueDayValid = !showDueDay || (/^\d{1,2}$/.test(dueDay.trim()) && dueDayNum >= 1 && dueDayNum <= 31);
  const dayValid = !!localDate(day);
  const valid = amountNum != null && !!category && dueDayValid && dayValid;

  const amountError = tried && amountNum == null ? 'Enter an amount above zero.' : null;
  const categoryError = tried && !category ? 'Choose a category.' : null;
  const dueDayError = tried && !dueDayValid ? 'Enter a day from 1 to 31.' : null;
  const dayError = tried && !dayValid ? 'Choose a date.' : null;

  const save = async (another: boolean) => {
    if (saving) return;
    setTried(true);
    setSaveError(null);
    if (!valid || amountNum == null || !category) return;
    setSaving(true);
    try {
      const uid = await api.getUserId();
      if (!uid) throw new Error('Not signed in');
      const payload = buildTransactionPayload({
        userId: uid,
        type,
        amount: String(amountNum),
        category: { id: category.id, name: category.name },
        note: note.trim(),
        frequency,
        dueDay,
        // Today keeps the time it was entered, as on the phone; another day is that calendar day.
        date: day === todayValue() ? undefined : `${day}T00:00:00.000Z`,
      });
      await api.post('/auth/transactions', payload);
      if (another) {
        setAmount('');
        setNote('');
        setTried(false);
        flashSaved();
        loadContext();
      } else {
        close();
      }
    } catch {
      setSaveError('The transaction did not save. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  // ── What this changes ──
  const now = useMemo(() => new Date(), []);
  const entryDate = localDate(day) ?? now;
  const thisMonth = entryDate.getFullYear() === now.getFullYear() && entryDate.getMonth() === now.getMonth();
  const budget = type === 'expense' ? budgetForCategory(budgets, categoryId, categories.options.find((c) => c.id === categoryId)?.name, spentByCategory) : null;
  const effect = budget && amountNum != null && thisMonth ? budgetEffect(budget, amountNum) : null;
  const scoped = useMemo(() => (transactions && isCouple ? inScope(transactions, scope, userId) : transactions), [transactions, isCouple, scope, userId]);
  const month = scoped ? monthTotals(scoped, now) : null;
  const leftBefore = month && bills ? leftToSpend({ income: month.income, spent: month.spent, due: billsStillDue(isCouple ? inScope(bills, scope, userId) : bills), goals: 0 }, now).left : null;
  const leftAfter = leftBefore != null && amountNum != null && thisMonth ? leftBefore + (type === 'income' ? amountNum : -amountNum) : null;
  const duplicate = transactions && amountNum != null ? findLikelyDuplicate(transactions, { type, amount: amountNum, date: entryDate }) : null;

  const effectTitle = effect
    ? effect.state === 'over'
      ? `${effect.name} goes ${formatRound(-effect.left)} over`
      : `${effect.name} has ${formatRound(effect.left)} left after this`
    : null;
  const effectSub = effect ? `${formatRound(effect.before)} becomes ${formatRound(effect.after)} of ${formatRound(effect.budgeted)}` : null;

  const headline = (() => {
    if (amountNum == null) return { title: 'Enter an amount to see what it changes.', sub: null as string | null };
    if (!thisMonth) return { title: 'Dated outside this month', sub: 'This month’s budgets and left to spend do not change.' };
    if (type === 'income') {
      return { title: month ? `Income this month rises to ${formatRound(month.income + amountNum)}` : `Adds ${formatMoney(amountNum)} of income this month`, sub: 'Income adds to what is left to spend.' };
    }
    if (effect) return { title: effectTitle as string, sub: effectSub };
    if (!category) return { title: 'Choose a category to see its budget.', sub: null };
    return { title: `${category.name} has no budget`, sub: 'It still counts as spending this month.' };
  })();

  const duplicateDay = duplicate ? formatRelativeDay(duplicate.date) : '';
  const duplicateWhen = duplicateDay === 'Today' ? 'today' : duplicateDay === 'Yesterday' ? 'yesterday' : duplicateDay ? `on ${duplicateDay}` : 'recently';
  const duplicateText = duplicate ? `${txTitle(duplicate)}, ${formatMoney(Math.abs(duplicate.amount || 0))}, imported ${duplicateWhen}. Adding this would count it twice.` : null;

  const duplicateBox = duplicate ? (
    <View role="status" style={styles.duplicate}>
      <Text style={[t.body, t.strong]}>Already imported?</Text>
      <Text style={[t.meta, t.warn]}>{duplicateText}</Text>
      <View style={styles.linkRow}>
        <TextLink label="Open that transaction" small onPress={() => router.push(`/transaction/${duplicate.id}` as any)} />
      </View>
    </View>
  ) : null;

  const panel = (
    <View role="complementary" aria-label="What this changes" style={[col(1, 290), styles.panel]}>
      <H2 style={styles.panelTitle}>What this changes</H2>
      <View style={[styles.effect, effect?.state === 'over' && { borderColor: web.negLine }, effect?.state === 'close' && { borderColor: web.warnLine }, type === 'income' && amountNum != null && thisMonth && { borderColor: web.posLine }]}>
        <Text style={[t.body, amountNum == null ? null : t.strong]}>{headline.title}</Text>
        {headline.sub ? <Text style={t.meta}>{headline.sub}</Text> : null}
        {effect ? (
          <View style={{ marginTop: 10 }}>
            <BudgetBar pct={effect.afterPct} tone={effect.state === 'over' ? 'over' : effect.state === 'close' ? 'warn' : 'ok'} label={`${effect.name}: ${effectSub}`} />
          </View>
        ) : null}
      </View>
      {leftBefore != null ? (
        <View style={styles.line}>
          <Text style={[t.body2, { flex: 1 }]}>Left to spend this month</Text>
          <Text style={[t.body, t.strong, t.num, (leftAfter ?? leftBefore) < 0 && t.neg]}>
            {leftAfter != null ? `${formatRound(leftBefore)} becomes ${formatRound(leftAfter)}` : formatRound(leftBefore)}
          </Text>
        </View>
      ) : null}
      {duplicateBox}
    </View>
  );

  // The same facts in a few lines, for the sheet.
  const sentence = (text: string | null) => (text ? (text.endsWith('.') ? text : `${text}.`) : null);
  const compactSub = [sentence(headline.sub), leftAfter != null ? `Left to spend ${type === 'income' ? 'rises' : 'drops'} to ${formatRound(leftAfter)}.` : null].filter(Boolean).join(' ');
  const compact = (
    <>
      {amountNum != null ? (
        <View role="status" style={[styles.compact, effect?.state === 'over' || effect?.state === 'close' ? styles.compactWarn : null]}>
          <Text style={[t.body, t.strong, (effect?.state === 'over' || effect?.state === 'close') && t.warn]}>{headline.title}</Text>
          {compactSub ? <Text style={t.meta}>{compactSub}</Text> : null}
        </View>
      ) : null}
      {duplicateBox}
    </>
  );

  // ── Fields ──
  const typeSwitch = <SegmentedControl options={TYPES} value={type} onChange={changeType} label="Type" style={styles.stretch} />;

  const amountInput = (
    <TextInput
      value={amount}
      onChangeText={(v) => {
        setAmount(v.replace(/[^0-9.]/g, ''));
        if (saveError) setSaveError(null);
      }}
      onSubmitEditing={() => save(false)}
      inputMode="decimal"
      placeholder="0.00"
      placeholderTextColor={web.muted}
      accessibilityLabel="Amount"
      aria-invalid={!!amountError || undefined}
      autoFocus={!narrow}
      style={[styles.amountInput, narrow && styles.amountInputNarrow]}
    />
  );
  const sign = type === 'income' ? '+$' : '−$';

  const nameField = (
    <Field label={type === 'income' ? 'Received from' : 'Paid to'}>
      <Input
        value={note}
        onChangeText={setNote}
        onSubmitEditing={() => save(false)}
        maxLength={140}
        label={type === 'income' ? 'Received from' : 'Paid to'}
        placeholder={type === 'income' ? 'Paycheck, a refund, a client' : 'A shop, a person, a bill'}
      />
    </Field>
  );

  const noCategories = !categories.loading && !categories.failed && categories.options.length === 0;
  const categoryHint = categories.failed
    ? undefined
    : noCategories
      ? `No ${type} categories yet. They are created with your budgets.`
      : budget && thisMonth
        ? `${formatRound(Math.max(0, budget.budgeted - budget.spent))} left of ${formatRound(budget.budgeted)} this month`
        : undefined;

  const categoryField = (
    <Field label="Category" error={categoryError} hint={categoryHint} style={narrow ? undefined : styles.cell}>
      {categories.failed ? (
        <InlineError message="Categories did not load." onRetry={categories.reload} />
      ) : narrow ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll} contentContainerStyle={styles.chipRow}>
          {categories.options.map((c) => (
            <Chip key={c.id} label={c.label} active={c.id === categoryId} onPress={() => setCategoryId(c.id)} />
          ))}
        </ScrollView>
      ) : (
        <Select
          value={categoryId}
          onChange={setCategoryId}
          label="Category"
          placeholder={categories.loading ? 'Loading' : 'Choose a category'}
          invalid={!!categoryError}
          disabled={categories.loading || noCategories}
          options={categories.options.map((c) => ({ value: c.id, label: c.label }))}
        />
      )}
    </Field>
  );

  const dateField = (
    <Field label="Date" error={dayError} style={narrow ? undefined : styles.cell}>
      <DateInput value={day} onChange={setDay} label="Date" />
    </Field>
  );

  const repeatField = (
    <Field label="Repeats" style={narrow ? undefined : styles.cell}>
      <Select value={frequency} onChange={setFrequency} label="Repeats" options={FREQUENCY_OPTIONS} />
    </Field>
  );

  const dueDayField = showDueDay ? (
    <Field label="Due day of the month" error={dueDayError} style={narrow ? undefined : styles.cell}>
      <Input value={dueDay} onChangeText={(v) => setDueDay(v.replace(/[^0-9]/g, '').slice(0, 2))} onSubmitEditing={() => save(false)} inputMode="numeric" label="Due day of the month" placeholder="1 to 31" invalid={!!dueDayError} />
    </Field>
  ) : null;

  const saveLabel = type === 'income' ? 'Save income' : 'Save expense';
  const errorBox = saveError ? <InlineError message={saveError} onRetry={() => save(false)} /> : null;

  if (narrow) {
    return (
      <View style={styles.ground}>
        <Sheet title="Add transaction" onClose={close}>
          {typeSwitch}
          <View>
            <Text style={[t.meta, { textAlign: 'center' }]}>Amount</Text>
            <View style={styles.amountNarrow}>
              <Text aria-hidden style={[styles.signNarrow, type === 'income' && t.pos]}>
                {sign}
              </Text>
              {amountInput}
            </View>
            {amountError ? (
              <Text role="alert" style={[t.meta, t.neg, { textAlign: 'center' }]}>
                {amountError}
              </Text>
            ) : null}
          </View>
          {nameField}
          {categoryField}
          {dateField}
          {repeatField}
          {dueDayField}
          {compact}
          {errorBox}
          <View style={{ gap: 4 }}>
            <Button label={saveLabel} block loading={saving} onPress={() => save(false)} style={styles.saveNarrow} />
            <View style={styles.anotherRow}>
              <Button label="Save and add another" variant="text" disabled={saving} onPress={() => save(true)} />
              <SavedNote show={saved} />
            </View>
          </View>
        </Sheet>
      </View>
    );
  }

  return (
    <Page maxWidth={CONTENT_READING_WIDTH}>
      <PageHeader title="Add transaction" breadcrumb={[{ label: 'Transactions', onPress: () => router.replace(LIST) }, { label: 'Add transaction' }]} />
      <Columns style={{ alignItems: 'flex-start' }}>
        <Card style={[col(3, 540), { gap: 18 }]}>
          {typeSwitch}
          <Field label="Amount" error={amountError}>
            <View style={[styles.amountBox, !!amountError && { borderColor: web.negFill }]}>
              <Text aria-hidden style={[styles.sign, type === 'income' ? t.pos : null]}>
                {sign}
              </Text>
              {amountInput}
            </View>
          </Field>
          {nameField}
          <View style={styles.grid}>
            {categoryField}
            {dateField}
            {repeatField}
            {dueDayField}
          </View>
          {errorBox}
          <View style={styles.footer}>
            <View style={styles.footerHint}>
              <Text style={t.meta}>Enter saves. Transfers between your accounts come in from a linked bank.</Text>
            </View>
            <SavedNote show={saved} />
            <Button label="Cancel" variant="secondary" onPress={close} />
            <Button label="Save and add another" variant="secondary" disabled={saving} onPress={() => save(true)} />
            <Button label={saveLabel} loading={saving} onPress={() => save(false)} />
          </View>
        </Card>
        {panel}
      </Columns>
    </Page>
  );
}

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: web.bg },
  stretch: { alignSelf: 'stretch' },
  amountBox: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 16, borderWidth: 2, borderColor: web.accent, borderRadius: 12 },
  sign: { color: web.text2, fontFamily: DISPLAY_FONT, fontSize: 34, lineHeight: 42, fontWeight: '600' },
  amountInput: { flex: 1, minWidth: 0, minHeight: 44, color: web.text, fontFamily: DISPLAY_FONT, fontSize: 34, fontWeight: '600', fontVariant: ['tabular-nums'], outlineStyle: 'none' } as unknown as TextStyle,
  amountNarrow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 2 },
  signNarrow: { color: web.muted, fontFamily: DISPLAY_FONT, fontSize: 44, lineHeight: 52, fontWeight: '600' },
  amountInputNarrow: { flexGrow: 0, flexShrink: 1, flexBasis: 170, width: 170, fontSize: 44, minHeight: 52 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  cell: { flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 },
  chipScroll: { flexGrow: 0, flexShrink: 0 },
  chipRow: { gap: 8, paddingVertical: 2, alignItems: 'center' },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: web.line },
  footerHint: { flexGrow: 1, flexShrink: 1, flexBasis: 200 },
  saveNarrow: { minHeight: 52, borderRadius: 14 },
  anotherRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  panel: { gap: 16, padding: 22, borderRadius: 14, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface2 },
  panelTitle: { fontSize: 14, lineHeight: 20, color: web.text2 },
  effect: { padding: 16, borderRadius: 12, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface, gap: 2 },
  line: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 },
  duplicate: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: web.warnLine, backgroundColor: web.warnSoft, gap: 2 },
  linkRow: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  compact: { paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface2 },
  compactWarn: { borderColor: web.warnLine, backgroundColor: web.warnSoft },
});
