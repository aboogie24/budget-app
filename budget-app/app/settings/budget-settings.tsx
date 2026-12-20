import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { api } from '@/utils/apiClient';
import { getCurrentUser } from '@/utils/storage';
import { budgetSaveErrorMessage } from '@/utils/budgetAmount';
import {
  buildCategorySections,
  parseLimit,
  type CategoryRow,
  type ListBudget,
  type ListCategory,
} from '@/utils/categoryBudgetList';
import { BackButton } from '@/components/BackButton';
import GradientBackground from '@/components/GradientBackground';
import { Skeleton } from '@/components/Skeleton';
import { v4 as uuidv4 } from 'uuid';
import {
  colors,
  spacing,
  radius,
  typography,
  glassEffects,
  gradients,
  onPrimary,
  switchColors,
} from '@/utils/design-system';

// One screen for categories and their monthly limits. It replaces the separate Categories and
// Budget Settings screens, which both added, renamed and deleted the same categories through two
// different forms, so a category had to be finished in two places.

type Scope = 'income' | 'expense';

const ICON_MAP: Record<string, keyof typeof Ionicons.glyphMap> = {
  home: 'home-outline',
  restaurant: 'restaurant-outline',
  car: 'car-outline',
  film: 'film-outline',
  cart: 'cart-outline',
  fitness: 'fitness-outline',
  cash: 'cash-outline',
  shield: 'shield-outline',
  receipt: 'receipt-outline',
  person: 'person-outline',
  gift: 'gift-outline',
  school: 'school-outline',
  medical: 'medkit-outline',
  airplane: 'airplane-outline',
  game: 'game-controller-outline',
  music: 'musical-notes-outline',
  shirt: 'shirt-outline',
  phone: 'phone-portrait-outline',
  wifi: 'wifi-outline',
  water: 'water-outline',
  flash: 'flash-outline',
  paw: 'paw-outline',
  book: 'book-outline',
  briefcase: 'briefcase-outline',
  barbell: 'barbell-outline',
  bus: 'bus-outline',
  construct: 'construct-outline',
  trending: 'trending-up-outline',
};
const AVAILABLE_ICONS = Object.keys(ICON_MAP);

function resolveIcon(iconName?: string | null): keyof typeof Ionicons.glyphMap {
  if (!iconName) return 'pricetag-outline';
  if (ICON_MAP[iconName]) return ICON_MAP[iconName];
  return iconName in Ionicons.glyphMap ? (iconName as keyof typeof Ionicons.glyphMap) : 'pricetag-outline';
}

// Category swatches are user-selectable data values, not UI chrome, so they stay as literals.
const SWATCH_PALETTE = [
  colors.primary, colors.success, colors.error, colors.info, '#06b6d4',
  '#f59e0b', '#ec4899', '#14b8a6', '#f97316', '#8b5cf6',
];
const DEFAULT_COLOR = colors.primary;

const ACCENT_TINT = `${colors.primary2}1f`;
const HITSLOP = { top: 10, bottom: 10, left: 10, right: 10 };

const money = (v?: number) =>
  '$' + Math.round(v ?? 0).toLocaleString('en-US', { maximumFractionDigits: 0 });

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ── Scope toggle (Expenses | Income) ──

function ScopeToggle({ value, onChange }: { value: Scope; onChange: (t: Scope) => void }) {
  return (
    <View style={styles.toggleRow}>
      {(['expense', 'income'] as const).map((t) => {
        const active = value === t;
        return (
          <TouchableOpacity
            key={t}
            style={[styles.toggle, active && styles.toggleActive]}
            onPress={() => onChange(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={t === 'expense' ? 'Expenses' : 'Income'}
          >
            <Ionicons
              name={t === 'expense' ? 'cart-outline' : 'cash-outline'}
              size={16}
              color={active ? colors.primary2 : colors.textMuted}
              style={{ marginRight: spacing.xs + 2 }}
            />
            <Text style={active ? styles.toggleTextActive : styles.toggleText}>
              {t === 'expense' ? 'Expenses' : 'Income'}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ── One category line: a top-level category or a subcategory ──

function CategoryLine({
  row,
  parentColor,
  sub,
  expanded,
  onOpen,
  onToggle,
}: {
  row: CategoryRow;
  parentColor?: string;
  sub?: boolean;
  expanded?: boolean;
  onOpen: () => void;
  onToggle?: () => void;
}) {
  const cat = row.category;
  const accent = cat.color || parentColor || colors.primary2;
  const amount = sub ? row.limit : row.total;
  const hasSubs = row.subs.length > 0;

  const details: string[] = [];
  if (hasSubs) details.push(plural(row.subs.length, 'subcategory', 'subcategories'));
  if (!sub && row.limit <= 0 && row.total > 0) details.push('limits on subcategories');
  if (cat.rollover_enabled) details.push('Rollover');
  if (row.rules > 0) details.push(plural(row.rules, 'rule', 'rules'));

  return (
    <View style={[styles.line, sub && styles.lineSub]}>
      <TouchableOpacity
        style={styles.lineMain}
        onPress={onOpen}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${cat.name}, ${amount > 0 ? `${money(amount)} per month` : 'no limit'}${
          details.length ? `, ${details.join(', ')}` : ''
        }${row.system ? ', built-in' : ''}`}
        accessibilityHint="Opens this category"
      >
        <View
          style={[
            sub ? styles.iconSm : styles.icon,
            { backgroundColor: `${accent}20`, borderColor: `${accent}40` },
          ]}
        >
          <Ionicons name={resolveIcon(cat.icon)} size={sub ? 13 : 17} color={accent} />
        </View>
        <View style={styles.lineText}>
          <View style={styles.nameRow}>
            <Text style={sub ? styles.nameSub : styles.name} numberOfLines={1}>
              {cat.name}
            </Text>
            {row.system && <Ionicons name="lock-closed" size={10} color={colors.textDark} />}
          </View>
          {details.length > 0 && (
            <Text style={styles.detail} numberOfLines={1}>
              {details.join(' · ')}
            </Text>
          )}
        </View>
        {amount > 0 ? (
          <Text style={sub ? styles.amountSub : styles.amount}>{money(amount)}</Text>
        ) : (
          <Text style={styles.noLimit}>No limit</Text>
        )}
      </TouchableOpacity>
      {!sub && (
        <TouchableOpacity
          style={styles.expandBtn}
          onPress={onToggle}
          hitSlop={HITSLOP}
          accessibilityRole="button"
          accessibilityState={{ expanded: !!expanded }}
          accessibilityLabel={`${expanded ? 'Hide' : 'Show'} subcategories of ${cat.name}`}
        >
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

// ── The add / edit form ──

type Form = {
  isNew: boolean;
  id: string;
  system: boolean;
  /** The category this one sits inside; null for a top-level category. */
  parentId: string | null;
  name: string;
  color: string;
  icon: string;
  limit: string;
  rollover: boolean;
  // What was saved when the form opened, to send only what changed.
  budgetId: string | null;
  savedLimit: number;
  savedName: string;
  savedColor: string;
  savedIcon: string;
  savedRollover: boolean;
  rules: number;
  subCount: number;
};

type Panel = 'look' | 'inside' | null;

// ── Screen ──

export default function CategoriesAndBudgetScreen() {
  const router = useRouter();
  // The form's fields scroll in what is left of the screen after its title and Save button.
  const { height: windowHeight } = useWindowDimensions();
  const formScrollMax = Math.max(200, windowHeight * 0.88 - 230);
  const [categories, setCategories] = useState<ListCategory[]>([]);
  const [budgets, setBudgets] = useState<ListBudget[]>([]);
  const [ruleCounts, setRuleCounts] = useState<Record<string, number>>({});
  const [type, setType] = useState<Scope>('expense');
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [form, setForm] = useState<Form | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [saving, setSaving] = useState(false);

  const fetchAll = useCallback(async () => {
    const user = await getCurrentUser();
    if (!user?.id) {
      setLoadError(true);
      return;
    }
    setUserId(user.id);
    const now = new Date();
    try {
      const [catData, budgetData, rulesData] = await Promise.all([
        api.get<ListCategory[]>(`/auth/categories/user/${user.id}`),
        // The list still shows without budgets or rules; only the categories are required.
        api
          .get<ListBudget[]>(`/auth/budgets/user/${user.id}`, { month: now.getMonth() + 1, year: now.getFullYear() })
          .catch((e) => {
            console.error('Failed to load budgets:', e);
            return [] as ListBudget[];
          }),
        api.get<any[]>('/auth/category-rules').catch(() => []),
      ]);
      setCategories(Array.isArray(catData) ? catData : []);
      setBudgets(Array.isArray(budgetData) ? budgetData : []);
      const counts: Record<string, number> = {};
      for (const rule of Array.isArray(rulesData) ? rulesData : []) {
        if (rule?.category_id) counts[rule.category_id] = (counts[rule.category_id] || 0) + 1;
      }
      setRuleCounts(counts);
      setLoadError(false);
    } catch (e) {
      console.error('Failed to load categories:', e);
      setLoadError(true);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    await fetchAll();
    setLoading(false);
  }, [fetchAll]);

  useEffect(() => {
    fetchAll().finally(() => setLoading(false));
  }, [fetchAll]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAll();
    setRefreshing(false);
  };

  const sections = useMemo(
    () => buildCategorySections(categories, budgets, ruleCounts, type),
    [categories, budgets, ruleCounts, type],
  );
  const allRows = [...sections.budgeted, ...sections.unbudgeted];
  const count = allRows.reduce((n, r) => n + 1 + r.subs.length, 0);
  // Every budget of this kind, so the total is the Budget page's total.
  const totalMonthlyBudget = budgets
    .filter((b) => (b.type === 'income' ? 'income' : 'expense') === type && b.source !== 'bill')
    .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
  const scopeWord = type === 'expense' ? 'expense' : 'income';

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // ── Form ──

  const openNew = (parentId: string | null = null) => {
    // A new subcategory starts in its parent's colour.
    const parentColor = parentId ? allRows.find((r) => r.category.id === parentId)?.category.color : null;
    const startColor = parentColor || DEFAULT_COLOR;
    setPanel(null);
    setForm({
      isNew: true,
      id: uuidv4(),
      system: false,
      parentId,
      name: '',
      color: startColor,
      icon: '',
      limit: '',
      rollover: false,
      budgetId: null,
      savedLimit: 0,
      savedName: '',
      savedColor: startColor,
      savedIcon: '',
      savedRollover: false,
      rules: 0,
      subCount: 0,
    });
  };

  const openEdit = (row: CategoryRow, parent?: CategoryRow) => {
    const cat = row.category;
    const color = cat.color || parent?.category.color || DEFAULT_COLOR;
    setPanel(null);
    setForm({
      isNew: false,
      id: cat.id,
      system: row.system,
      parentId: parent?.category.id ?? null,
      name: cat.name,
      color,
      icon: cat.icon || '',
      limit: row.limit > 0 ? String(row.limit) : '',
      rollover: !!cat.rollover_enabled,
      budgetId: row.budgetId,
      savedLimit: row.limit,
      savedName: cat.name,
      savedColor: color,
      savedIcon: cat.icon || '',
      savedRollover: !!cat.rollover_enabled,
      rules: row.rules + row.subs.reduce((n, s) => n + s.rules, 0),
      subCount: row.subs.length,
    });
  };

  const closeForm = () => {
    if (saving) return;
    setForm(null);
    setPanel(null);
  };

  const patch = (changes: Partial<Form>) => setForm((prev) => (prev ? { ...prev, ...changes } : prev));

  const parents = allRows.filter((r) => r.category.id !== form?.id);
  const parentName = form?.parentId
    ? allRows.find((r) => r.category.id === form.parentId)?.category.name || 'Another category'
    : 'Top level';

  const save = async () => {
    if (!form) return;
    if (!userId) {
      Alert.alert('Session', 'Please log in again.');
      return;
    }
    const name = form.name.trim();
    if (!name) {
      Alert.alert('Missing name', 'Enter a category name.');
      return;
    }
    const limit = parseLimit(form.limit);
    if (form.savedLimit > 0 && limit <= 0) {
      Alert.alert('Enter an amount', 'A budget needs an amount above zero, like 250.');
      return;
    }

    setSaving(true);
    let step = 'category';
    try {
      if (form.isNew) {
        await api.post('/auth/categories', {
          id: form.id,
          name,
          type,
          user_id: userId,
          color: form.color,
          icon: form.icon || undefined,
          rollover_enabled: form.rollover,
          ...(form.parentId ? { parent_id: form.parentId } : {}),
        });
      } else {
        const lookChanged =
          !form.system &&
          (name !== form.savedName || form.color !== form.savedColor || form.icon !== form.savedIcon);
        if (lookChanged || form.rollover !== form.savedRollover) {
          // budget_id is left out on purpose: sending it empty would unlink the category from
          // the budget it already has.
          await api.put(`/auth/categories/${form.id}`, {
            name,
            color: form.color,
            icon: form.icon || undefined,
            rollover_enabled: form.rollover,
          });
        }
      }

      step = 'budget';
      if (limit > 0 && limit !== form.savedLimit) {
        if (form.budgetId) {
          await api.patch(`/auth/budgets/${form.budgetId}/amount`, { user_id: userId, amount: limit });
        } else {
          await api.post('/auth/budgets', {
            id: uuidv4(),
            user_id: userId,
            name,
            amount: limit,
            type,
            category_id: form.id,
            frequency: 'monthly',
          });
        }
      }
      if (form.parentId) setExpanded((prev) => new Set(prev).add(form.parentId as string));
      setForm(null);
      setPanel(null);
    } catch (e) {
      console.error('Failed to save category:', e);
      if (step === 'budget') Alert.alert('Budget not saved', budgetSaveErrorMessage(e));
      else Alert.alert('Category not saved', 'Check your connection and try again.');
    } finally {
      setSaving(false);
      await fetchAll();
    }
  };

  const confirmDelete = () => {
    if (!form || form.isNew || form.system) return;
    const target = form;
    // The server refuses to delete a category that still has subcategories.
    if (target.subCount > 0) {
      Alert.alert(
        'Delete the subcategories first',
        `"${target.savedName}" still has ${plural(target.subCount, 'subcategory', 'subcategories')}.`,
      );
      return;
    }
    Alert.alert('Delete category', `Delete "${target.savedName}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/auth/categories/${target.id}`);
            setForm(null);
            setPanel(null);
            await fetchAll();
          } catch (e) {
            console.error('Failed to delete category:', e);
            Alert.alert('Category not deleted', 'Check your connection and try again.');
          }
        },
      },
    ]);
  };

  const openRules = () => {
    setForm(null);
    setPanel(null);
    router.push('/settings/category-rules');
  };

  // ── Render ──

  const renderSection = (label: string, rows: CategoryRow[], total?: number) =>
    rows.length === 0 ? null : (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionLabel}>{label}</Text>
          <Text style={styles.sectionCount}>
            {total !== undefined ? `${money(total)} / mo` : rows.length}
          </Text>
        </View>
        <View style={styles.listCard}>
          {rows.map((row, i) => {
            const open = expanded.has(row.category.id);
            return (
              <View key={row.category.id} style={i > 0 && styles.rowDivider}>
                <CategoryLine
                  row={row}
                  expanded={open}
                  onOpen={() => openEdit(row)}
                  onToggle={() => toggleExpanded(row.category.id)}
                />
                {open && (
                  <View style={styles.subs}>
                    {row.subs.map((s) => (
                      <CategoryLine
                        key={s.category.id}
                        row={s}
                        sub
                        parentColor={row.category.color || undefined}
                        onOpen={() => openEdit(s, row)}
                      />
                    ))}
                    <TouchableOpacity
                      style={styles.addSub}
                      onPress={() => openNew(row.category.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Add subcategory to ${row.category.name}`}
                    >
                      <Ionicons name="add" size={16} color={colors.primary2} />
                      <Text style={styles.addSubText}>Add subcategory</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </View>
    );

  return (
    <GradientBackground variant="bgDarkPurple" style={{ flex: 1 }}>
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.header}>
          <BackButton fallback="/(tabs)/settings" color={colors.primary2} size={20} />
          <Text style={styles.title}>Categories and budget</Text>
          <TouchableOpacity
            style={styles.addAction}
            onPress={() => openNew()}
            accessibilityRole="button"
            accessibilityLabel={`Add ${scopeWord} category`}
            hitSlop={HITSLOP}
          >
            <Ionicons name="add" size={22} color={colors.primary2} />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary2}
              colors={[colors.primary2]}
            />
          }
        >
          {loading ? (
            <>
              <View style={styles.hero}>
                <View style={styles.toggleRow}>
                  <Skeleton height={40} borderRadius={radius.md} style={{ flex: 1 }} />
                  <Skeleton height={40} borderRadius={radius.md} style={{ flex: 1 }} />
                </View>
                <Skeleton width={140} height={12} borderRadius={radius.sm} style={{ marginTop: spacing.lg }} />
                <Skeleton width={180} height={34} borderRadius={radius.sm} style={{ marginTop: spacing.sm }} />
                <Skeleton width={160} height={12} borderRadius={radius.sm} style={{ marginTop: spacing.sm }} />
              </View>
              <View style={styles.listCard}>
                {[0, 1, 2, 3].map((i) => (
                  <View key={i} style={[styles.skeletonRow, i > 0 && styles.rowDivider]}>
                    <Skeleton width={36} height={36} borderRadius={radius.md} />
                    <View style={{ flex: 1, gap: spacing.xs }}>
                      <Skeleton width="55%" height={14} borderRadius={radius.sm} />
                      <Skeleton width="35%" height={10} borderRadius={radius.sm} />
                    </View>
                    <Skeleton width={60} height={14} borderRadius={radius.sm} />
                  </View>
                ))}
              </View>
            </>
          ) : (
            <>
              <View
                style={styles.hero}
                accessible
                accessibilityLabel={`Total monthly budget, ${
                  loadError ? 'unavailable' : money(totalMonthlyBudget)
                }, ${plural(count, 'category', 'categories')}, ${sections.budgeted.length} with a limit.`}
              >
                <ScopeToggle value={type} onChange={setType} />
                <Text style={styles.heroLabel}>TOTAL MONTHLY BUDGET</Text>
                <Text style={styles.heroValue}>{loadError ? '—' : money(totalMonthlyBudget)}</Text>
                <Text style={styles.heroProof}>
                  {plural(count, 'category', 'categories')} · {sections.budgeted.length} with a limit
                </Text>
              </View>

              {loadError ? (
                <View style={styles.noticeCard}>
                  <Ionicons name="alert-circle-outline" size={26} color={colors.error} />
                  <Text style={styles.noticeTitle}>{"Couldn't load your categories"}</Text>
                  <Text style={styles.noticeSub}>Check your connection and try again.</Text>
                  <TouchableOpacity style={styles.noticeRetry} onPress={load} accessibilityRole="button">
                    <Ionicons name="refresh" size={16} color={colors.primary2} />
                    <Text style={styles.noticeRetryText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : allRows.length === 0 ? (
                <View style={styles.noticeCard}>
                  <Ionicons name="folder-open-outline" size={30} color={colors.textMuted} />
                  <Text style={styles.noticeTitle}>No {scopeWord} categories yet</Text>
                  <Text style={styles.noticeSub}>Add your first category to start budgeting.</Text>
                  <TouchableOpacity style={styles.emptyCta} onPress={() => openNew()} accessibilityRole="button">
                    <LinearGradient
                      colors={[...gradients.primaryGradient]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.emptyCtaInner}
                    >
                      <Ionicons name="add" size={18} color={onPrimary} />
                      <Text style={styles.emptyCtaText}>Add category</Text>
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              ) : (
                <>
                  {renderSection('WITH A LIMIT', sections.budgeted, sections.budgetedTotal)}
                  {renderSection('NO LIMIT YET', sections.unbudgeted)}
                  <TouchableOpacity
                    style={styles.addRow}
                    onPress={() => openNew()}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${scopeWord} category`}
                  >
                    <Ionicons name="add" size={20} color={colors.primary2} />
                    <Text style={styles.addRowText}>Add {scopeWord} category</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                </>
              )}
            </>
          )}
        </ScrollView>

        {/* Add / edit form: name, limit first; look, place and options as rows below. */}
        <Modal visible={!!form} transparent animationType="slide" onRequestClose={closeForm}>
          <View style={styles.sheetOverlay}>
            <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={closeForm} accessible={false} />
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              {form && (
                <View style={styles.sheet} accessibilityViewIsModal>
                  <View style={styles.sheetHandle} />
                  <View style={styles.sheetHeader}>
                    <Text style={styles.sheetTitle}>
                      {form.isNew
                        ? form.parentId
                          ? 'New subcategory'
                          : `New ${scopeWord} category`
                        : 'Edit category'}
                    </Text>
                    <TouchableOpacity
                      onPress={closeForm}
                      hitSlop={HITSLOP}
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                    >
                      <Ionicons name="close" size={22} color={colors.textMuted} />
                    </TouchableOpacity>
                  </View>

                  <ScrollView
                    style={[styles.sheetScroll, { maxHeight: formScrollMax }]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                  >
                    {/* Name */}
                    <View style={styles.nameField}>
                      <View
                        style={[styles.icon, { backgroundColor: `${form.color}20`, borderColor: `${form.color}40` }]}
                      >
                        <Ionicons name={resolveIcon(form.icon)} size={17} color={form.color} />
                      </View>
                      {form.system ? (
                        <View style={styles.lockedName}>
                          <Text style={styles.lockedNameText} numberOfLines={1}>
                            {form.name}
                          </Text>
                          <View style={styles.systemBadge}>
                            <Ionicons name="lock-closed" size={11} color={colors.textMuted} />
                            <Text style={styles.systemBadgeText}>Built-in</Text>
                          </View>
                        </View>
                      ) : (
                        <TextInput
                          placeholder="Category name"
                          placeholderTextColor={colors.textDark}
                          value={form.name}
                          onChangeText={(name) => patch({ name })}
                          // Names like "Vet" are not typos: iOS would swap them for a dictionary word.
                          autoCorrect={false}
                          style={[styles.input, { flex: 1 }]}
                          accessibilityLabel="Category name"
                        />
                      )}
                    </View>
                    {form.system && (
                      <Text style={styles.hint}>
                        Built-in categories keep their name and icon. The limit and rollover are yours to set.
                      </Text>
                    )}

                    {/* Monthly limit */}
                    <Text style={styles.fieldLabel}>Monthly limit</Text>
                    <TextInput
                      placeholder="No limit"
                      placeholderTextColor={colors.textDark}
                      value={form.limit}
                      onChangeText={(limit) => patch({ limit })}
                      keyboardType="numeric"
                      style={styles.input}
                      accessibilityLabel="Monthly limit"
                    />

                    <View style={styles.optionCard}>
                      {/* Icon and colour */}
                      {!form.system && (
                        <>
                          <TouchableOpacity
                            style={styles.optionRow}
                            onPress={() => setPanel(panel === 'look' ? null : 'look')}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: panel === 'look' }}
                            accessibilityLabel="Icon and colour"
                          >
                            <Text style={styles.optionLabel}>Icon and colour</Text>
                            <View style={[styles.swatchDot, { backgroundColor: form.color }]} />
                            <Ionicons
                              name={panel === 'look' ? 'chevron-up' : 'chevron-forward'}
                              size={16}
                              color={colors.textMuted}
                            />
                          </TouchableOpacity>
                          {panel === 'look' && (
                            <View style={styles.optionPanel}>
                              <View style={styles.colorGrid}>
                                {SWATCH_PALETTE.map((c) => (
                                  <TouchableOpacity
                                    key={c}
                                    onPress={() => patch({ color: c })}
                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Colour ${c}`}
                                    accessibilityState={{ selected: c === form.color }}
                                    style={[
                                      styles.colorSwatch,
                                      { backgroundColor: c },
                                      c === form.color && styles.colorSwatchActive,
                                    ]}
                                  />
                                ))}
                              </View>
                              <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                keyboardShouldPersistTaps="handled"
                                contentContainerStyle={styles.iconGrid}
                              >
                                {AVAILABLE_ICONS.map((key) => {
                                  const selected = form.icon === key;
                                  return (
                                    <TouchableOpacity
                                      key={key}
                                      onPress={() => patch({ icon: key })}
                                      style={[
                                        styles.iconOption,
                                        selected && { borderColor: form.color, backgroundColor: `${form.color}1F` },
                                      ]}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Icon ${key}`}
                                      accessibilityState={{ selected }}
                                    >
                                      <Ionicons
                                        name={ICON_MAP[key]}
                                        size={20}
                                        color={selected ? form.color : colors.textMuted}
                                      />
                                    </TouchableOpacity>
                                  );
                                })}
                              </ScrollView>
                            </View>
                          )}
                          <View style={styles.optionDivider} />
                        </>
                      )}

                      {/* Inside: chosen when the category is made; fixed after that. */}
                      <TouchableOpacity
                        style={styles.optionRow}
                        disabled={!form.isNew}
                        onPress={() => setPanel(panel === 'inside' ? null : 'inside')}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: panel === 'inside', disabled: !form.isNew }}
                        accessibilityLabel={`Inside, ${parentName}`}
                      >
                        <Text style={styles.optionLabel}>Inside</Text>
                        <Text style={styles.optionValue} numberOfLines={1}>
                          {parentName}
                        </Text>
                        {form.isNew && (
                          <Ionicons
                            name={panel === 'inside' ? 'chevron-up' : 'chevron-forward'}
                            size={16}
                            color={colors.textMuted}
                          />
                        )}
                      </TouchableOpacity>
                      {panel === 'inside' && form.isNew && (
                        <View style={styles.optionPanel}>
                          <View style={styles.chips}>
                            <TouchableOpacity
                              style={[styles.chip, !form.parentId && styles.chipActive]}
                              onPress={() => patch({ parentId: null })}
                              accessibilityRole="button"
                              accessibilityState={{ selected: !form.parentId }}
                            >
                              <Text style={!form.parentId ? styles.chipTextActive : styles.chipText}>Top level</Text>
                            </TouchableOpacity>
                            {parents.map((p) => {
                              const selected = form.parentId === p.category.id;
                              return (
                                <TouchableOpacity
                                  key={p.category.id}
                                  style={[styles.chip, selected && styles.chipActive]}
                                  onPress={() => patch({ parentId: p.category.id })}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected }}
                                >
                                  <Text style={selected ? styles.chipTextActive : styles.chipText}>
                                    {p.category.name}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                      )}

                      <View style={styles.optionDivider} />
                      <View style={styles.optionRow}>
                        <Text style={styles.optionLabel}>Roll over unspent</Text>
                        <Switch
                          value={form.rollover}
                          onValueChange={(rollover) => patch({ rollover })}
                          {...switchColors}
                          accessibilityRole="switch"
                          accessibilityLabel="Roll over unspent"
                          accessibilityState={{ checked: form.rollover }}
                        />
                      </View>

                      {!form.isNew && (
                        <>
                          <View style={styles.optionDivider} />
                          <TouchableOpacity
                            style={styles.optionRow}
                            onPress={openRules}
                            accessibilityRole="button"
                            accessibilityLabel={`Rules, ${form.rules > 0 ? plural(form.rules, 'rule', 'rules') : 'none'}`}
                            accessibilityHint="Opens category rules"
                          >
                            <Text style={styles.optionLabel}>Rules</Text>
                            <Text style={styles.optionValue}>
                              {form.rules > 0 ? plural(form.rules, 'rule', 'rules') : 'None'}
                            </Text>
                            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                          </TouchableOpacity>
                        </>
                      )}
                    </View>

                    {!form.isNew && !form.system && (
                      <TouchableOpacity
                        style={styles.deleteBtn}
                        onPress={confirmDelete}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${form.savedName}`}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.error} />
                        <Text style={styles.deleteText}>Delete category</Text>
                      </TouchableOpacity>
                    )}
                  </ScrollView>

                  {/* Save stays in view while the fields scroll. */}
                  <TouchableOpacity
                    style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
                    onPress={save}
                    disabled={saving}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={form.isNew ? 'Create category' : 'Save changes'}
                  >
                    <LinearGradient
                      colors={[...gradients.primaryGradient]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.saveBtnInner}
                    >
                      {saving ? (
                        <ActivityIndicator color={onPrimary} size="small" />
                      ) : (
                        <Text style={styles.saveText}>{form.isNew ? 'Create category' : 'Save changes'}</Text>
                      )}
                    </LinearGradient>
                  </TouchableOpacity>
                </View>
              )}
            </KeyboardAvoidingView>
          </View>
        </Modal>
      </SafeAreaView>
    </GradientBackground>
  );
}

// ── Styles ──

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },

  /* Header */
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  title: { color: colors.text, ...typography.h3, fontWeight: '800' },
  addAction: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.glassMedium,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Hero */
  hero: { ...glassEffects.glassFloating, padding: spacing.xl, marginBottom: spacing.xl },
  heroLabel: {
    color: colors.textMuted,
    ...typography.caption,
    letterSpacing: 1.2,
    fontWeight: '700',
    marginTop: spacing.lg,
  },
  heroValue: { color: colors.text, ...typography.h1, marginTop: spacing.xs },
  heroProof: { color: colors.textMuted, ...typography.caption, marginTop: spacing.xs },

  /* Scope toggle */
  toggleRow: { flexDirection: 'row', gap: spacing.sm },
  toggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    backgroundColor: colors.glassLight,
  },
  toggleActive: { backgroundColor: ACCENT_TINT, borderColor: colors.primary2 },
  toggleText: { color: colors.textMuted, ...typography.smallBold },
  toggleTextActive: { color: colors.primary2, ...typography.smallBold, fontWeight: '800' },

  /* Sections */
  section: { marginBottom: spacing.xl },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  sectionLabel: { color: colors.textMuted, ...typography.caption, letterSpacing: 1.2, fontWeight: '700' },
  sectionCount: { color: colors.textMuted, ...typography.caption, fontWeight: '700' },
  listCard: { ...glassEffects.glass, paddingHorizontal: spacing.md },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.borderGlass },

  /* Category line */
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 60 },
  lineSub: { minHeight: 46 },
  lineMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  lineText: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2 },
  icon: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    flexShrink: 0,
  },
  iconSm: {
    width: 26,
    height: 26,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    flexShrink: 0,
  },
  name: { color: colors.text, ...typography.smallBold, fontWeight: '700', flexShrink: 1 },
  nameSub: { color: colors.text, ...typography.small, flexShrink: 1 },
  detail: { color: colors.textMuted, ...typography.caption, marginTop: 1 },
  amount: { color: colors.text, ...typography.smallBold, fontWeight: '700', flexShrink: 0 },
  amountSub: { color: colors.text, ...typography.small, flexShrink: 0 },
  noLimit: { color: colors.textDark, ...typography.caption, flexShrink: 0 },
  expandBtn: {
    width: 36,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    flexShrink: 0,
  },

  /* Subcategories */
  subs: {
    marginLeft: spacing.lg,
    paddingLeft: spacing.md,
    borderLeftWidth: 1,
    borderLeftColor: colors.borderGlass,
    marginBottom: spacing.sm,
  },
  addSub: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 44,
  },
  addSubText: { color: colors.primary2, ...typography.smallBold },

  /* Add row */
  addRow: {
    ...glassEffects.glass,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  addRowText: { flex: 1, color: colors.text, ...typography.smallBold, fontWeight: '700' },

  /* Notice cards (empty / error) */
  noticeCard: { ...glassEffects.glass, padding: spacing.xl, alignItems: 'center', gap: spacing.sm },
  noticeTitle: { color: colors.text, ...typography.bodyBold, fontWeight: '700', textAlign: 'center' },
  noticeSub: { color: colors.textMuted, ...typography.small, textAlign: 'center', paddingHorizontal: spacing.md },
  noticeRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.glassLight,
    borderWidth: 1,
    borderColor: colors.borderGlass,
  },
  noticeRetryText: { color: colors.primary2, ...typography.smallBold, fontWeight: '700' },
  emptyCta: { marginTop: spacing.sm, borderRadius: radius.md, overflow: 'hidden' },
  emptyCtaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  emptyCtaText: { color: onPrimary, ...typography.button, fontWeight: '700' },
  skeletonRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },

  /* Form sheet */
  sheetOverlay: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.surface2,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderGlass,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.glassStrong,
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  sheetTitle: { color: colors.text, ...typography.h3 },
  sheetScroll: { flexGrow: 0 },
  nameField: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  lockedName: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  lockedNameText: { color: colors.text, ...typography.bodyBold, flexShrink: 1 },
  systemBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.glassMedium,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  systemBadgeText: { ...typography.caption, color: colors.textMuted, fontWeight: '600' },
  hint: { color: colors.textMuted, ...typography.caption, marginTop: spacing.sm },
  fieldLabel: { color: colors.textMuted, ...typography.smallBold, marginBottom: spacing.sm, marginTop: spacing.lg },
  input: {
    backgroundColor: colors.glassMedium,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    color: colors.text,
    ...typography.body,
  },

  /* Option rows */
  optionCard: {
    marginTop: spacing.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    backgroundColor: colors.glassLight,
    paddingHorizontal: spacing.md,
  },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  optionLabel: { flex: 1, color: colors.text, ...typography.small },
  optionValue: { color: colors.textMuted, ...typography.small, flexShrink: 1, maxWidth: '55%' },
  optionDivider: { height: 1, backgroundColor: colors.borderGlass },
  optionPanel: { paddingBottom: spacing.md, gap: spacing.md },
  swatchDot: { width: 16, height: 16, borderRadius: radius.full },
  colorGrid: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  colorSwatch: { width: 32, height: 32, borderRadius: radius.md, borderWidth: 2, borderColor: 'transparent' },
  colorSwatchActive: { borderColor: colors.text },
  iconGrid: { gap: spacing.sm },
  iconOption: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.glassLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.borderGlass,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  chip: {
    borderWidth: 1,
    borderColor: colors.borderGlass,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.glassLight,
  },
  chipActive: { borderColor: colors.primary2, backgroundColor: ACCENT_TINT },
  chipText: { color: colors.textMuted, ...typography.caption, fontWeight: '700' },
  chipTextActive: { color: colors.primary2, ...typography.caption, fontWeight: '800' },

  /* Save / delete */
  saveBtn: { marginTop: spacing.lg, borderRadius: radius.md, overflow: 'hidden' },
  saveBtnDisabled: { opacity: 0.6 },
  saveBtnInner: { alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.lg },
  saveText: { color: onPrimary, ...typography.button, fontWeight: '800' },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 44,
    marginTop: spacing.md,
  },
  deleteText: { color: colors.error, ...typography.smallBold, fontWeight: '700' },
});
