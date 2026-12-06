// components/web/WebOverview.tsx
//
// The overview page of the wide-screen web layout: net worth, this month's income and spending,
// cash flow over six months and the latest transactions.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchAccountBalances, fetchUserTransactions } from '@/utils/api';
import { cashFlowByMonth, monthTotals, netWorth, type LedgerAccount } from '@/utils/ledger';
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
};

const RECENT_COUNT = 8;
const CHART_HEIGHT = 120;

export default function WebOverview() {
  const router = useRouter();
  const [transactions, setTransactions] = useState<Row[] | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const [tx, acc] = await Promise.all([
        fetchUserTransactions(),
        // Balances come from the bank link; without one the page still shows the rest.
        fetchAccountBalances().catch(() => []),
      ]);
      setTransactions(tx as Row[]);
      setAccounts(acc as LedgerAccount[]);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (failed && !transactions) {
    return (
      <View style={styles.center}>
        <Text style={styles.h2}>Couldn't load your overview</Text>
        <Text style={styles.muted}>Check your connection and try again.</Text>
        <Pressable onPress={load} accessibilityRole="button" style={styles.secondaryButton}>
          <Text style={styles.secondaryButtonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!transactions) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={web.accent} />
      </View>
    );
  }

  const now = new Date();
  const month = monthTotals(transactions, now);
  const flow = cashFlowByMonth(transactions, 6, now);
  const peak = Math.max(1, ...flow.map((m) => Math.max(m.income, m.spent)));
  const recent = [...transactions]
    .sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime())
    .slice(0, RECENT_COUNT);
  const monthName = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.h1}>Overview</Text>
          <Text style={styles.muted}>{monthName}</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Net worth</Text>
        {accounts.length > 0 ? (
          <>
            <Text style={styles.hero}>{formatMoney(netWorth(accounts))}</Text>
            <Text style={styles.muted}>
              Across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
            </Text>
          </>
        ) : (
          <View style={styles.emptyRow}>
            <Text style={styles.muted}>Link a bank account to see your balances and net worth here.</Text>
            <Pressable onPress={() => router.push('/link-account')} accessibilityRole="button" style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Link an account</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.tiles}>
        <Tile label="Income this month" value={formatMoney(month.income)} />
        <Tile label="Spent this month" value={formatMoney(month.spent)} />
        <Tile
          label={month.saved < 0 ? 'Overspent this month' : 'Saved this month'}
          value={formatMoney(Math.abs(month.saved))}
          color={month.saved < 0 ? web.negative : month.saved > 0 ? web.positive : undefined}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.h2}>Cash flow</Text>
          <View style={styles.legend}>
            <View style={[styles.dot, { backgroundColor: web.positive }]} />
            <Text style={styles.legendText}>Income</Text>
            <View style={[styles.dot, { backgroundColor: web.neutralBar, marginLeft: 12 }]} />
            <Text style={styles.legendText}>Spent</Text>
          </View>
        </View>
        <View style={styles.chart}>
          {flow.map((m) => (
            <View
              key={m.month.toISOString()}
              style={styles.chartMonth}
              accessibilityLabel={`${m.label}: income ${formatMoney(m.income)}, spent ${formatMoney(m.spent)}`}
            >
              <View style={styles.bars}>
                <View style={[styles.bar, { height: Math.max(2, (m.income / peak) * CHART_HEIGHT), backgroundColor: web.positive }]} />
                <View style={[styles.bar, { height: Math.max(2, (m.spent / peak) * CHART_HEIGHT), backgroundColor: web.neutralBar }]} />
              </View>
              <Text style={styles.chartLabel}>{m.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.h2}>Recent transactions</Text>
          <Pressable onPress={() => router.push('/transaction/list')} accessibilityRole="link">
            <Text style={styles.link}>View all</Text>
          </Pressable>
        </View>
        {recent.length === 0 ? (
          <View style={styles.emptyRow}>
            <Text style={styles.muted}>Add your first transaction to start your ledger.</Text>
            <Pressable onPress={() => router.push('/add-transaction')} accessibilityRole="button" style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Add transaction</Text>
            </Pressable>
          </View>
        ) : (
          <View accessibilityRole={'table' as any}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colDate]}>Date</Text>
              <Text style={[styles.th, styles.colName]}>Description</Text>
              <Text style={[styles.th, styles.colCategory]}>Category</Text>
              <Text style={[styles.th, styles.colAmount]}>Amount</Text>
            </View>
            {recent.map((t) => {
              const income = t.type === 'income';
              const amount = Math.abs(t.amount || 0);
              return (
                <Pressable
                  key={t.id}
                  onPress={() => router.push(`/transaction/${t.id}` as any)}
                  accessibilityRole="link"
                  style={({ hovered }: any) => [styles.tr, hovered && styles.trHover]}
                >
                  <Text style={[styles.td, styles.colDate, { color: web.textMuted }]}>{formatDay(t.date, now)}</Text>
                  <Text style={[styles.td, styles.colName]} numberOfLines={1}>
                    {t.merchant_name || t.name || t.note || 'Transaction'}
                  </Text>
                  <Text style={[styles.td, styles.colCategory, { color: web.textMuted }]} numberOfLines={1}>
                    {t.category_name || 'Uncategorized'}
                  </Text>
                  <Text style={[styles.td, styles.colAmount, income && { color: web.positive }]}>
                    {formatMoney(income ? amount : -amount, { sign: true })}
                  </Text>
                </Pressable>
              );
            })}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: web.bg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 },
  h1: { color: web.text, fontSize: 24, fontWeight: '600' },
  h2: { color: web.text, fontSize: 16, fontWeight: '600' },
  muted: { color: web.textMuted, fontSize: 14 },
  label: { color: web.textMuted, fontSize: 13 },
  hero: { color: web.text, fontSize: 36, fontWeight: '600', fontVariant: ['tabular-nums'], marginVertical: 4 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, padding: 20 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  emptyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginTop: 8 },
  tiles: { flexDirection: 'row', gap: 16 },
  tile: { flex: 1, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, padding: 18 },
  tileValue: { color: web.text, fontSize: 22, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 4 },
  legend: { flexDirection: 'row', alignItems: 'center' },
  legendText: { color: web.textMuted, fontSize: 12, marginLeft: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 20, height: CHART_HEIGHT + 24 },
  chartMonth: { flex: 1, alignItems: 'center' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: CHART_HEIGHT },
  bar: { width: 18, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  chartLabel: { color: web.textMuted, fontSize: 12, marginTop: 6 },
  link: { color: web.accent, fontSize: 14 },
  secondaryButton: { borderWidth: 1, borderColor: web.border, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: web.surfaceRaised },
  secondaryButtonText: { color: web.text, fontSize: 14, fontWeight: '500' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 11, paddingHorizontal: 4 },
  thead: { borderTopWidth: 0, paddingVertical: 6 },
  trHover: { backgroundColor: web.surfaceRaised },
  th: { color: web.textMuted, fontSize: 12 },
  td: { color: web.text, fontSize: 14 },
  colDate: { width: 110 },
  colName: { flex: 2, paddingRight: 12 },
  colCategory: { flex: 1, paddingRight: 12 },
  colAmount: { width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
