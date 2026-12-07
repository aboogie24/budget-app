// components/web/WebOverview.tsx
//
// The overview page of the wide-screen web layout: net worth, this month's income and spending,
// cash flow over six months, where this month's money went, and the latest transactions.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchAccountBalances, fetchUserTransactions } from '@/utils/api';
import { assetsAndDebts, cashFlowByMonth, monthTotals, netWorth, spendingByCategory, type LedgerAccount } from '@/utils/ledger';
import { DISPLAY_FONT, web } from '@/utils/webLayout';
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

const RECENT_COUNT = 6;
const CHART_HEIGHT = 140;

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
  const { assets, debts } = assetsAndDebts(accounts);
  const categories = spendingByCategory(transactions, now);
  const topCategory = Math.max(1, ...categories.map((c) => c.spent));

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <Text style={styles.h1} accessibilityRole="header">
          Overview
        </Text>
        <Text style={styles.muted}>{monthName}</Text>
      </View>

      <View style={styles.row}>
        <View style={[styles.card, styles.wide]}>
          <Text style={styles.eyebrow}>Net worth</Text>
          {accounts.length > 0 ? (
            <>
              <Text style={styles.hero}>{formatMoney(netWorth(accounts))}</Text>
              <Text style={styles.muted}>
                Across {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
              </Text>
              {assets + debts > 0 ? (
                <>
                  <View style={styles.split} accessibilityLabel={`Assets ${formatMoney(assets)}, debts ${formatMoney(debts)}`}>
                    {assets > 0 ? <View style={[styles.splitPart, { flex: assets, backgroundColor: web.accent }]} /> : null}
                    {debts > 0 ? <View style={[styles.splitPart, { flex: debts, backgroundColor: web.neutralBar }]} /> : null}
                  </View>
                  <View style={styles.splitLabels}>
                    <Text style={styles.body}>
                      Assets <Text style={styles.strong}>{formatMoney(assets)}</Text>
                    </Text>
                    <Text style={styles.body}>
                      Debts <Text style={styles.strong}>{formatMoney(debts)}</Text>
                    </Text>
                  </View>
                </>
              ) : null}
            </>
          ) : (
            <View style={styles.emptyRow}>
              <Text style={[styles.muted, { flex: 1 }]}>Link a bank account to see your balances and net worth here.</Text>
              <Pressable onPress={() => router.push('/link-account')} accessibilityRole="button" style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Link an account</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={[styles.card, styles.narrow, styles.monthCard]}>
          <Text style={styles.eyebrow}>This month</Text>
          <MonthLine label="Income" value={formatMoney(month.income)} first />
          <MonthLine label="Spent" value={formatMoney(month.spent)} />
          <MonthLine
            label={month.saved < 0 ? 'Overspent' : 'Saved'}
            value={formatMoney(Math.abs(month.saved))}
            color={month.saved < 0 ? web.negative : month.saved > 0 ? web.positive : undefined}
          />
        </View>
      </View>

      <View style={styles.row}>
        <View style={[styles.card, styles.wide]}>
          <View style={styles.cardHeader}>
            <Text style={styles.h2}>Cash flow</Text>
            <View style={styles.legend}>
              <View style={[styles.dot, { backgroundColor: web.accent }]} />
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
                <View style={[styles.bar, { height: Math.max(2, (m.income / peak) * CHART_HEIGHT), backgroundColor: web.accent }]} />
                <View style={[styles.bar, { height: Math.max(2, (m.spent / peak) * CHART_HEIGHT), backgroundColor: web.neutralBar }]} />
              </View>
            ))}
          </View>
          <View style={styles.chartLabels}>
            {flow.map((m) => (
              <Text key={m.month.toISOString()} style={styles.chartLabel}>
                {m.label}
              </Text>
            ))}
          </View>
        </View>

        <View style={[styles.card, styles.narrow]}>
          <Text style={[styles.h2, { marginBottom: 14 }]}>Where it went</Text>
          {categories.length === 0 ? (
            <Text style={styles.muted}>Nothing spent yet this month.</Text>
          ) : (
            <View style={{ gap: 14 }}>
              {categories.map((c) => (
                <View key={c.name}>
                  <View style={styles.categoryLine}>
                    <Text style={[styles.body, { flexShrink: 1 }]} numberOfLines={1}>
                      {c.name}
                    </Text>
                    <Text style={[styles.body, styles.num]}>{formatMoney(c.spent, { cents: false })}</Text>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.trackFill, { width: `${Math.max(2, (c.spent / topCategory) * 100)}%` }]} />
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>

      <View style={[styles.card, { paddingBottom: 12 }]}>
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
                  <Text style={[styles.td, styles.colName, styles.medium]} numberOfLines={1}>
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

function MonthLine({ label, value, color, first }: { label: string; value: string; color?: string; first?: boolean }) {
  return (
    <View style={[styles.monthLine, first ? null : styles.monthLineRule]}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={[styles.monthValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  content: { paddingHorizontal: 40, paddingTop: 36, paddingBottom: 48, gap: 20, maxWidth: 1120, width: '100%', alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: web.bg },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  h1: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 34, lineHeight: 38, fontWeight: '500' },
  h2: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: '500' },
  muted: { color: web.textMuted, fontSize: 14 },
  body: { color: web.text, fontSize: 14 },
  strong: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  medium: { fontWeight: '500' },
  num: { fontVariant: ['tabular-nums'] },
  eyebrow: { color: web.textMuted, fontSize: 11, letterSpacing: 0.9, textTransform: 'uppercase' },
  hero: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 52, lineHeight: 60, fontWeight: '500', fontVariant: ['tabular-nums'], marginTop: 6 },
  row: { flexDirection: 'row', gap: 20, alignItems: 'stretch' },
  wide: { flex: 2, minWidth: 0 },
  narrow: { flex: 1, minWidth: 0 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, padding: 28 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  emptyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginTop: 10 },
  split: { flexDirection: 'row', gap: 3, height: 8, marginTop: 24, marginBottom: 10 },
  splitPart: { borderRadius: 999 },
  splitLabels: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  monthCard: { justifyContent: 'space-between' },
  monthLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 14 },
  monthLineRule: { borderTopWidth: 1, borderTopColor: web.border, marginTop: 14 },
  monthValue: { color: web.text, fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', alignItems: 'center' },
  legendText: { color: web.textMuted, fontSize: 12, marginLeft: 6 },
  dot: { width: 10, height: 10, borderRadius: 3 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 20, height: CHART_HEIGHT + 10, borderBottomWidth: 1, borderBottomColor: web.border, marginTop: 10 },
  chartMonth: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 5 },
  bar: { width: 22, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  chartLabels: { flexDirection: 'row', gap: 20, marginTop: 8 },
  chartLabel: { flex: 1, textAlign: 'center', color: web.textMuted, fontSize: 12 },
  categoryLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  track: { height: 6, borderRadius: 999, backgroundColor: web.bg, marginTop: 6, overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 999, backgroundColor: web.accent },
  link: { color: web.accent, fontSize: 14, fontWeight: '500' },
  secondaryButton: { borderWidth: 1, borderColor: web.border, borderRadius: 999, paddingHorizontal: 18, minHeight: 40, justifyContent: 'center', backgroundColor: web.surface },
  secondaryButtonText: { color: web.text, fontSize: 14, fontWeight: '500' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, minHeight: 52 },
  trHover: { backgroundColor: web.surfaceRaised },
  td: { color: web.text, fontSize: 14 },
  colDate: { width: 80 },
  colName: { flex: 2, paddingRight: 12 },
  colCategory: { flex: 1, paddingRight: 12 },
  colAmount: { width: 120, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
