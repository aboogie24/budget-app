// components/web/SavingsGoalDialog.tsx
//
// The web form for a savings goal: a centred dialog (a bottom sheet at phone width) in place of
// the phone's full-width sheet. The screen that opens it keeps the values and does the saving.
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatRound } from './format';
import { DateInput, Select } from './txControls';
import { Button, Field, Input, Sheet, col, t } from './ui';

/** The select's value for a goal whose saved amount is typed in, not read from an account. */
const BY_HAND = 'by-hand';

export type GoalAccount = { id: string; name?: string | null; institution_name?: string | null; current_balance?: number | null };

/** "USAA Savings · Example Bank · $3,051" for the account dropdown. */
export function accountLabel(a: GoalAccount): string {
  return [a.name || 'Account', a.institution_name, formatRound(a.current_balance || 0)].filter(Boolean).join(' · ');
}

type Props = {
  editing: boolean;
  name: string;
  onName: (v: string) => void;
  nameError: string | null;
  onNameBlur: () => void;
  target: string;
  onTarget: (v: string) => void;
  targetError: string | null;
  onTargetBlur: () => void;
  /** "YYYY-MM-DD", or "" for no date. */
  date: string;
  onDate: (v: string) => void;
  accounts: GoalAccount[];
  linkedId: string | null;
  onLinked: (id: string | null) => void;
  current: string;
  onCurrent: (v: string) => void;
  priority: string;
  onPriority: (v: string) => void;
  saving: boolean;
  saveError: string | null;
  onSave: () => void;
  onClose: () => void;
};

export default function SavingsGoalDialog(p: Props) {
  const byHand = p.linkedId == null;
  return (
    <Sheet title={p.editing ? 'Edit savings goal' : 'New savings goal'} onClose={p.onClose} width={560}>
      <Field label="Name" error={p.nameError}>
        <Input label="Name" value={p.name} onChangeText={p.onName} onBlur={p.onNameBlur} placeholder="Emergency fund" invalid={!!p.nameError} autoFocus />
      </Field>

      <View style={styles.pair}>
        <Field label="Target amount" error={p.targetError} style={col(1, 200)}>
          <Input label="Target amount, in dollars" value={p.target} onChangeText={p.onTarget} onBlur={p.onTargetBlur} inputMode="decimal" placeholder="3000" invalid={!!p.targetError} />
        </Field>
        <Field label="Target date (optional)" style={col(1, 200)}>
          <DateInput label="Target date" value={p.date} onChange={p.onDate} />
        </Field>
      </View>

      {p.accounts.length > 0 ? (
        <Field
          label="Where the money is kept"
          hint={byHand ? 'You enter what is saved yourself.' : "Progress follows this account's balance, so there is nothing to update by hand."}
        >
          <Select
            label="Where the money is kept"
            value={p.linkedId ?? BY_HAND}
            onChange={(v) => p.onLinked(v === BY_HAND ? null : v)}
            options={[{ value: BY_HAND, label: 'Track by hand' }, ...p.accounts.map((a) => ({ value: a.id, label: accountLabel(a) }))]}
          />
        </Field>
      ) : null}

      <View style={styles.pair}>
        {byHand ? (
          <Field label="Saved so far (optional)" style={col(1, 200)}>
            <Input label="Saved so far, in dollars" value={p.current} onChangeText={p.onCurrent} inputMode="decimal" placeholder="0" />
          </Field>
        ) : null}
        <Field label="Priority (optional)" hint="1 is the highest." style={col(1, 200)}>
          <Input label="Priority" value={p.priority} onChangeText={p.onPriority} inputMode="numeric" placeholder="1" />
        </Field>
      </View>

      {p.saveError ? (
        <Text role="alert" style={[t.meta, t.neg]}>
          {p.saveError}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button label="Cancel" variant="secondary" onPress={p.onClose} />
        <Button label={p.editing ? 'Save changes' : 'Create goal'} onPress={p.onSave} loading={p.saving} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
});
