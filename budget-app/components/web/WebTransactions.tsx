// components/web/WebTransactions.tsx
//
// The transactions page of the wide-screen web layout: search, a type filter, the list grouped
// by day with more rows on request, and a summary of what is listed.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '@/utils/apiClient';
import { DISPLAY_FONT, web } from '@/utils/webLayout';
import { formatMoney } from './format';

type Row = {
  id: string;
  type?: string;
  amount?: number;
  date?: string;
  note?: string;
  name?: string;
  merchant_name?: string;
  category_name?: string;
  category?: string;
  source?: string;
};

type Paged = {
  transactions?: Row[];
  total?: number;
  has_more?: boolean;
  total_income?: number;
  total_expense?: number;
};

type TypeFilter = 'all' | 'income' | 'expense' | 'transfer';

const FILTERS: { key: TypeFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'income', label: 'Income' },
  { key: 'expense', label: 'Expenses' },
  { key: 'transfer', label: 'Transfers' },
];

type DayGroup = { key: string; label: string; net: number; rows: Row[] };

/** Rows in the order given, split where the day changes. A day's total leaves transfers out. */
function groupByDay(rows: Row[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const t of rows) {
    const d = t.date ? new Date(t.date) : null;
    const valid = !!d && !isNaN(d.getTime());
    const key = valid ? `${d!.getFullYear()}-${d!.getMonth()}-${d!.getDate()}` : 'undated';
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      const label = valid
        ? d!.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            ...(d!.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
          })
        : 'No date';
      group = { key, label, net: 0, rows: [] };
      groups.push(group);
    }
    const amount = Math.abs(t.amount || 0);
    if (t.type === 'income') group.net += amount;
    else if (t.type !== 'transfer') group.net -= amount;
    group.rows.push(t);
  }
  return groups;
}

const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;

export default function WebTransactions({ categoryId, date }: { categoryId?: string; date?: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [totals, setTotals] = useState({ income: 0, expense: 0 });
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TypeFilter>('all');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the answer to the latest request is shown, so a slow earlier search cannot overwrite it.
  const requestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (offset: number) => {
      const id = ++requestId.current;
      const more = offset > 0;
      if (more) setLoadingMore(true);
      else setLoading(true);
      try {
        const userId = await api.getUserId();
        if (!userId) return;
        const params: Record<string, string> = { user_id: userId, limit: String(PAGE_SIZE), offset: String(offset) };
        if (search) params.q = search;
        if (filter !== 'all') params.type = filter;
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
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [search, filter, categoryId, date],
  );

  useFocusEffect(
    useCallback(() => {
      load(0);
    }, [load]),
  );

  const net = totals.income - totals.expense;
  const filtered = !!search || filter !== 'all' || !!categoryId || !!date;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.h1} accessibilityRole="header">
            Transactions
          </Text>
          <Text style={styles.muted}>
            {loading ? 'Loading' : `${total.toLocaleString('en-US')} ${total === 1 ? 'transaction' : 'transactions'}`}
          </Text>
        </View>
        <Pressable onPress={() => router.push('/add-transaction')} accessibilityRole="button" style={({ hovered }: any) => [styles.primary, hovered && { opacity: 0.9 }]}>
          <Ionicons name="add" size={16} color={web.onAccent} />
          <Text style={styles.primaryText}>Add transaction</Text>
        </Pressable>
      </View>

      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={web.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search transactions"
            placeholderTextColor={web.textMuted}
            accessibilityLabel="Search transactions"
            style={styles.searchInput}
          />
        </View>
        <View style={styles.filters} accessibilityRole={'tablist' as any}>
          {FILTERS.map((f) => (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              accessibilityRole={'tab' as any}
              accessibilityState={{ selected: filter === f.key }}
              style={[styles.filter, filter === f.key && styles.filterActive]}
            >
              <Text style={[styles.filterText, filter === f.key && styles.filterTextActive]}>{f.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.columns}>
        <View style={styles.card}>
          {failed ? (
            <View style={styles.state}>
              <Text style={styles.stateTitle}>Couldn't load transactions</Text>
              <Text style={styles.muted}>Check your connection and try again.</Text>
              <Pressable onPress={() => load(0)} accessibilityRole="button" style={styles.secondary}>
                <Text style={styles.secondaryText}>Try again</Text>
              </Pressable>
            </View>
          ) : loading ? (
            <View style={styles.state}>
              <ActivityIndicator color={web.accent} />
            </View>
          ) : rows.length === 0 ? (
            <View style={styles.state}>
              <Text style={styles.stateTitle}>{filtered ? 'No transactions match' : 'Start your ledger'}</Text>
              <Text style={styles.muted}>
                {filtered ? 'Try a different search or filter.' : 'Add a transaction, or link a bank account to bring them in.'}
              </Text>
            </View>
          ) : (
            <View>
              {groupByDay(rows).map((group) => (
                <View key={group.key}>
                  <View style={styles.day}>
                    <Text style={styles.dayText}>{group.label}</Text>
                    <Text style={[styles.dayText, styles.num]}>{formatMoney(group.net, { sign: true })}</Text>
                  </View>
                  {group.rows.map((t) => {
                    const income = t.type === 'income';
                    const transfer = t.type === 'transfer';
                    const amount = Math.abs(t.amount || 0);
                    return (
                      <Pressable
                        key={t.id}
                        onPress={() => router.push(`/transaction/${t.id}` as any)}
                        accessibilityRole="link"
                        style={({ hovered }: any) => [styles.tr, hovered && styles.trHover]}
                      >
                        <Text style={[styles.td, styles.colName]} numberOfLines={1}>
                          {t.merchant_name || t.name || t.note || 'Transaction'}
                        </Text>
                        <Text style={[styles.td, styles.colCategory, styles.dim]} numberOfLines={1}>
                          {t.category_name || t.category || 'Uncategorized'}
                        </Text>
                        <Text style={[styles.td, styles.colType, styles.dim]}>
                          {income ? 'Income' : transfer ? 'Transfer' : 'Expense'}
                        </Text>
                        <Text style={[styles.td, styles.colAmount, income && { color: web.positive }]}>
                          {transfer ? formatMoney(amount) : formatMoney(income ? amount : -amount, { sign: true })}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
              <View style={styles.footer}>
                <Text style={styles.muted}>
                  Showing {rows.length.toLocaleString('en-US')} of {total.toLocaleString('en-US')}
                </Text>
                {hasMore ? (
                  <Pressable onPress={() => load(rows.length)} disabled={loadingMore} accessibilityRole="button" style={styles.secondary}>
                    <Text style={styles.secondaryText}>{loadingMore ? 'Loading…' : 'Load more'}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          )}
        </View>

        <View style={styles.summary}>
          <Text style={styles.h2}>Summary</Text>
          <SummaryLine label="Transactions" value={loading ? '' : total.toLocaleString('en-US')} first />
          <SummaryLine label="Money in" value={formatMoney(totals.income)} color={totals.income > 0 ? web.positive : undefined} />
          <SummaryLine label="Money out" value={formatMoney(totals.expense)} />
          <View style={[styles.summaryLine, styles.summaryRule]}>
            <Text style={styles.muted}>Net</Text>
            <Text style={[styles.net, net < 0 ? { color: web.negative } : net > 0 ? { color: web.positive } : null]}>
              {formatMoney(net, { sign: true })}
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

function SummaryLine({ label, value, color, first }: { label: string; value: string; color?: string; first?: boolean }) {
  return (
    <View style={[styles.summaryLine, first ? null : styles.summaryRule]}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={[styles.summaryValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  content: { paddingHorizontal: 40, paddingTop: 36, paddingBottom: 48, gap: 20, maxWidth: 1120, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  h1: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 34, lineHeight: 38, fontWeight: '500' },
  h2: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: '500' },
  muted: { color: web.textMuted, fontSize: 14 },
  num: { fontVariant: ['tabular-nums'] },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: web.accent, borderRadius: 999, paddingHorizontal: 18, minHeight: 44 },
  primaryText: { color: web.onAccent, fontSize: 14, fontWeight: '600' },
  secondary: { borderWidth: 1, borderColor: web.border, borderRadius: 999, paddingHorizontal: 18, minHeight: 40, justifyContent: 'center', backgroundColor: web.surface },
  secondaryText: { color: web.text, fontSize: 14, fontWeight: '500' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  searchBox: {
    flex: 1,
    minWidth: 240,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: web.surface,
    borderWidth: 1,
    borderColor: web.border,
    borderRadius: 999,
    paddingHorizontal: 16,
    height: 44,
  },
  searchInput: { flex: 1, color: web.text, fontSize: 14, outlineStyle: 'none' as any },
  filters: { flexDirection: 'row', gap: 10 },
  filter: { paddingHorizontal: 18, minHeight: 44, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface },
  filterActive: { backgroundColor: web.text, borderColor: web.text },
  filterText: { color: web.text, fontSize: 14, fontWeight: '500' },
  filterTextActive: { color: web.surface },
  columns: { flexDirection: 'row', gap: 20, alignItems: 'flex-start' },
  card: { flex: 3, minWidth: 0, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, overflow: 'hidden' },
  summary: { flex: 1, minWidth: 220, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, padding: 28 },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 14 },
  summaryRule: { borderTopWidth: 1, borderTopColor: web.border, marginTop: 14 },
  summaryValue: { color: web.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  net: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 28, fontWeight: '500', fontVariant: ['tabular-nums'] },
  state: { alignItems: 'center', gap: 8, paddingVertical: 56, paddingHorizontal: 28 },
  stateTitle: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: '500' },
  day: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 28, paddingVertical: 10, backgroundColor: web.bg, borderBottomWidth: 1, borderBottomColor: web.border },
  dayText: { color: web.textMuted, fontSize: 12, letterSpacing: 0.5, textTransform: 'uppercase' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 16, borderBottomWidth: 1, borderBottomColor: web.border, minHeight: 54, paddingHorizontal: 28 },
  trHover: { backgroundColor: web.surfaceRaised },
  td: { color: web.text, fontSize: 14 },
  dim: { color: web.textMuted },
  colName: { flex: 2, fontWeight: '500' },
  colCategory: { flex: 1 },
  colType: { width: 80 },
  colAmount: { width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 28 },
});
