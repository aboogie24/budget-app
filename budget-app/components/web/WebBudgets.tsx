// components/web/WebBudgets.tsx
//
// The budgets page of the wide-screen web layout: the month's totals, and one row per category
// with what was budgeted, spent and left. A budget amount is set or changed in the row.
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { v4 as uuidv4 } from 'uuid';
import { api } from '@/utils/apiClient';
import { DISPLAY_FONT, web } from '@/utils/webLayout';
import { budgetRows, parseBudgetAmount, type BudgetRow, type Category, type Summary } from './budgetRows';
import { formatMoney } from './format';

const STATE_COLOR: Record<BudgetRow['state'], string> = {
  ok: web.positive,
  close: '#B7791F',
  over: web.negative,
  unbudgeted: web.neutralBar,
};

export default function WebBudgets() {
  const router = useRouter();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [rows, setRows] = useState<BudgetRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const [categories, summary] = await Promise.all([
        api.get<Category[]>(`/auth/categories/user/${userId}`),
        api.get<Summary>(`/auth/budgets/user/${userId}/summary`, { month: month.getMonth() + 1, year: month.getFullYear() }),
      ]);
      setRows(budgetRows(summary || {}, Array.isArray(categories) ? categories : []));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [month]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const shiftMonth = (by: number) => {
    setRows(null);
    setEditing(null);
    setMonth((m) => new Date(m.getFullYear(), m.getMonth() + by, 1));
  };

  const startEdit = (row: BudgetRow) => {
    setEditing(row.key);
    setDraft(row.budgeted > 0 ? String(row.budgeted) : '');
    setEditError(null);
  };

  const save = async (row: BudgetRow) => {
    if (saving) return;
    const amount = parseBudgetAmount(draft);
    if (amount === null) {
      setEditError('Enter an amount, like 250.');
      return;
    }
    setSaving(true);
    try {
      const userId = await api.getUserId();
      if (row.budgetId) {
        await api.patch(`/auth/budgets/${row.budgetId}/amount`, { user_id: userId, amount });
      } else {
        await api.post('/auth/budgets', {
          id: uuidv4(),
          user_id: userId,
          name: row.name,
          amount,
          type: 'expense',
          category_id: row.categoryId,
          frequency: 'monthly',
        });
      }
      setEditing(null);
      await load();
    } catch {
      setEditError("Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const budgeted = (rows || []).reduce((s, r) => s + r.budgeted, 0);
  const spent = (rows || []).reduce((s, r) => s + r.spent, 0);
  const spentInBudgets = (rows || []).filter((r) => r.budgetId).reduce((s, r) => s + r.spent, 0);
  const left = budgeted - spentInBudgets;
  const monthName = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.h1}>Budgets</Text>
          <Text style={styles.muted}>What you planned to spend, and what you have</Text>
        </View>
        <View style={styles.monthSwitch}>
          <Pressable onPress={() => shiftMonth(-1)} accessibilityRole="button" accessibilityLabel="Previous month" style={styles.iconButton}>
            <Ionicons name="chevron-back" size={16} color={web.text} />
          </Pressable>
          <Text style={styles.monthName}>{monthName}</Text>
          <Pressable onPress={() => shiftMonth(1)} accessibilityRole="button" accessibilityLabel="Next month" style={styles.iconButton}>
            <Ionicons name="chevron-forward" size={16} color={web.text} />
          </Pressable>
        </View>
      </View>

      <View style={styles.tiles}>
        <Tile label="Budgeted" value={formatMoney(budgeted)} />
        <Tile label="Spent" value={formatMoney(spent)} />
        <Tile
          label={left < 0 ? 'Over budget' : 'Left in budgets'}
          value={formatMoney(Math.abs(left))}
          color={left < 0 ? web.negative : budgeted > 0 ? web.positive : undefined}
        />
      </View>

      <View style={styles.card}>
        {failed && !rows ? (
          <View style={styles.state}>
            <Text style={styles.stateTitle}>Couldn't load budgets</Text>
            <Text style={styles.muted}>Check your connection and try again.</Text>
            <Pressable onPress={load} accessibilityRole="button" style={styles.secondary}>
              <Text style={styles.secondaryText}>Try again</Text>
            </Pressable>
          </View>
        ) : !rows ? (
          <View style={styles.state}>
            <ActivityIndicator color={web.accent} />
          </View>
        ) : rows.length === 0 ? (
          <View style={styles.state}>
            <Text style={styles.stateTitle}>Set your first budget</Text>
            <Text style={styles.muted}>Pick a category and a monthly amount. Spending shows up here as it happens.</Text>
            <Pressable onPress={() => router.push('/budget/add-budget')} accessibilityRole="button" style={styles.secondary}>
              <Text style={styles.secondaryText}>Add budget</Text>
            </Pressable>
          </View>
        ) : (
          <View accessibilityRole={'table' as any}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colName]}>Category</Text>
              <Text style={[styles.th, styles.colBar]}>Used</Text>
              <Text style={[styles.th, styles.colNum]}>Spent</Text>
              <Text style={[styles.th, styles.colNum]}>Budget</Text>
              <Text style={[styles.th, styles.colNum]}>Left</Text>
            </View>
            {rows.map((row) => {
              const color = STATE_COLOR[row.state];
              const isEditing = editing === row.key;
              return (
                <View key={row.key} style={styles.tr}>
                  <View style={styles.colName}>
                    <Text style={styles.td} numberOfLines={1}>
                      {row.name}
                    </Text>
                    {row.state === 'over' ? <Text style={[styles.tag, { color: web.negative }]}>Over budget</Text> : null}
                    {row.state === 'close' ? <Text style={[styles.tag, { color: STATE_COLOR.close }]}>Close to limit</Text> : null}
                    {row.state === 'unbudgeted' ? <Text style={styles.tag}>No budget</Text> : null}
                  </View>
                  <View style={styles.colBar}>
                    <View style={styles.track} accessibilityLabel={row.budgetId ? `${Math.round(row.used * 100)}% used` : 'No budget'}>
                      <View style={[styles.fill, { width: `${Math.round(row.used * 100)}%`, backgroundColor: color }]} />
                    </View>
                  </View>
                  <Text style={[styles.td, styles.colNum]}>{formatMoney(row.spent)}</Text>
                  <View style={styles.colNum}>
                    {isEditing ? (
                      <View>
                        <TextInput
                          value={draft}
                          onChangeText={(t) => {
                            setDraft(t);
                            setEditError(null);
                          }}
                          onSubmitEditing={() => save(row)}
                          onKeyPress={(e: any) => {
                            if (e.nativeEvent?.key === 'Escape') setEditing(null);
                          }}
                          autoFocus
                          inputMode="decimal"
                          placeholder="250"
                          placeholderTextColor={web.textMuted}
                          accessibilityLabel={`Monthly budget for ${row.name}`}
                          style={styles.input}
                        />
                        <View style={styles.editActions}>
                          <Pressable onPress={() => save(row)} disabled={saving} accessibilityRole="button">
                            <Text style={styles.link}>{saving ? 'Saving…' : 'Save'}</Text>
                          </Pressable>
                          <Pressable onPress={() => setEditing(null)} accessibilityRole="button">
                            <Text style={styles.dimLink}>Cancel</Text>
                          </Pressable>
                        </View>
                        {editError ? <Text style={styles.error}>{editError}</Text> : null}
                      </View>
                    ) : (
                      <Pressable
                        onPress={() => startEdit(row)}
                        accessibilityRole="button"
                        accessibilityLabel={row.budgetId ? `Change budget for ${row.name}` : `Set a budget for ${row.name}`}
                      >
                        <Text style={[styles.td, styles.right, !row.budgetId && { color: web.accent }]}>
                          {row.budgetId ? formatMoney(row.budgeted) : 'Set budget'}
                        </Text>
                      </Pressable>
                    )}
                  </View>
                  <Text style={[styles.td, styles.colNum, row.remaining < 0 && { color: web.negative }, !row.budgetId && { color: web.textMuted }]}>
                    {row.budgetId ? formatMoney(row.remaining) : '—'}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {rows && rows.length > 0 ? (
        <Pressable onPress={() => router.push('/budget/add-budget')} accessibilityRole="button" style={[styles.secondary, { alignSelf: 'flex-start' }]}>
          <Text style={styles.secondaryText}>Add budget</Text>
        </Pressable>
      ) : null}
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
  content: { paddingHorizontal: 40, paddingTop: 36, paddingBottom: 48, gap: 20, maxWidth: 1120, width: '100%', alignSelf: 'center' },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  h1: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 34, lineHeight: 38, fontWeight: '500' },
  muted: { color: web.textMuted, fontSize: 14 },
  label: { color: web.textMuted, fontSize: 11, letterSpacing: 0.9, textTransform: 'uppercase' },
  monthSwitch: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  monthName: { color: web.text, fontSize: 14, fontWeight: '500', minWidth: 130, textAlign: 'center' },
  iconButton: { width: 40, height: 40, borderRadius: 999, borderWidth: 1, borderColor: web.border, alignItems: 'center', justifyContent: 'center', backgroundColor: web.surface },
  tiles: { flexDirection: 'row', gap: 20 },
  tile: { flex: 1, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, padding: 24 },
  tileValue: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 28, fontWeight: '500', fontVariant: ['tabular-nums'], marginTop: 6 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, paddingHorizontal: 28, paddingVertical: 10 },
  state: { alignItems: 'center', gap: 8, paddingVertical: 48 },
  stateTitle: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: '500' },
  secondary: { borderWidth: 1, borderColor: web.border, borderRadius: 999, paddingHorizontal: 18, minHeight: 40, justifyContent: 'center', backgroundColor: web.surface },
  secondaryText: { color: web.text, fontSize: 14, fontWeight: '500' },
  tr: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 14, gap: 16 },
  thead: { borderTopWidth: 0, paddingVertical: 10 },
  th: { color: web.textMuted, fontSize: 11, letterSpacing: 0.9, textTransform: 'uppercase' },
  td: { color: web.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  right: { textAlign: 'right' },
  tag: { color: web.textMuted, fontSize: 12, marginTop: 2 },
  colName: { flex: 2, minWidth: 0 },
  colBar: { flex: 2 },
  colNum: { width: 120, textAlign: 'right' },
  track: { height: 8, borderRadius: 999, backgroundColor: web.bg, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
  input: {
    color: web.text,
    fontSize: 14,
    textAlign: 'right',
    borderWidth: 1,
    borderColor: web.accent,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: web.surface,
    outlineStyle: 'none' as any,
  },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 4 },
  link: { color: web.accent, fontSize: 13, fontWeight: '500' },
  dimLink: { color: web.textMuted, fontSize: 13 },
  error: { color: web.negative, fontSize: 12, textAlign: 'right', marginTop: 2 },
});
