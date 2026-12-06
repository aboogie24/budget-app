// components/web/WebBills.tsx
//
// The bills page of the wide-screen web layout: what the bills cost a month, and a table of them.
// A bill is added or changed in a form above the table.
import React, { useCallback, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { api } from '@/utils/apiClient';
import { web } from '@/utils/webLayout';
import { FREQUENCIES, dueLabel, frequencyLabel, monthlyBillTotal, parseDueDay } from './bills';
import { parseBudgetAmount } from './budgetRows';
import { formatMoney } from './format';
import { Button, CardState, Page, Tile, ui } from './ui';

type Bill = {
  id: string;
  name: string;
  amount_due: number;
  due_day: number;
  frequency: string;
  payee?: string | null;
  category_id?: string | null;
  debt_account_id?: string | null;
  is_autopay: boolean;
  is_shared: boolean;
  status?: string;
  category_name?: string;
};

type Form = { id: string | null; name: string; amount: string; dueDay: string; frequency: string; autopay: boolean };

const EMPTY: Form = { id: null, name: '', amount: '', dueDay: '', frequency: 'monthly', autopay: false };

export default function WebBills() {
  const [bills, setBills] = useState<Bill[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const userId = await api.getUserId();
      if (!userId) return;
      const data = await api.get<Bill[]>('/auth/bills', { user_id: userId });
      setBills(Array.isArray(data) ? data : []);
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

  const startEdit = (b: Bill) => {
    setFormError(null);
    setForm({ id: b.id, name: b.name, amount: String(b.amount_due), dueDay: String(b.due_day), frequency: b.frequency || 'monthly', autopay: !!b.is_autopay });
  };

  const save = async () => {
    if (!form || saving) return;
    const name = form.name.trim();
    const amount = parseBudgetAmount(form.amount);
    const dueDay = parseDueDay(form.dueDay);
    if (!name) return setFormError('Enter a name for the bill.');
    if (amount === null) return setFormError('Enter the amount, like 70.');
    if (dueDay === null) return setFormError('Enter the day it is due, from 1 to 31.');
    setSaving(true);
    setFormError(null);
    try {
      const userId = await api.getUserId();
      const existing = form.id ? bills?.find((b) => b.id === form.id) : undefined;
      const payload = {
        user_id: userId,
        name,
        amount_due: amount,
        due_day: dueDay,
        frequency: form.frequency,
        // Fields this form does not edit keep their values.
        payee: existing?.payee ?? null,
        category_id: existing?.category_id ?? null,
        debt_account_id: existing?.debt_account_id ?? null,
        is_autopay: form.autopay,
        is_shared: existing?.is_shared ?? false,
      };
      if (form.id) await api.put(`/auth/bills/${form.id}`, payload);
      else await api.post('/auth/bills', payload);
      setForm(null);
      await load();
    } catch {
      setFormError("Couldn't save the bill. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const remove = (b: Bill) => {
    Alert.alert('Delete bill', `Delete "${b.name}"? This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const userId = await api.getUserId();
            await api.delete(`/auth/bills/${b.id}`, { user_id: userId as string });
            await load();
          } catch {
            Alert.alert("Couldn't delete the bill", 'Try again.');
          }
        },
      },
    ]);
  };

  const now = new Date();
  const list = [...(bills || [])].sort((a, b) => a.due_day - b.due_day || a.name.localeCompare(b.name));
  const autopay = list.filter((b) => b.is_autopay).length;

  return (
    <Page
      title="Bills"
      subtitle="What comes due, and when"
      action={form ? undefined : <Button label="Add bill" kind="primary" onPress={() => { setFormError(null); setForm(EMPTY); }} />}
    >
      <View style={ui.tiles}>
        <Tile label="Bills a month, on average" value={formatMoney(monthlyBillTotal(list))} />
        <Tile label="Bills" value={String(list.length)} />
        <Tile label="On autopay" value={String(autopay)} />
      </View>

      {form ? (
        <View style={[ui.card, { paddingVertical: 18, gap: 14 }]}>
          <Text style={ui.h2}>{form.id ? 'Change bill' : 'Add bill'}</Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 2 }}>
              <Text style={ui.fieldLabel}>Name</Text>
              <TextInput value={form.name} onChangeText={(t) => setForm({ ...form, name: t })} placeholder="Internet" placeholderTextColor={web.textMuted} accessibilityLabel="Bill name" style={ui.field} autoFocus />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={ui.fieldLabel}>Amount</Text>
              <TextInput value={form.amount} onChangeText={(t) => setForm({ ...form, amount: t })} placeholder="70" placeholderTextColor={web.textMuted} inputMode="decimal" accessibilityLabel="Amount due" style={ui.field} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={ui.fieldLabel}>Due day</Text>
              <TextInput value={form.dueDay} onChangeText={(t) => setForm({ ...form, dueDay: t })} placeholder="15" placeholderTextColor={web.textMuted} inputMode="numeric" accessibilityLabel="Day the bill is due" onSubmitEditing={save} style={ui.field} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {FREQUENCIES.map((f) => (
              <Pressable
                key={f.value}
                onPress={() => setForm({ ...form, frequency: f.value })}
                accessibilityRole="radio"
                accessibilityState={{ checked: form.frequency === f.value }}
                style={[ui.secondary, { paddingVertical: 6 }, form.frequency === f.value && { borderColor: web.accent, backgroundColor: web.accentSoft }]}
              >
                <Text style={ui.secondaryText}>{f.label}</Text>
              </Pressable>
            ))}
            <Pressable
              onPress={() => setForm({ ...form, autopay: !form.autopay })}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: form.autopay }}
              style={[ui.secondary, { paddingVertical: 6, marginLeft: 12 }, form.autopay && { borderColor: web.accent, backgroundColor: web.accentSoft }]}
            >
              <Text style={ui.secondaryText}>{form.autopay ? 'Autopay on' : 'Autopay off'}</Text>
            </Pressable>
          </View>
          {formError ? <Text style={ui.error}>{formError}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={saving ? 'Saving…' : form.id ? 'Save changes' : 'Add bill'} kind="primary" onPress={save} disabled={saving} />
            <Button label="Cancel" onPress={() => setForm(null)} />
          </View>
        </View>
      ) : null}

      <View style={ui.card}>
        {failed && !bills ? (
          <CardState title="Couldn't load bills" body="Check your connection and try again." actionLabel="Try again" onAction={load} />
        ) : !bills ? (
          <CardState loading />
        ) : list.length === 0 ? (
          <CardState title="Add your first bill" body="Rent, internet, a phone plan: anything that comes due on a schedule." />
        ) : (
          <View accessibilityRole={'table' as any}>
            <View style={[ui.tr, ui.thead]}>
              <Text style={[ui.th, { flex: 2 }]}>Bill</Text>
              <Text style={[ui.th, { flex: 2 }]}>Due</Text>
              <Text style={[ui.th, { width: 100 }]}>Repeats</Text>
              <Text style={[ui.th, { width: 110 }, ui.num]}>Amount</Text>
              <Text style={[ui.th, { width: 110 }, ui.num]}> </Text>
            </View>
            {list.map((b) => {
              const due = dueLabel(b, now);
              const paid = b.status === 'paid';
              return (
                <View key={b.id} style={ui.tr}>
                  <View style={{ flex: 2, minWidth: 0 }}>
                    <Text style={ui.td} numberOfLines={1}>
                      {b.name}
                    </Text>
                    <Text style={ui.tag}>{[b.category_name, b.is_autopay ? 'Autopay' : null, b.is_shared ? 'Shared' : null].filter(Boolean).join(' · ') || ' '}</Text>
                  </View>
                  <View style={{ flex: 2 }}>
                    <Text style={[ui.td, due.soon && !paid && { color: '#e0a43a' }]}>{due.text}</Text>
                    {paid ? <Text style={[ui.tag, { color: web.positive }]}>Paid this period</Text> : null}
                  </View>
                  <Text style={[ui.td, ui.dim, { width: 100 }]}>{frequencyLabel(b.frequency)}</Text>
                  <Text style={[ui.td, ui.num, { width: 110 }]}>{formatMoney(b.amount_due || 0)}</Text>
                  <View style={{ width: 110, flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
                    <Pressable onPress={() => startEdit(b)} accessibilityRole="button" accessibilityLabel={`Change ${b.name}`}>
                      <Text style={ui.link}>Change</Text>
                    </Pressable>
                    <Pressable onPress={() => remove(b)} accessibilityRole="button" accessibilityLabel={`Delete ${b.name}`}>
                      <Text style={ui.dangerLink}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </Page>
  );
}
