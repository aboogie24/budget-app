// components/web/WebTransactionDetail.tsx
//
// One transaction on the web: the amount, what still needs deciding (its category), the
// details and the actions the phone screen offers (edit, split, delete). The same content at
// every width; in a wide window it sits in a centred column under a breadcrumb.
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import SplitTransactionModal from '@/components/SplitTransactionModal';
import { fetchBudgetSummary, fetchUserTransactions } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { needsReview } from '@/utils/reviewQueue';
import { web } from '@/utils/webLayout';
import { formatMoney, formatRelativeDay, formatRound, localDate } from './format';
import { memberFirstName, useHousehold } from './household';
import { budgetForCategory, categoryOf, isImported, lacksCategory, signedAmount, sourceLabel, txTitle, type SummaryBudget, type Tx } from './transactionsModel';
import { CategoryPill, CategorySheet, DetailLine, type CategoryOption } from './txControls';
import { Avatar, BudgetBar, Button, Card, EmptyState, H2, InlineError, Page, PageHeader, SavedNote, Sheet, SkeletonCard, StatusTag, budgetTone, t, useNarrow, useSavedFlash } from './ui';

const LIST = '/transaction/list';

/** A stored value with no real time of day: a bare date or midnight UTC. */
const isDateOnly = (raw: string) => /^\d{4}-\d{2}-\d{2}$/.test(raw) || /T00:00(:00)?(\.0+)?(Z|\+00:00)?$/.test(raw);

/** "Saturday, Dec 19" with the year when it is not this one, and the time when the entry has one. */
function fullDate(raw: string | undefined, now: Date = new Date()): string {
  const d = localDate(raw);
  if (!d || !raw) return 'No date';
  const day = d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return isDateOnly(raw) ? day : `${day}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}`;
}

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export default function WebTransactionDetail({ id }: { id: string }) {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const { isCouple } = household;

  const [tx, setTx] = useState<Tx | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading');
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [budgets, setBudgets] = useState<SummaryBudget[] | null>(null);
  const [spentByCategory, setSpentByCategory] = useState<Record<string, number> | null>(null);

  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savedText, setSavedText] = useState('Saved');
  const [saved, flashSaved] = useSavedFlash(4000);
  const [splitOpen, setSplitOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // The same request the phone screen makes: the list, then the one with this id.
  const load = useCallback(() => {
    api
      .getUserId()
      .then((uid) => {
        setUserId(uid || null);
        return fetchUserTransactions();
      })
      .then((all) => {
        const found = (all as Tx[]).find((row) => String(row.id) === String(id));
        setRefreshFailed(false);
        if (found) setTx(found);
        setState(found ? 'ready' : 'not-found');
      })
      .catch(() => {
        // A failed refresh keeps what is already on screen.
        setState((prev) => (prev === 'ready' ? prev : 'error'));
        setRefreshFailed(true);
      });
  }, [id]);

  // The route gives each transaction its own instance of this page, so this runs once per id.
  useEffect(() => {
    if (id) load();
  }, [id, load]);

  useEffect(() => {
    const now = new Date();
    fetchBudgetSummary(now.getMonth() + 1, now.getFullYear())
      .then((data: any) => {
        setBudgets(Array.isArray(data?.budgets) ? data.budgets : []);
        setSpentByCategory(data?.spent_by_category || null);
      })
      .catch(() => {});
  }, [tx?.category_id]);

  const toList = useCallback(() => router.replace(LIST), [router]);
  const closeChooser = useCallback(() => setChoosing(false), []);
  const closeDelete = useCallback(() => setConfirmDelete(false), []);

  const frame = (body: React.ReactNode, title = 'Transaction') => (
    <Page maxWidth={720}>
      <PageHeader title={title} breadcrumb={[{ label: 'Transactions', onPress: toList }, { label: title }]} />
      {body}
    </Page>
  );

  if (!id) {
    return frame(
      <Card>
        <EmptyState icon="receipt-outline" title="Transaction not found" body="Your transactions are in the list." action="Back to Transactions" onAction={toList} />
      </Card>,
    );
  }
  if (state === 'loading') {
    return frame(
      <>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </>,
    );
  }
  if (state === 'error') return frame(<InlineError message="This transaction did not load. Check your connection and try again." onRetry={load} />);
  if (state === 'not-found' || !tx) {
    return frame(
      <Card>
        <EmptyState icon="receipt-outline" title="Transaction not found" body="It may have been deleted. Your other transactions are in the list." action="Back to Transactions" onAction={toList} />
      </Card>,
    );
  }

  // ── Derived ──
  const title = txTitle(tx);
  const income = tx.type === 'income';
  const transfer = tx.type === 'transfer';
  const imported = isImported(tx.source);
  const category = categoryOf(tx);
  const noCategory = lacksCategory(tx);
  const toConfirm = needsReview(tx) && !noCategory;
  const who = isCouple ? memberFirstName(household, tx.user_id) : null;
  const amountText = transfer ? formatMoney(Math.abs(tx.amount || 0)) : formatMoney(signedAmount(tx), { sign: true });
  const frequency = (tx.frequency || '').toLowerCase();
  const recurring = !!frequency && frequency !== 'one-time';
  const budget = !income && !transfer ? budgetForCategory(budgets, tx.category_id, category, spentByCategory) : null;
  const d = localDate(tx.date);
  const now = new Date();
  const inThisMonth = !!d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  const budgetLeft = budget ? budget.budgeted - budget.spent : 0;
  const budgetText = budget
    ? `${formatRound(budget.spent)} of ${formatRound(budget.budgeted)}, ${budgetLeft < 0 ? `${formatRound(-budgetLeft)} over` : `${formatRound(budgetLeft)} left`}`
    : null;
  const budgetPct = budget && budget.budgeted > 0 ? (budget.spent / budget.budgeted) * 100 : budget && budget.spent > 0 ? 101 : 0;

  // ── Actions ──
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setActionError(null);
    try {
      setSavedText(await work());
      flashSaved();
      load();
    } catch {
      setActionError('That did not save. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirmCategory = () =>
    run(async () => {
      await api.patch(`/auth/transactions/${tx.id}/verify`, { user_id: userId });
      setTx({ ...tx, user_verified: true });
      return `Filed under ${category}`;
    });

  const chooseCategory = (next: CategoryOption) => {
    setChoosing(false);
    run(async () => {
      // The server also learns the choice for other unreviewed transactions from the same place.
      const res = await api.patch<{ retroactive_count?: number }>(`/auth/transactions/${tx.id}/category`, { user_id: userId, category_id: next.id });
      setTx({ ...tx, category_id: next.id, category_name: next.name, user_verified: true, match_confidence: 'exact' });
      const extra = res?.retroactive_count ?? 0;
      return extra > 0 ? `Filed under ${next.name}, with ${extra} more from the same place` : `Filed under ${next.name}`;
    });
  };

  const edit = () =>
    router.push({
      pathname: '/transaction/edit/[id]',
      params: { id: tx.id, amount: String(tx.amount ?? 0), type: tx.type || 'expense', category, note: tx.note || '', date: tx.date || '' },
    });

  const remove = async () => {
    setDeleting(true);
    setActionError(null);
    try {
      await api.delete(`/auth/transactions/${tx.id}`);
      router.replace(LIST);
    } catch {
      setConfirmDelete(false);
      setActionError('The transaction was not deleted. Check your connection and try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      {frame(
        <>
          {refreshFailed ? <InlineError message="This did not refresh. It shows what loaded last." onRetry={load} /> : null}

          <Card style={styles.hero}>
            {isCouple ? <Avatar name={who} size={44} /> : null}
            <H2 style={styles.heroName}>{title}</H2>
            <Text style={[t.hero, styles.heroAmount, narrow && styles.heroAmountNarrow, income && t.pos, transfer && { color: web.muted }]} numberOfLines={1} adjustsFontSizeToFit>
              {amountText}
            </Text>
            <Text style={[t.muted, { textAlign: 'center' }]}>{[formatRelativeDay(tx.date) || 'No date', income ? 'Money in' : transfer ? 'Transfer, not counted as spending' : 'Money out'].join(' · ')}</Text>
          </Card>

          {!transfer && (noCategory || toConfirm) ? (
            <View role="region" aria-label={noCategory ? 'Needs a category' : 'Category to confirm'} style={styles.decide}>
              <H2 style={[styles.decideTitle, t.warn]}>{noCategory ? 'Needs a category' : 'Category to confirm'}</H2>
              <Text style={t.body2}>
                {noCategory
                  ? 'Until it has one, this is not counted in any budget.'
                  : `Filed under ${category} by ${tx.match_confidence === 'ai' ? 'the Advisor' : 'a rule'}. Keep it or choose another.`}
              </Text>
              {toConfirm && budgetText && inThisMonth ? <Text style={t.body2}>{`${budget?.name} this month: ${budgetText}.`}</Text> : null}
              <View style={styles.decideActions}>
                {toConfirm ? <Button label={`Keep ${category}`} loading={busy} onPress={confirmCategory} /> : null}
                <Button label={noCategory ? 'Choose a category' : 'Choose another'} variant={noCategory ? 'primary' : 'secondary'} disabled={busy && toConfirm} loading={busy && noCategory} onPress={() => setChoosing(true)} />
              </View>
            </View>
          ) : null}

          {actionError ? <InlineError message={actionError} /> : null}

          <Card style={styles.list}>
            {!transfer ? (
              <DetailLine label="Category" first>
                <View style={styles.valueRow}>
                  <View style={styles.flexText}>{noCategory ? <StatusTag tone="warn" label="No category" /> : <CategoryPill label={category} income={income} />}</View>
                  {saved ? <SavedNote show text={savedText} /> : null}
                  <Button label="Change" variant="text" small disabled={busy} accessibilityLabel="Change the category" onPress={() => setChoosing(true)} />
                </View>
              </DetailLine>
            ) : null}
            {budget && budgetText && inThisMonth && !noCategory ? (
              <DetailLine label="Budget">
                <View style={{ gap: 6 }}>
                  <Text style={[t.body, t.strong]}>{`${budget.name} this month`}</Text>
                  <Text style={[t.meta, t.num]}>{budgetText}</Text>
                  <BudgetBar pct={budgetPct} tone={budgetTone(budgetPct)} label={`${budget.name} this month: ${budgetText}`} />
                </View>
              </DetailLine>
            ) : null}
            <DetailLine label="Date" first={transfer}>
              {fullDate(tx.date)}
            </DetailLine>
            <DetailLine label="Source">
              <View>
                <Text style={[t.body, t.strong]}>{sourceLabel(tx.source)}</Text>
                {imported ? <Text style={t.meta}>Imported from a linked account</Text> : null}
              </View>
            </DetailLine>
            {who ? <DetailLine label="Added by">{who}</DetailLine> : null}
            {recurring ? <DetailLine label="Repeats">{`${capitalize(frequency)}${tx.due_day ? `, due on day ${tx.due_day}` : ''}`}</DetailLine> : null}
            {tx.note && tx.note.trim() !== title ? <DetailLine label="Note">{tx.note}</DetailLine> : null}
          </Card>

          {!imported || (tx.type === 'expense' && userId) ? (
            <Card style={styles.actions}>
              {!imported ? <Button label="Edit" variant="secondary" icon="pencil" onPress={edit} /> : null}
              {tx.type === 'expense' && userId ? (
                <Button label={isCouple ? 'Split between categories or people' : 'Split between categories'} variant="secondary" icon="git-branch-outline" onPress={() => setSplitOpen(true)} />
              ) : null}
              {!imported ? <Button label="Delete" variant="destructive" onPress={() => setConfirmDelete(true)} style={styles.delete} /> : null}
            </Card>
          ) : null}

          {imported ? <Text style={t.meta}>Imported from your bank. It cannot be edited or deleted here, so balances stay right.</Text> : null}
        </>,
      )}

      {choosing ? <CategorySheet type={income ? 'income' : 'expense'} title={`Category for ${title}`} current={tx.category_id} onSelect={chooseCategory} onClose={closeChooser} /> : null}

      {confirmDelete ? (
        <Sheet title="Delete this transaction?" onClose={closeDelete} width={440}>
          <Text style={t.body2}>{`${title}, ${amountText}. This removes it from your budgets and cannot be undone.`}</Text>
          <View style={styles.sheetActions}>
            <Button label="Keep it" variant="secondary" disabled={deleting} onPress={closeDelete} />
            <Button label="Delete" variant="destructive" loading={deleting} onPress={remove} style={styles.deleteConfirm} />
          </View>
        </Sheet>
      ) : null}

      {userId ? (
        <SplitTransactionModal
          visible={splitOpen}
          onClose={() => setSplitOpen(false)}
          transaction={{ id: tx.id, amount: tx.amount ?? 0, note: tx.note, category_name: category || undefined }}
          userId={userId}
          onSplitSaved={() => {
            setSplitOpen(false);
            load();
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: 6 },
  heroName: { fontSize: 18, lineHeight: 24, textAlign: 'center' },
  heroAmount: { fontSize: 44, lineHeight: 52, textAlign: 'center', alignSelf: 'stretch' },
  heroAmountNarrow: { fontSize: 40, lineHeight: 46 },
  decide: { gap: 6, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: web.warnLine, backgroundColor: web.warnSoft },
  decideTitle: { fontSize: 15, lineHeight: 20 },
  decideActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  list: { paddingVertical: 4 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flexText: { flex: 1, minWidth: 0 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  delete: { marginLeft: 'auto' },
  sheetActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10 },
  deleteConfirm: { borderWidth: 1, borderColor: web.negLine },
});
