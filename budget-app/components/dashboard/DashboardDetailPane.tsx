// components/dashboard/DashboardDetailPane.tsx
//
// The right-hand pane of the dashboard on a wide screen (an unfolded iPhone Duo, an iPad) once a
// budget or a transaction has been tapped on the left: its detail, without leaving home.
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, getValueColor, glassEffects, onPrimary, radius, spacing, themed, typography } from '@/utils/design-system';
import type { RecentTx } from '@/components/dashboard/RecentActivity';
import { spentOnBudget } from '@/utils/homeGlance';

export type DashboardSelection =
  | { kind: 'budget'; id: string }
  | { kind: 'tx'; id: string }
  | null;

const money0 = (v: number) =>
  '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const money2 = (v: number) =>
  '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** What a transaction is called: its note if it has one, else its category. */
export const txTitle = (tx: RecentTx) => tx.note || tx.category_name || tx.category || 'Transaction';

function PaneHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
      <TouchableOpacity
        onPress={onClose}
        style={styles.close}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button"
        accessibilityLabel="Close detail"
      >
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </View>
  );
}

function TxRow({ tx, onPress }: { tx: RecentTx; onPress: () => void }) {
  const income = tx.type === 'income';
  return (
    <TouchableOpacity style={styles.txRow} onPress={onPress} accessibilityRole="button">
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.txName} numberOfLines={1}>{txTitle(tx)}</Text>
        <Text style={styles.txMeta} numberOfLines={1}>{dayLabel(tx.date)}</Text>
      </View>
      <Text style={[styles.txAmount, { color: getValueColor(income ? tx.amount : -tx.amount) }]}>
        {income ? '+' : '-'}{money2(tx.amount)}
      </Text>
    </TouchableOpacity>
  );
}

type BudgetProps = {
  budget: any;
  /** This month's expenses counted against the budget, newest first. */
  transactions: RecentTx[];
  onClose: () => void;
  onSelectTx: (tx: RecentTx) => void;
  onAddExpense: () => void;
  onOpenBudgets: () => void;
};

export function BudgetDetailPane({ budget, transactions, onClose, onSelectTx, onAddExpense, onOpenBudgets }: BudgetProps) {
  const amount = Number(budget.amount || 0);
  const spent = spentOnBudget(budget, transactions);
  const left = amount - spent;
  const over = left < 0;
  const usedPct = amount > 0 ? Math.min(100, Math.round((spent / amount) * 100)) : 0;

  return (
    <View testID="dashboard-detail-budget">
      <PaneHeader title={budget.name || 'Budget'} onClose={onClose} />

      <View style={styles.card}>
        <Text style={[styles.hero, over && { color: colors.error }]}>
          {over ? `${money0(left)} over` : `${money0(left)} left`}
        </Text>
        <Text style={styles.caption}>of {money0(amount)} this month · {money0(spent)} spent</Text>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${usedPct}%`, backgroundColor: over ? colors.error : themed('#a855f7') }]} />
        </View>
      </View>

      <TouchableOpacity style={styles.primaryBtn} onPress={onAddExpense} accessibilityRole="button">
        <Ionicons name="add" size={18} color={onPrimary} />
        <Text style={styles.primaryBtnText}>Add expense</Text>
      </TouchableOpacity>

      <Text style={styles.groupLabel}>THIS MONTH</Text>
      {transactions.length === 0 ? (
        <Text style={styles.empty}>Nothing spent from this budget yet this month.</Text>
      ) : (
        transactions.map((tx) => <TxRow key={tx.id} tx={tx} onPress={() => onSelectTx(tx)} />)
      )}

      <TouchableOpacity onPress={onOpenBudgets} style={styles.link} accessibilityRole="button">
        <Text style={styles.linkText}>Open budgets ›</Text>
      </TouchableOpacity>
    </View>
  );
}

type TxProps = {
  tx: RecentTx;
  onClose: () => void;
  onOpen: () => void;
};

export function TxDetailPane({ tx, onClose, onOpen }: TxProps) {
  const income = tx.type === 'income';
  const rows: [string, string][] = [
    ['Category', tx.category_name || tx.category || 'Uncategorized'],
    ['Date', dayLabel(tx.date)],
    ['Type', income ? 'Income' : 'Expense'],
  ];
  if (tx.source) rows.push(['Source', tx.source === 'bank' ? 'Bank' : 'Entered by hand']);

  return (
    <View testID="dashboard-detail-tx">
      <PaneHeader title={txTitle(tx)} onClose={onClose} />

      <View style={styles.card}>
        <Text style={[styles.hero, { color: getValueColor(income ? tx.amount : -tx.amount) }]}>
          {income ? '+' : '-'}{money2(tx.amount)}
        </Text>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.factRow}>
            <Text style={styles.factLabel}>{label}</Text>
            <Text style={styles.factValue} numberOfLines={1}>{value}</Text>
          </View>
        ))}
      </View>

      <TouchableOpacity style={styles.primaryBtn} onPress={onOpen} accessibilityRole="button">
        <Ionicons name="create-outline" size={18} color={onPrimary} />
        <Text style={styles.primaryBtnText}>Open transaction</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  title: {
    ...typography.h3,
    color: colors.text,
    flex: 1,
  },
  close: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: themed('rgba(255,255,255,0.06)'),
  },
  card: {
    ...glassEffects.glass,
    borderRadius: radius.xl,
    padding: spacing.xl,
  },
  hero: {
    ...typography.h2,
    color: colors.text,
  },
  caption: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  track: {
    height: 6,
    borderRadius: radius.full,
    backgroundColor: colors.borderGlass,
    marginTop: spacing.md,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.full,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    marginTop: spacing.lg,
  },
  primaryBtnText: {
    ...typography.button,
    color: onPrimary,
  },
  groupLabel: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  empty: {
    ...typography.small,
    color: colors.textMuted,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderGlass,
  },
  txName: {
    ...typography.bodyBold,
    color: colors.text,
  },
  txMeta: {
    ...typography.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  txAmount: {
    ...typography.bodyBold,
  },
  factRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  factLabel: {
    ...typography.small,
    color: colors.textMuted,
  },
  factValue: {
    ...typography.small,
    color: colors.text,
    flexShrink: 1,
  },
  link: {
    marginTop: spacing.lg,
    alignSelf: 'flex-start',
  },
  linkText: {
    ...typography.smallBold,
    color: colors.primary2,
  },
});
