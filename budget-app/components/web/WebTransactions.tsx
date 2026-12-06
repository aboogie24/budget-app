// components/web/WebTransactions.tsx
//
// The transactions page of the wide-screen web layout: search, a type filter, the totals for
// what is listed, and a table that loads more rows on request.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { api } from '@/utils/apiClient';
import { web } from '@/utils/webLayout';
import { formatDay, formatMoney } from './format';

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
          <Text style={styles.h1}>Transactions</Text>
          <Text style={styles.muted}>
            {loading ? 'Loading' : `${total.toLocaleString('en-US')} ${total === 1 ? 'transaction' : 'transactions'}`}
          </Text>
        </View>
        <Pressable onPress={() => router.push('/add-transaction')} accessibilityRole="button" style={({ hovered }: any) => [styles.primary, hovered && { opacity: 0.9 }]}>
          <Ionicons name="add" size={16} color="#fff" />
          <Text style={styles.primaryText}>Add transaction</Text>
        </Pressable>
      </View>

      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={15} color={web.textMuted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Grocery store"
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

      <View style={styles.tiles}>
        <Tile label="Money in" value={formatMoney(totals.income)} color={totals.income > 0 ? web.positive : undefined} />
        <Tile label="Money out" value={formatMoney(totals.expense)} />
        <Tile label="Net" value={formatMoney(net, { sign: true })} color={net < 0 ? web.negative : net > 0 ? web.positive : undefined} />
      </View>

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
          <View accessibilityRole={'table' as any}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colDate]}>Date</Text>
              <Text style={[styles.th, styles.colName]}>Description</Text>
              <Text style={[styles.th, styles.colCategory]}>Category</Text>
              <Text style={[styles.th, styles.colType]}>Type</Text>
              <Text style={[styles.th, styles.colAmount]}>Amount</Text>
            </View>
            {rows.map((t) => {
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
                  <Text style={[styles.td, styles.colDate, styles.dim]}>{formatDay(t.date)}</Text>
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
    </ScrollView>
  );
}

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.tile}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.tileValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  content: { padding: 28, gap: 16, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  h1: { color: web.text, fontSize: 24, fontWeight: '600' },
  muted: { color: web.textMuted, fontSize: 14 },
  label: { color: web.textMuted, fontSize: 13 },
  primary: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: web.accent, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '500' },
  secondary: { borderWidth: 1, borderColor: web.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: web.surfaceRaised },
  secondaryText: { color: web.text, fontSize: 14, fontWeight: '500' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: web.surface,
    borderWidth: 1,
    borderColor: web.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 38,
  },
  searchInput: { flex: 1, color: web.text, fontSize: 14, outlineStyle: 'none' as any },
  filters: { flexDirection: 'row', backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 8, padding: 3 },
  filter: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  filterActive: { backgroundColor: web.accentSoft },
  filterText: { color: web.textMuted, fontSize: 13 },
  filterTextActive: { color: web.text, fontWeight: '500' },
  tiles: { flexDirection: 'row', gap: 16 },
  tile: { flex: 1, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, padding: 16 },
  tileValue: { color: web.text, fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 4 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 8 },
  state: { alignItems: 'center', gap: 8, paddingVertical: 48 },
  stateTitle: { color: web.text, fontSize: 16, fontWeight: '600' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 11, paddingHorizontal: 4 },
  thead: { borderTopWidth: 0, paddingVertical: 10 },
  trHover: { backgroundColor: web.surfaceRaised },
  th: { color: web.textMuted, fontSize: 12 },
  td: { color: web.text, fontSize: 14 },
  dim: { color: web.textMuted },
  colDate: { width: 110 },
  colName: { flex: 2, paddingRight: 12 },
  colCategory: { flex: 1, paddingRight: 12 },
  colType: { width: 90 },
  colAmount: { width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 12, paddingHorizontal: 4 },
});
