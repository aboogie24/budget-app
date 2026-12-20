// components/web/WebBillSheet.tsx
//
// The form for adding or changing a bill on the web "Bills and calendar" page. It sends the
// same fields to the same endpoints as the form of the phone Bills screen.
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { api } from '@/utils/apiClient';
import { billErrors, parseAmount, type Bill } from './billsModel';
import { formatRound } from './format';
import { Button, Chip, Field, InlineError, Input, Sheet, Toggle, t } from './ui';

export type BillCategory = { id: string; name: string; type?: string };
export type BillDebt = { id: string; name: string; balance?: number };

const FREQUENCIES = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

export default function WebBillSheet({
  bill,
  categories,
  debts,
  canShare,
  hasHousehold,
  onClose,
  onDone,
}: {
  /** The bill being changed; null to add one. */
  bill: Bill | null;
  categories: BillCategory[];
  debts: BillDebt[];
  /** A couple: show the sharing switch. */
  canShare: boolean;
  hasHousehold: boolean;
  /** Must keep its identity between renders: the sheet re-traps focus when it changes. */
  onClose: () => void;
  /** Called after a save or delete, with a sentence saying what happened. */
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? String(bill.amount_due) : '');
  const [dueDay, setDueDay] = useState(bill ? String(bill.due_day) : '');
  const [frequency, setFrequency] = useState(bill?.frequency || 'monthly');
  const [payee, setPayee] = useState(bill?.payee ?? '');
  const [categoryId, setCategoryId] = useState(bill?.category_id ?? '');
  const [debtId, setDebtId] = useState(bill?.debt_account_id ?? '');
  const [autopay, setAutopay] = useState(!!bill?.is_autopay);
  // The server refuses a shared bill from someone with no household, so that starts private.
  const [shared, setShared] = useState(bill ? !!bill.is_shared : hasHousehold);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errors = billErrors({ name, amount, dueDay });
  const shown = tried ? errors : {};
  const expenseCategories = categories.filter((c) => (c.type || 'expense').toLowerCase() !== 'income');

  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      const userId = await api.getUserId();
      if (!userId) throw new Error('no session');
      const payload = {
        user_id: userId,
        name: name.trim(),
        amount_due: parseAmount(amount),
        due_day: Number(dueDay),
        frequency,
        payee: payee.trim() || null,
        category_id: categoryId || null,
        debt_account_id: debtId || null,
        is_autopay: autopay,
        is_shared: shared,
      };
      if (bill) await api.put(`/auth/bills/${bill.id}`, payload);
      else await api.post('/auth/bills', payload);
      onDone(bill ? `${payload.name} was updated.` : `${payload.name} was added.`);
    } catch {
      setError("Couldn't save the bill. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!bill || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      const userId = await api.getUserId();
      if (!userId) throw new Error('no session');
      await api.delete(`/auth/bills/${bill.id}`, { user_id: userId });
      onDone(`${bill.name} was deleted.`);
    } catch {
      setError("Couldn't delete the bill. Try again.");
      setDeleting(false);
    }
  };

  return (
    <Sheet title={bill ? 'Edit bill' : 'Add bill'} onClose={onClose}>
      <Field label="Name" error={shown.name}>
        <Input label="Name" value={name} onChangeText={setName} placeholder="Rent, internet, car loan" invalid={!!shown.name} maxLength={60} />
      </Field>

      <View style={styles.pair}>
        <Field label="Amount" error={shown.amount} hint="Your best estimate if it changes each time." style={styles.half}>
          <Input label="Amount in dollars" value={amount} onChangeText={setAmount} placeholder="0.00" inputMode="decimal" invalid={!!shown.amount} />
        </Field>
        <Field label="Due day" error={shown.dueDay} hint="Day of the month, 1 to 31." style={styles.half}>
          <Input label="Due day of the month" value={dueDay} onChangeText={setDueDay} placeholder="15" inputMode="numeric" invalid={!!shown.dueDay} maxLength={2} />
        </Field>
      </View>

      <Field label="How often">
        <View role="group" aria-label="How often" style={styles.chips}>
          {FREQUENCIES.map((f) => (
            <Chip key={f.value} label={f.label} active={frequency === f.value} onPress={() => setFrequency(f.value)} />
          ))}
        </View>
      </Field>

      <Field label="Paid to (optional)">
        <Input label="Paid to" value={payee} onChangeText={setPayee} placeholder="Landlord, the power company" maxLength={60} />
      </Field>

      {expenseCategories.length > 0 ? (
        <Field label="Category (optional)" hint="The payment is filed under this category when the bill is marked paid.">
          <View role="group" aria-label="Category" style={styles.chips}>
            <Chip label="None" active={!categoryId} onPress={() => setCategoryId('')} />
            {expenseCategories.map((c) => (
              <Chip key={c.id} label={c.name} active={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
            ))}
          </View>
        </Field>
      ) : null}

      {debts.length > 0 ? (
        <Field label="Pays down a debt (optional)">
          <View role="group" aria-label="Debt this bill pays down" style={styles.chips}>
            <Chip label="None" active={!debtId} onPress={() => setDebtId('')} />
            {debts.map((d) => (
              <Chip key={d.id} label={d.balance != null ? `${d.name} (${formatRound(d.balance)})` : d.name} active={debtId === d.id} onPress={() => setDebtId(d.id)} />
            ))}
          </View>
        </Field>
      ) : null}

      <View>
        <Toggle checked={autopay} onChange={setAutopay} label="Autopay" detail="Shows as Autopay on. It stays an estimate until the payment posts." />
        {canShare ? (
          <Toggle
            checked={shared}
            onChange={setShared}
            label="Share with your partner"
            detail={shared ? 'Both of you see this bill.' : 'Only you see this bill.'}
          />
        ) : null}
      </View>

      {error ? <InlineError message={error} /> : null}

      <Button label={bill ? 'Save changes' : 'Add bill'} onPress={save} loading={saving} block />

      {bill ? (
        confirmDelete ? (
          <View role="group" aria-label="Confirm delete" style={styles.confirm}>
            <Text style={[t.body, { flex: 1, minWidth: 160 }]}>Delete {bill.name}? This cannot be undone.</Text>
            <Button label="Delete bill" variant="destructive" onPress={remove} loading={deleting} small />
            <Button label="Keep it" variant="secondary" onPress={() => setConfirmDelete(false)} small />
          </View>
        ) : (
          <Button label="Delete bill" variant="destructive" onPress={() => setConfirmDelete(true)} block />
        )
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  half: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  confirm: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
});
