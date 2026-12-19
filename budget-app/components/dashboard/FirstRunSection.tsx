import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, spacing, radius, typography, onPrimary, themed } from '@/utils/design-system';

export function HouseholdChip({ label }: { label: string }) {
  return (
    <View style={styles.hhChip} accessibilityLabel={`Household: ${label}`}>
      <Text style={styles.hhChipText}>{label}</Text>
    </View>
  );
}

type StarterBudgetCardsProps = {
  budgets: any[];
  /** When given, tapping a budget calls this instead of opening the Budget tab (the wide layout shows its detail alongside). */
  onSelect?: (budget: any) => void;
  /** The budget whose detail is showing, if any. */
  selectedId?: string | null;
  /** What has been spent from a budget this month. Without it the budget's own `spent` field is used. */
  spentFor?: (budget: any) => number;
};

export function StarterBudgetCards({ budgets, onSelect, selectedId, spentFor }: StarterBudgetCardsProps) {
  const router = useRouter();
  if (!budgets?.length) return null;
  return (
    <View style={styles.budgetCards} accessibilityLabel="Starter budgets">
      <Text style={styles.budgetCardsTitle}>Your budgets</Text>
      {budgets.slice(0, 6).map((b: any) => {
        const amount = Number(b.amount || 0);
        const spent = spentFor ? spentFor(b) : Number(b.spent || b.spent_amount || 0);
        const over = spent > amount;
        const remaining = Math.abs(amount - spent);
        // The bar fills as money is spent, so a full bar means the budget is used up.
        const pct = amount > 0 ? Math.min(100, Math.round((spent / amount) * 100)) : 0;
        return (
          <TouchableOpacity
            key={b.id || b.name}
            style={[styles.budgetCard, selectedId != null && String(selectedId) === String(b.id) && styles.budgetCardSelected]}
            onPress={() => (onSelect ? onSelect(b) : router.push('/(tabs)/budget' as any))}
            accessibilityRole="button"
            accessibilityState={onSelect ? { selected: String(selectedId) === String(b.id) } : undefined}
            accessibilityLabel={`${b.name}, $${Math.round(remaining).toLocaleString()} ${over ? 'over' : 'left'} of $${amount.toLocaleString()}`}
          >
            <View style={styles.budgetCardRow}>
              <Text style={styles.budgetCardName} numberOfLines={1}>{b.name}</Text>
              <Text style={[styles.budgetCardAmt, over && { color: colors.error }]}>
                ${Math.round(remaining).toLocaleString()} {over ? 'over' : 'left'}
                <Text style={styles.budgetCardOf}> of ${amount.toLocaleString()}</Text>
              </Text>
            </View>
            <View style={styles.budgetBarTrack}>
              <View style={[styles.budgetBarFill, { width: `${pct}%` }, over && { backgroundColor: colors.error }]} />
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function EmptyBudgetsCta() {
  const router = useRouter();
  return (
    <View style={styles.emptyCard}>
      <Text style={styles.emptyTitle}>No budgets yet</Text>
      <Text style={styles.emptyText}>Create your first shared budget to see remaining balances here.</Text>
      <TouchableOpacity
        style={styles.emptyCta}
        onPress={() => router.push('/budget/add-budget' as any)}
        accessibilityRole="button"
        accessibilityLabel="Create your first budget"
      >
        <Text style={styles.emptyCtaText}>Create your first budget</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  hhChip: {
    marginTop: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: themed('rgba(255,255,255,0.06)'),
    borderWidth: 1,
    borderColor: colors.border,
  },
  hhChipText: { ...typography.caption, color: colors.textMuted },
  budgetCards: { marginTop: spacing.lg, gap: spacing.sm },
  budgetCardsTitle: { ...typography.smallBold, color: colors.textMuted, marginBottom: spacing.xs },
  budgetCardOf: {
    color: colors.textMuted,
    fontWeight: '400',
  },
  budgetCardSelected: {
    borderColor: themed('#c084fc'),
    borderWidth: 2,
  },
  budgetCard: {
    backgroundColor: themed('rgba(255,255,255,0.06)'),
    borderWidth: 1,
    borderColor: colors.borderGlass,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  budgetCardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  budgetCardName: { ...typography.smallBold, color: colors.text, flex: 1, marginRight: spacing.sm },
  budgetCardAmt: { ...typography.small, color: colors.textMuted },
  budgetBarTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: themed('rgba(255,255,255,0.08)'),
    overflow: 'hidden',
  },
  budgetBarFill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary2 },
  emptyCard: {
    marginTop: spacing.xl,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: themed('rgba(255,255,255,0.06)'),
    borderWidth: 1,
    borderColor: colors.borderGlass,
    alignItems: 'center',
  },
  emptyTitle: { ...typography.h3, color: colors.text, marginBottom: spacing.sm },
  emptyText: { ...typography.small, color: colors.textMuted, textAlign: 'center' },
  emptyCta: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  emptyCtaText: { ...typography.button, color: onPrimary },
});
