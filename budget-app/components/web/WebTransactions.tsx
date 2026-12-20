// components/web/WebTransactions.tsx
//
// The Transactions page of the web app: the count, export and add, the "to review" banner with
// one review card at a time, search and filters, then the transactions themselves: a table in a
// wide window, rows stacked by day in a narrow one. Rows load 50 at a time.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchUserTransactions } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { needsReview } from '@/utils/reviewQueue';
import { web } from '@/utils/webLayout';
import { inScope, useWebScope } from '@/utils/webScope';
import { formatDay, formatMoney, formatRelativeDay } from './format';
import { memberFirstName, useHousehold } from './household';
import { categoryOf, dayHeading, groupByDay, lacksCategory, listTotals, reviewQueue, signedAmount, sourceLabel, toCsv, txTitle, type Tx } from './transactionsModel';
import { CategoryPill, CategorySheet, todayValue, type CategoryOption } from './txControls';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Chip,
  EmptyState,
  H2,
  InlineError,
  ListRow,
  Page,
  PageHeader,
  SavedNote,
  SearchField,
  Skeleton,
  Table,
  Td,
  TextLink,
  Th,
  Tr,
  t,
  useNarrow,
  useSavedFlash,
} from './ui';

type Paged = {
  transactions?: Tx[];
  total?: number;
  has_more?: boolean;
  total_income?: number;
  total_expense?: number;
};

type TypeFilter = 'all' | 'income' | 'expense' | 'transfer';

const FILTERS: { key: TypeFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'income', label: 'Money in' },
  { key: 'expense', label: 'Money out' },
  { key: 'transfer', label: 'Transfers' },
];

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;

type PressEvent = { stopPropagation?: () => void };

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** `initialQuery` seeds the search box once: the route remounts the page when the link's ?q= changes. */
export default function WebTransactions({ categoryId, date, initialQuery }: { categoryId?: string; date?: string; initialQuery?: string }) {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const scope = useWebScope();
  const { userId, isCouple } = household;

  const [rows, setRows] = useState<Tx[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [totals, setTotals] = useState({ income: 0, expense: 0 });
  const [query, setQuery] = useState(initialQuery ?? '');
  const [search, setSearch] = useState((initialQuery ?? '').trim());
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [uncategorised, setUncategorised] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the answer to the latest request is shown, so a slow earlier search cannot overwrite it.
  const requestId = useRef(0);

  // Every transaction, for the review queue: the paged list above only holds what is on screen.
  const [everything, setEverything] = useState<Tx[]>([]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // The transaction whose category is being chosen, from a row or from the review card.
  const [choosing, setChoosing] = useState<Tx | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [exported, flashExported] = useSavedFlash(4000);
  const [exportedCount, setExportedCount] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      const more = offset > 0;
      if (more) setLoadingMore(true);
      try {
        const uid = await api.getUserId();
        if (!uid) return;
        const params: Record<string, string> = { user_id: uid, limit: String(PAGE_SIZE), offset: String(offset) };
        if (search) params.q = search;
        if (filter !== 'all') params.type = filter;
        if (uncategorised) params.uncategorized = '1';
        if (categoryId) params.category_id = categoryId;
        if (date) params.date = date;
        const data = await api.get<Paged>('/auth/transactions', params);
        if (id !== requestId.current) return;
        const page = data.transactions || [];
        setRows((prev) => (more ? [...prev, ...page] : page));
        setTotal(data.total ?? page.length);
        setHasMore(!!data.has_more);
        setTotals({ income: data.total_income ?? 0, expense: data.total_expense ?? 0 });
        setFailed(false);
      } catch {
        if (id === requestId.current) setFailed(true);
      } finally {
        if (id === requestId.current) {
          setLoadingMore(false);
          setLoadedOnce(true);
        }
      }
    },
    [search, filter, uncategorised, categoryId, date],
  );

  const loadQueue = useCallback(async () => {
    try {
      setEverything((await fetchUserTransactions()) as Tx[]);
    } catch {
      // The banner is extra: without it the list below still works.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(0);
    }, [load]),
  );
  useFocusEffect(
    useCallback(() => {
      loadQueue();
    }, [loadQueue]),
  );

  // N opens Add transaction, unless the person is typing or a dialog is open.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'n' && e.key !== 'N') return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      router.push('/add-transaction');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [router]);

  const mine = scope === 'me' && isCouple;
  const visible = useMemo(() => (isCouple ? inScope(rows, scope, userId) : rows), [rows, scope, userId, isCouple]);
  const fullQueue = useMemo(() => reviewQueue(isCouple ? inScope(everything, scope, userId) : everything), [everything, scope, userId, isCouple]);
  const queue = useMemo(() => fullQueue.filter((tx) => !skipped.has(tx.id)), [fullQueue, skipped]);
  const current = queue[0] ?? null;

  const who = useCallback((tx: Tx) => (isCouple ? memberFirstName(household, tx.user_id) : null), [household, isCouple]);

  const filtered = !!search || filter !== 'all' || uncategorised || !!categoryId || !!date;
  // The server's sums cover the whole household list; "Just me" can only add up the rows it holds.
  const shownTotals = mine ? listTotals(visible) : totals;
  const net = shownTotals.income - shownTotals.expense;

  const sub = !loadedOnce
    ? 'Loading'
    : mine
      ? `${visible.length.toLocaleString('en-US')} of yours in the ${count(rows.length, 'row', 'rows')} loaded`
      : `${count(total, 'transaction', 'transactions')}${filtered ? ' in this list' : ''}`;

  // ── Actions ──

  const refresh = useCallback(() => {
    load(0);
    loadQueue();
  }, [load, loadQueue]);

  const confirmGuess = async (tx: Tx) => {
    setReviewBusy(true);
    setReviewError(null);
    try {
      const uid = await api.getUserId();
      await api.patch(`/auth/transactions/${tx.id}/verify`, { user_id: uid });
      setNote(`${txTitle(tx)} is filed under ${categoryOf(tx)}.`);
      const verified = (row: Tx) => (row.id === tx.id ? { ...row, user_verified: true } : row);
      setEverything((prev) => prev.map(verified));
      setRows((prev) => prev.map(verified));
    } catch {
      setReviewError('That did not save. Check your connection and try again.');
    } finally {
      setReviewBusy(false);
    }
  };

  const setCategory = async (tx: Tx, category: CategoryOption) => {
    setChoosing(null);
    setRowError(null);
    setReviewError(null);
    const fromReview = needsReview(tx);
    if (fromReview) setReviewBusy(true);
    try {
      const uid = await api.getUserId();
      // The server also learns the choice and files this person's other unreviewed
      // transactions from the same place the same way.
      const res = await api.patch<{ retroactive_count?: number }>(`/auth/transactions/${tx.id}/category`, { user_id: uid, category_id: category.id });
      const extra = res?.retroactive_count ?? 0;
      const also = extra > 0 ? ` ${count(extra, 'more transaction', 'more transactions')} from the same place ${extra === 1 ? 'was' : 'were'} filed the same way.` : '';
      setNote(`${txTitle(tx)} is filed under ${category.name}.${also}`);
      refresh();
    } catch {
      const message = 'The category did not save. Check your connection and try again.';
      if (fromReview) setReviewError(message);
      else setRowError(message);
    } finally {
      setReviewBusy(false);
    }
  };

  const exportCsv = () => {
    if (typeof document === 'undefined' || visible.length === 0) return;
    const csv = toCsv(visible, isCouple ? who : undefined);
    // The byte-order mark makes spreadsheet apps read the file as UTF-8.
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `coupleflow-transactions-${todayValue()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportedCount(visible.length);
    flashExported();
  };

  const open = (tx: Tx) => router.push(`/transaction/${tx.id}` as any);

  // ── Pieces ──

  const amountText = (tx: Tx) => (tx.type === 'transfer' ? formatMoney(Math.abs(tx.amount || 0)) : formatMoney(signedAmount(tx), { sign: true }));
  const amountStyle = (tx: Tx) => (tx.type === 'income' ? t.pos : tx.type === 'transfer' ? styles.transfer : null);
  const typeWord = (tx: Tx) => (tx.type === 'income' ? 'money in' : tx.type === 'transfer' ? 'transfer' : 'money out');
  const rowLabel = (tx: Tx) =>
    [txTitle(tx), `${typeWord(tx)} ${formatMoney(Math.abs(tx.amount || 0))}`, lacksCategory(tx) ? 'no category' : categoryOf(tx), formatRelativeDay(tx.date), who(tx)]
      .filter(Boolean)
      .join(', ');

  const categoryCell = (tx: Tx) => {
    if (tx.type === 'transfer') return <CategoryPill label="Transfer" />;
    if (lacksCategory(tx)) {
      return (
        <Chip
          dashed
          label="No category"
          onPress={(e?: PressEvent) => {
            // A press on the chip must not also open the row.
            e?.stopPropagation?.();
            setChoosing(tx);
          }}
        />
      );
    }
    return <CategoryPill label={categoryOf(tx)} income={tx.type === 'income'} />;
  };

  const subLine = (tx: Tx) => {
    const parts = [who(tx)];
    if (tx.type === 'transfer') parts.push('Not counted as spending');
    else if (needsReview(tx)) parts.push('Category to confirm');
    return parts.filter(Boolean).join(' · ');
  };

  const footer = (
    <View style={styles.footer}>
      <Text style={t.meta}>
        Showing {rows.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')}
      </Text>
      {hasMore ? <Button label={`Show ${Math.min(PAGE_SIZE, Math.max(1, total - rows.length))} more`} variant="secondary" small loading={loadingMore} onPress={() => load(rows.length)} /> : null}
    </View>
  );

  const empty = filtered ? (
    <EmptyState title="No transactions match" body="Try a different search or filter." />
  ) : mine && rows.length > 0 ? (
    <EmptyState title="None of these are yours" body="Switch to Household to see them, or show more rows." />
  ) : (
    <EmptyState
      icon="swap-horizontal-outline"
      title="Your transactions will list here"
      body="Add one by hand, or link a bank account to bring them in."
      action="Add transaction"
      onAction={() => router.push('/add-transaction')}
    />
  );

  const skeleton = (
    <View style={{ gap: 14, padding: narrow ? 0 : 20 }}>
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} height={18} width={`${92 - (i % 3) * 14}%` as `${number}%`} />
      ))}
    </View>
  );

  const firstLoad = !loadedOnce && !failed;

  return (
    <Page gap={narrow ? 16 : 18}>
      <PageHeader title="Transactions" sub={sub}>
        <SavedNote show={exported} text={`Exported ${count(exportedCount, 'row', 'rows')}`} />
        <Button label="Export CSV" variant="secondary" onPress={exportCsv} disabled={visible.length === 0} accessibilityLabel="Export the rows shown as a CSV file" />
        <Button label="Add transaction" icon="add" onPress={() => router.push('/add-transaction')} />
      </PageHeader>

      {categoryId || date ? (
        <View style={styles.filterNote}>
          <Text style={t.body2}>{date ? `Only ${formatDay(`${date}T12:00:00`) || date}` : `Only ${(visible[0] && categoryOf(visible[0])) || 'one category'}`}</Text>
          <TextLink label="Show all transactions" small onPress={() => router.replace('/transaction/list')} />
        </View>
      ) : null}

      {fullQueue.length > 0 ? (
        <Banner
          tone="warn"
          icon="alert-circle-outline"
          title={`${count(fullQueue.length, 'transaction needs', 'transactions need')} a quick look`}
          body="Their categories were guessed. Your budgets are only as accurate as this list."
          action={`Review all ${fullQueue.length.toLocaleString('en-US')}`}
          onAction={() => router.push('/transactions/review')}
        />
      ) : null}

      {note ? (
        <Text role="status" aria-live="polite" style={[t.meta, t.pos, t.strong]}>
          {note}
        </Text>
      ) : null}

      {current ? (
        <View role="region" aria-label="Transaction to review" style={styles.review}>
          <View style={styles.reviewTop}>
            <Text style={[t.meta, t.strong, t.warn]}>
              Category to confirm · {fullQueue.length - queue.length + 1} of {fullQueue.length}
            </Text>
            <Text style={[t.meta, t.strong, t.warn]}>{formatRelativeDay(current.date)}</Text>
          </View>
          <View style={styles.reviewTitle}>
            <H2 style={styles.reviewName}>{txTitle(current)}</H2>
            <Text style={[t.figure, styles.reviewAmount, amountStyle(current)]}>{amountText(current)}</Text>
          </View>
          <Text style={t.body2}>
            {[
              who(current),
              sourceLabel(current.source),
              categoryOf(current) ? `filed under ${categoryOf(current)} by ${current.match_confidence === 'ai' ? 'the Advisor' : 'a rule'}` : 'no category yet',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {reviewError ? <InlineError message={reviewError} /> : null}
          <View style={styles.reviewActions}>
            {categoryOf(current) ? (
              <Button
                label={categoryOf(current)}
                accessibilityLabel={`Keep ${categoryOf(current)} for ${txTitle(current)}`}
                loading={reviewBusy}
                onPress={() => confirmGuess(current)}
                style={styles.reviewPrimary}
              />
            ) : null}
            <Button
              label="Other"
              variant="secondary"
              disabled={reviewBusy}
              accessibilityLabel={`Choose another category for ${txTitle(current)}`}
              onPress={() => setChoosing(current)}
              style={styles.reviewOther}
            />
            <Button
              label="Skip"
              variant="secondary"
              disabled={reviewBusy}
              accessibilityLabel={`Skip ${txTitle(current)} for now`}
              onPress={() => {
                setReviewError(null);
                setSkipped((prev) => new Set(prev).add(current.id));
              }}
              style={styles.reviewOther}
            />
          </View>
          <Text style={t.meta}>Choosing Other also files your other unreviewed transactions from the same place that way.</Text>
        </View>
      ) : null}

      <View style={styles.toolbar}>
        <View role="group" aria-label="Filter by type" style={styles.chips}>
          {FILTERS.map((f) => (
            <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
          <Chip label="No category" active={uncategorised} onPress={() => setUncategorised((on) => !on)} />
        </View>
        <SearchField value={query} onChangeText={setQuery} placeholder="Search note, category or amount" label="Search transactions" style={styles.search} />
      </View>

      {failed ? (
        <InlineError message={rows.length > 0 ? 'The list did not refresh. These rows are from the last time it loaded.' : 'Transactions did not load.'} onRetry={() => load(0)} />
      ) : null}
      {rowError ? <InlineError message={rowError} /> : null}

      {narrow ? (
        firstLoad ? (
          <Card label="Loading">{skeleton}</Card>
        ) : visible.length === 0 ? (
          failed ? null : (
            <Card>{empty}</Card>
          )
        ) : (
          <>
            {groupByDay(visible).map((group) => (
              <View key={group.key} role="region" aria-label={dayHeading(group.date)}>
                <View style={styles.dayHead}>
                  <H2 style={styles.dayTitle}>{dayHeading(group.date)}</H2>
                  <Text style={[t.meta, t.num]}>{formatMoney(group.net, { sign: true })}</Text>
                </View>
                <Card style={styles.dayCard}>
                  {group.rows.map((tx, i) => (
                    <ListRow key={tx.id} first={i === 0} onPress={() => open(tx)} label={rowLabel(tx)} style={styles.stackRow}>
                      {isCouple ? <Avatar name={who(tx)} /> : null}
                      <View style={styles.flexText}>
                        <Text style={[t.body, t.strong, styles.stackName]} numberOfLines={1}>
                          {txTitle(tx)}
                        </Text>
                        <View style={styles.stackMeta}>
                          {categoryCell(tx)}
                          <Text style={[t.meta, { flexShrink: 1 }]} numberOfLines={1}>
                            {sourceLabel(tx.source)}
                          </Text>
                        </View>
                      </View>
                      <Text style={[t.body, t.strong, t.num, amountStyle(tx)]}>{amountText(tx)}</Text>
                    </ListRow>
                  ))}
                </Card>
              </View>
            ))}
            {footer}
          </>
        )
      ) : (
        <Card pad={0} style={{ overflow: 'hidden' }}>
          <View style={styles.totals}>
            <Total label="Money in" value={formatMoney(shownTotals.income, { sign: true })} tone={shownTotals.income > 0 ? 'pos' : undefined} />
            <Total label="Money out" value={formatMoney(-shownTotals.expense)} />
            <Total label={mine ? 'Net for your rows shown' : 'Net for this list'} value={formatMoney(net, { sign: true })} tone={net > 0 ? 'pos' : net < 0 ? 'neg' : undefined} />
          </View>
          {firstLoad ? (
            skeleton
          ) : visible.length === 0 ? (
            failed ? null : (
              empty
            )
          ) : (
            <Table label="Transactions" minWidth={680}>
              <Tr head>
                <Th width={96}>Date</Th>
                <Th flex={3}>Description</Th>
                <Th flex={2}>Category</Th>
                <Th flex={1.5}>Source</Th>
                <Th width={130} right>
                  Amount
                </Th>
              </Tr>
              {visible.map((tx) => (
                <Tr key={tx.id} onPress={() => open(tx)} label={rowLabel(tx)}>
                  <Td width={96}>
                    <Text style={t.body2} numberOfLines={1}>
                      {formatRelativeDay(tx.date)}
                    </Text>
                  </Td>
                  <Td flex={3}>
                    <View style={styles.describe}>
                      {isCouple ? <Avatar name={who(tx)} size={28} /> : null}
                      <View style={styles.flexText}>
                        <Text style={[t.body, t.medium]} numberOfLines={1}>
                          {txTitle(tx)}
                        </Text>
                        {subLine(tx) ? (
                          <Text style={t.meta} numberOfLines={1}>
                            {subLine(tx)}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  </Td>
                  <Td flex={2}>{categoryCell(tx)}</Td>
                  <Td flex={1.5}>
                    <Text style={t.body2} numberOfLines={1}>
                      {sourceLabel(tx.source)}
                    </Text>
                  </Td>
                  <Td width={130} right>
                    <Text style={[t.body, t.strong, t.num, t.right, amountStyle(tx)]}>{amountText(tx)}</Text>
                  </Td>
                </Tr>
              ))}
            </Table>
          )}
          {rows.length > 0 ? <View style={styles.footerWide}>{footer}</View> : null}
        </Card>
      )}

      {!narrow ? <Text style={t.meta}>Press N to add a transaction. Tab moves through the rows and Enter opens one.</Text> : null}

      {choosing ? (
        <CategorySheet
          type={choosing.type === 'income' ? 'income' : 'expense'}
          title={`Category for ${txTitle(choosing)}`}
          current={choosing.category_id}
          onSelect={(category) => setCategory(choosing, category)}
          onClose={() => setChoosing(null)}
        />
      ) : null}
    </Page>
  );
}

function Total({ label, value, tone }: { label: string; value: string; tone?: 'pos' | 'neg' }) {
  return (
    <View>
      <Text style={t.meta}>{label}</Text>
      <Text style={[styles.totalValue, tone === 'pos' && t.pos, tone === 'neg' && t.neg]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  filterNote: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  transfer: { color: web.muted },
  review: { gap: 8, padding: 16, borderRadius: 14, borderWidth: 1, borderColor: web.warnLine, backgroundColor: web.warnSoft },
  reviewTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  reviewTitle: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  reviewName: { fontSize: 18, lineHeight: 24, flex: 1 },
  reviewAmount: { fontSize: 20, lineHeight: 26 },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  reviewPrimary: { flexGrow: 2, flexShrink: 1, flexBasis: 150, alignSelf: 'auto', maxWidth: 320 },
  reviewOther: { flexGrow: 1, flexShrink: 1, flexBasis: 80, alignSelf: 'auto', maxWidth: 160 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  search: { flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  totals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 32, rowGap: 8, paddingVertical: 16, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: web.border },
  totalValue: { color: web.text, fontSize: 17, lineHeight: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  describe: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flexText: { flex: 1, minWidth: 0 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  footerWide: { paddingVertical: 10, paddingHorizontal: 20, borderTopWidth: 1, borderTopColor: web.line, backgroundColor: web.surface2 },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4, paddingBottom: 6 },
  dayTitle: { fontSize: 14, lineHeight: 20, color: web.text2 },
  dayCard: { paddingVertical: 0, paddingHorizontal: 16 },
  stackRow: { minHeight: 64, paddingVertical: 10 },
  stackName: { fontSize: 15 },
  stackMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
});
