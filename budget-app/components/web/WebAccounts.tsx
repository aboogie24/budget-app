// components/web/WebAccounts.tsx
//
// The accounts page of the wide-screen web layout: net worth, what is owned and owed,
// and every linked account's balance.
import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { fetchAccountBalances } from '@/utils/api';
import { isDebtAccount, netWorth } from '@/utils/ledger';
import { web } from '@/utils/webLayout';
import { formatDay, formatMoney } from './format';
import { Button, CardState, Page, Tile, ui } from './ui';

type Account = {
  id: string;
  name: string;
  official_name?: string;
  type: string;
  subtype?: string;
  current_balance: number;
  institution_name?: string;
  mask?: string;
  updated_at?: string;
};

const TYPE_LABEL: Record<string, string> = {
  depository: 'Cash',
  investment: 'Investments',
  credit: 'Credit cards',
  loan: 'Loans',
};
const TYPE_ORDER = ['depository', 'investment', 'credit', 'loan'];

export default function WebAccounts() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setAccounts((await fetchAccountBalances()) as Account[]);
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

  const list = accounts || [];
  const owned = list.filter((a) => !isDebtAccount(a)).reduce((s, a) => s + (a.current_balance || 0), 0);
  const owed = list.filter(isDebtAccount).reduce((s, a) => s + (a.current_balance || 0), 0);
  const types = [...new Set(list.map((a) => a.type))].sort(
    (a, b) => (TYPE_ORDER.indexOf(a) + 1 || 99) - (TYPE_ORDER.indexOf(b) + 1 || 99),
  );

  return (
    <Page
      title="Accounts"
      subtitle="Balances from your linked accounts"
      action={
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Manage links" onPress={() => router.push('/linked-accounts')} />
          <Button label="Link an account" kind="primary" onPress={() => router.push('/link-account')} />
        </View>
      }
    >
      <View style={ui.tiles}>
        <Tile label="Net worth" value={formatMoney(netWorth(list))} />
        <Tile label="Owned" value={formatMoney(owned)} />
        <Tile label="Owed" value={formatMoney(owed)} color={owed > 0 ? web.negative : undefined} />
      </View>

      {failed && !accounts ? (
        <View style={ui.card}>
          <CardState title="Couldn't load accounts" body="Check your connection and try again." actionLabel="Try again" onAction={load} />
        </View>
      ) : !accounts ? (
        <View style={ui.card}>
          <CardState loading />
        </View>
      ) : list.length === 0 ? (
        <View style={ui.card}>
          <CardState
            title="Link your first account"
            body="Balances and transactions come in on their own once a bank is linked. The link is read-only."
            actionLabel="Link an account"
            onAction={() => router.push('/link-account')}
          />
        </View>
      ) : (
        types.map((type) => {
          const group = list.filter((a) => a.type === type);
          const debt = type === 'credit' || type === 'loan';
          const total = group.reduce((s, a) => s + (a.current_balance || 0), 0);
          return (
            <View key={type} style={ui.card} accessibilityRole={'table' as any}>
              <View style={ui.cardHeader}>
                <Text style={ui.h2}>{TYPE_LABEL[type] || 'Other'}</Text>
                <Text style={[ui.td, ui.num, debt && { color: web.negative }]}>{formatMoney(debt ? -total : total)}</Text>
              </View>
              {group.map((a) => (
                <View key={a.id} style={ui.tr}>
                  <View style={{ flex: 2, minWidth: 0 }}>
                    <Text style={ui.td} numberOfLines={1}>
                      {a.name}
                      {a.mask ? ` ··${a.mask}` : ''}
                    </Text>
                    <Text style={ui.tag}>{[a.institution_name, a.subtype].filter(Boolean).join(' · ') || ' '}</Text>
                  </View>
                  <Text style={[ui.td, ui.dim, { width: 160 }]}>{a.updated_at ? `Updated ${formatDay(a.updated_at)}` : ''}</Text>
                  <Text style={[ui.td, ui.num, { width: 140 }, debt && { color: web.negative }]}>
                    {formatMoney(debt ? -(a.current_balance || 0) : a.current_balance || 0)}
                  </Text>
                </View>
              ))}
            </View>
          );
        })
      )}
    </Page>
  );
}
