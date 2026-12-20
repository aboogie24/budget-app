// components/web/budgetParts.tsx
//
// Pieces the web Budgets page and a budget's detail page share: the month bar with its "today"
// line, the box a budget amount is typed in, and the card that covers an overspent budget
// from another.
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { web } from '@/utils/webLayout';
import { daysIn, monthName, type Cover, type Month } from './budgetInsights';
import { parseBudgetAmount, type BudgetRow } from './budgetRows';
import { formatRound } from './format';
import { Button, Chip, H2, budgetTone, t, useNarrow } from './ui';

/** What is left of a budget, in words: "$32 left", "$48 over". */
export function leftText(row: BudgetRow): string {
  return row.remaining < 0 ? `${formatRound(-row.remaining)} over` : `${formatRound(row.remaining)} left`;
}

/** A budget bar's numbers as a sentence, for screen readers. */
export function barLabel(row: BudgetRow, todayPct: number | null): string {
  const today = todayPct != null ? `. Today is ${todayPct}% through the month` : '';
  return `${row.name}: ${formatRound(row.spent)} of ${formatRound(row.budgeted)} spent, ${row.pct}% used, ${leftText(row)}${today}`;
}

/**
 * The 12px bar of a month's or a budget's spending, with the days of the month beneath it and
 * a line at today. `label` says the numbers, since the bar says nothing to a screen reader.
 */
export function MonthBar({ pct, todayPct, month, now, label, tone }: { pct: number; todayPct: number | null; month: Month; now: Date; label: string; tone?: 'ok' | 'warn' | 'over' }) {
  const resolved = tone ?? budgetTone(pct);
  const fill = resolved === 'over' ? web.negFill : resolved === 'warn' ? web.warnFill : web.ink;
  const short = monthName(month, 'short');
  return (
    <View>
      <View role="img" aria-label={label} style={styles.bar}>
        <View style={[styles.barFill, { width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: fill }]} />
        {todayPct != null ? <View style={[styles.barToday, { left: `${Math.max(0, Math.min(100, todayPct))}%` }]} /> : null}
      </View>
      <View aria-hidden style={styles.barDays}>
        <Text style={t.meta}>{`${short} 1`}</Text>
        {todayPct != null ? <Text style={[t.meta, t.strong, { color: web.text }]}>{`Today, ${short} ${now.getDate()}`}</Text> : null}
        <Text style={t.meta}>{`${short} ${daysIn(month)}`}</Text>
      </View>
    </View>
  );
}

/**
 * The box a monthly budget is typed in. It saves when focus leaves it or on Enter, and Esc puts
 * the old amount back. `inline` is the table's version: a 2px accent border, focused as it
 * appears, and `onDone` is called when the edit ends either way.
 */
export function BudgetAmountInput({
  label,
  amount,
  onSave,
  onDone,
  inline,
  id,
}: {
  label: string;
  amount: number;
  onSave: (amount: number) => Promise<void>;
  onDone?: (saved: boolean) => void;
  inline?: boolean;
  id?: string;
}) {
  const narrow = useNarrow();
  const asText = amount > 0 ? String(amount) : '';
  const [draft, setDraft] = useState(asText);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  // Enter saves and then, as the box loses focus, blur asks to save again: one edit, one save.
  const busy = useRef(false);
  const ended = useRef(false);

  useEffect(() => {
    if (!focused && !busy.current) setDraft(asText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asText]);

  const commit = async () => {
    if (busy.current || ended.current) return;
    const text = draft.trim();
    const value = parseBudgetAmount(text);
    if (text === '' || value === amount) {
      setDraft(asText);
      setError(null);
      if (inline) ended.current = true;
      onDone?.(false);
      return;
    }
    if (value === null) {
      setError('Enter an amount, like 250.');
      return;
    }
    busy.current = true;
    setError(null);
    try {
      await onSave(value);
      if (inline) ended.current = true;
      onDone?.(true);
    } catch {
      setError('That did not save. Try again.');
    } finally {
      busy.current = false;
    }
  };

  const cancel = () => {
    setDraft(asText);
    setError(null);
    if (inline) {
      ended.current = true;
      onDone?.(false);
    } else {
      input.current?.blur();
    }
  };

  return (
    <View style={styles.amountWrap}>
      <TextInput
        ref={input}
        nativeID={id}
        value={draft}
        onChangeText={(text) => {
          setDraft(text);
          setError(null);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
        onSubmitEditing={commit}
        onKeyPress={(e) => {
          if (e.nativeEvent.key === 'Escape') cancel();
        }}
        autoFocus={inline}
        selectTextOnFocus
        inputMode="decimal"
        accessibilityLabel={label}
        aria-invalid={error ? true : undefined}
        style={[inline ? styles.amountInline : styles.amountField, !inline && focused && styles.amountFieldFocused, narrow && { fontSize: 16 }, t.num]}
      />
      {error ? (
        <Text role="alert" style={[t.micro, t.neg, t.right]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * "Shopping is $48 over": move that much from a budget with room, or raise the budget. Nothing
 * changes until a button is pressed. `tone="alert"` is the phone-width version on a red ground.
 */
export function CoverPanel({
  cover,
  onMove,
  onRaise,
  alert,
}: {
  cover: Cover;
  onMove: (from: BudgetRow, amount: number) => Promise<void>;
  onRaise: (amount: number) => Promise<void>;
  alert?: boolean;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState<'move' | 'raise' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { over, amount, sources } = cover;
  const source = sources.find((s) => s.key === chosen) || sources[0];
  const money = formatRound(amount);
  const raiseTo = over.budgeted + amount;

  const run = async (kind: 'move' | 'raise', action: () => Promise<void>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch {
      setError(kind === 'move' ? 'The move did not go through. Both budgets are as they were.' : 'That did not save. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 6 }}>
        <H2 style={alert ? { color: web.neg } : undefined}>{alert ? `${over.name} is ${money} over` : 'Cover the overspend'}</H2>
        <Text style={t.body2}>
          {alert ? '' : `${over.name} is ${money} over. `}
          {source ? `${source.name} has ${formatRound(source.remaining)} left.` : `No other budget has ${money} to spare.`}
        </Text>
      </View>

      {source ? (
        <View style={styles.move} accessibilityLabel={`Move ${money} from ${source.name} to ${over.name}`}>
          <Text style={[t.body, t.medium, styles.moveName]} numberOfLines={1}>
            {source.name}
          </Text>
          <Ionicons aria-hidden name="arrow-forward" size={18} color={web.text2} />
          <Text style={[t.body, t.medium, styles.moveName]} numberOfLines={1}>
            {over.name}
          </Text>
          <Text style={[t.body, t.medium, t.num, { marginLeft: 'auto' }]}>{money}</Text>
        </View>
      ) : null}

      {choosing && sources.length > 1 ? (
        <View role="group" aria-label="Budget to move from" style={styles.chips}>
          {sources.map((s) => (
            <Chip key={s.key} label={`${s.name} · ${formatRound(s.remaining)} left`} active={s.key === source?.key} onPress={() => setChosen(s.key)} />
          ))}
        </View>
      ) : null}

      <View style={styles.actions}>
        {source ? (
          <Button
            label={alert ? `Cover ${money} from ${source.name}` : `Move ${money}`}
            accessibilityLabel={`Move ${money} from ${source.name} to ${over.name}`}
            onPress={() => run('move', () => onMove(source, amount))}
            loading={busy === 'move'}
            disabled={busy === 'raise'}
            style={styles.action}
          />
        ) : null}
        {sources.length > 1 && !choosing ? <Button label={alert ? 'Choose' : 'Choose another source'} variant="secondary" onPress={() => setChoosing(true)} style={styles.action} /> : null}
        <Button
          label={`Raise ${over.name} to ${formatRound(raiseTo)}`}
          variant="secondary"
          onPress={() => run('raise', () => onRaise(raiseTo))}
          loading={busy === 'raise'}
          disabled={busy === 'move'}
          style={styles.action}
        />
      </View>

      {error ? (
        <Text role="alert" style={[t.meta, t.neg]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 12, borderRadius: 6, backgroundColor: web.line },
  barFill: { height: 12, borderRadius: 6, transitionProperty: 'width', transitionDuration: '300ms', transitionTimingFunction: 'ease-out' } as object,
  barToday: { position: 'absolute', top: -4, width: 2, height: 20, backgroundColor: web.text },
  barDays: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 8 },

  amountWrap: { alignItems: 'flex-end', gap: 2 },
  amountInline: { width: 96, minHeight: 36, paddingHorizontal: 10, borderWidth: 2, borderColor: web.accent, borderRadius: 8, backgroundColor: web.surface, color: web.text, fontSize: 14, textAlign: 'right', outlineStyle: 'none' } as unknown as TextStyle,
  amountField: { width: 112, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: web.borderStrong, borderRadius: 10, backgroundColor: web.surface, color: web.text, fontSize: 16, fontWeight: '600', textAlign: 'right' },
  amountFieldFocused: { borderColor: web.accent },

  move: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: web.bg, borderRadius: 10 },
  moveName: { flexShrink: 1, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { flexGrow: 1, flexBasis: 160, alignSelf: 'auto' },
});
