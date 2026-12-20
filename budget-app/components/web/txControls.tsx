// components/web/txControls.tsx
//
// Controls the transaction screens share and the kit does not have: a native select, a date
// field, the category chooser (a sheet with search) and the category pill of a row.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '@/utils/apiClient';
import { BODY_FONT, web } from '@/utils/webLayout';
import { EmptyState, InlineError, SearchField, Sheet, Skeleton, t, useNarrow } from './ui';

// ─── Native select and date field ───────────────────────────────

function controlStyle(narrow: boolean, invalid?: boolean): Record<string, string | number> {
  return {
    minHeight: narrow ? 48 : 44,
    width: '100%',
    boxSizing: 'border-box',
    padding: '0 12px',
    borderRadius: narrow ? 12 : 10,
    border: `1px solid ${invalid ? web.negFill : web.borderStrong}`,
    backgroundColor: web.surface,
    color: web.text,
    fontFamily: BODY_FONT,
    // 16px in the phone-width layout so iOS does not zoom the page.
    fontSize: narrow ? 16 : 14,
  };
}

/** The browser's own select: keyboard, screen reader and phone pickers all come with it. */
export function Select({
  value,
  onChange,
  options,
  label,
  placeholder,
  invalid,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  /** Names the control for screen readers; the visible label is the Field around it. */
  label: string;
  /** Shown when nothing is chosen yet. */
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const narrow = useNarrow();
  return React.createElement(
    'select',
    {
      value,
      disabled,
      'aria-label': label,
      'aria-invalid': invalid || undefined,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      style: controlStyle(narrow, invalid),
    },
    placeholder ? React.createElement('option', { key: '', value: '', disabled: true }, placeholder) : null,
    options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)),
  );
}

/** A date field. The value is "YYYY-MM-DD", as the browser's date input gives it. */
export function DateInput({ value, onChange, label, max }: { value: string; onChange: (value: string) => void; label: string; max?: string }) {
  const narrow = useNarrow();
  return React.createElement('input', {
    type: 'date',
    value,
    max,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    style: controlStyle(narrow),
  });
}

/** Today as "YYYY-MM-DD" in the browser's own time zone. */
export function todayValue(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// ─── Categories ─────────────────────────────────────────────────

export type CategoryType = 'income' | 'expense';

type ApiCategory = { id: string; name: string; type?: string; parent_id?: string | null; subcategories?: ApiCategory[] | null };

export type CategoryOption = { id: string; name: string; label: string };

/** Parents in the order given, each followed by its subcategories as "Parent · Child". */
function flatten(list: ApiCategory[], type?: CategoryType): CategoryOption[] {
  // The server sends every category whatever type is asked for; one with no type is kept.
  const ofType = (c: ApiCategory) => !type || !c.type || c.type.toLowerCase() === type;
  const out: CategoryOption[] = [];
  const seen = new Set<string>();
  const add = (c: ApiCategory, parent?: string) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    out.push({ id: c.id, name: c.name, label: parent ? `${parent} · ${c.name}` : c.name });
  };
  for (const c of list.filter(ofType)) {
    add(c);
    for (const sub of (c.subcategories || []).filter(ofType)) add(sub, c.name);
  }
  return out;
}

/** The household's categories of one type, loaded with the same request the phone's picker makes. */
export function useCategories(type: CategoryType | undefined, enabled = true) {
  const [all, setAll] = useState<ApiCategory[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api
      .getUserId()
      .then((userId) => (userId ? api.get<ApiCategory[]>(`/auth/categories/user/${userId}`, { user_id: userId }) : []))
      .then((data) => {
        setAll(Array.isArray(data) ? data : []);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  const options = useMemo(() => flatten(all || [], type), [all, type]);
  return { options, loading: all === null && !failed, failed, reload: load };
}

/** Choose a category: a bottom sheet when narrow, a dialog when wide. */
export function CategorySheet({
  type,
  title = 'Choose a category',
  current,
  onSelect,
  onClose,
}: {
  type?: CategoryType;
  title?: string;
  /** The category the transaction has now, marked in the list. */
  current?: string | null;
  onSelect: (category: CategoryOption) => void;
  onClose: () => void;
}) {
  const { options, loading, failed, reload } = useCategories(type);
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = term ? options.filter((o) => o.label.toLowerCase().includes(term)) : options;

  return (
    <Sheet title={title} onClose={onClose} width={460}>
      <SearchField value={query} onChangeText={setQuery} placeholder="Search categories" label="Search categories" />
      {failed ? <InlineError message="Categories did not load." onRetry={reload} /> : null}
      {loading ? (
        <View style={{ gap: 12 }}>
          <Skeleton height={20} width="60%" />
          <Skeleton height={20} width="45%" />
          <Skeleton height={20} width="52%" />
        </View>
      ) : shown.length === 0 && !failed ? (
        <EmptyState
          title={term ? 'No category matches' : type ? `No ${type} categories yet` : 'No categories yet'}
          body={term ? 'Try a shorter search.' : 'Categories are created with your budgets.'}
        />
      ) : (
        <View role="list">
          {shown.map((o, i) => {
            const chosen = o.id === current;
            return (
              <Pressable
                key={o.id}
                role="listitem"
                onPress={() => onSelect(o)}
                accessibilityRole="button"
                accessibilityLabel={chosen ? `${o.label}, current category` : o.label}
                style={({ hovered }: any) => [styles.option, i > 0 && styles.optionRule, hovered && styles.optionHover]}
              >
                <Text style={[t.body, chosen && t.strong, { flex: 1 }]} numberOfLines={1}>
                  {o.label}
                </Text>
                {chosen ? <Text style={t.meta}>Current</Text> : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

/** The category of a row as a pill; money in is said in the positive tone as well as in words. */
export function CategoryPill({ label, income }: { label: string; income?: boolean }) {
  return (
    <View style={[styles.pill, income && { backgroundColor: web.posSoft }]}>
      <Text style={[styles.pillText, income && { color: web.pos }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** A label and its value on one line of a details list (the label column is 96px, as drawn). */
export function DetailLine({ label, children, first }: { label: string; children: React.ReactNode; first?: boolean }) {
  return (
    <View style={[styles.detail, !first && styles.optionRule]}>
      <Text style={[t.muted, styles.detailLabel]}>{label}</Text>
      <View style={styles.detailValue}>{typeof children === 'string' ? <Text style={[t.body, t.strong]}>{children}</Text> : children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 8, borderRadius: 8 },
  optionRule: { borderTopWidth: 1, borderTopColor: web.line },
  optionHover: { backgroundColor: web.surface2 },
  pill: { alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, backgroundColor: web.line },
  pillText: { color: web.text2, fontSize: 13, lineHeight: 18, fontWeight: '500' },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 8 },
  detailLabel: { width: 96, flexShrink: 0 },
  detailValue: { flex: 1, minWidth: 0 },
});
