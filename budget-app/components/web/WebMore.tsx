// components/web/WebMore.tsx
//
// "More" in the phone-width web layout: the household, the scope switch, and the sections that
// do not fit in the tab bar (Bills, Accounts, Goals, Advisor, Settings).
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { getLinkedAccountStatus } from '@/utils/api';
import { web } from '@/utils/webLayout';
import { setWebScope, useWebScope } from '@/utils/webScope';
import { initials } from './format';
import { householdTitle, useHousehold } from './household';
import { Banner, Card, ListRow, Page, PageHeader, t, type IconName } from './ui';
import { ScopeSwitch } from './WebShell';

const SECTIONS: { label: string; detail: string; icon: IconName; href: Href }[] = [
  { label: 'Bills and calendar', detail: 'What is due and what is expected in', icon: 'calendar-outline', href: '/bills' },
  { label: 'Accounts', detail: 'Balances, net worth and bank links', icon: 'business-outline', href: '/accounts' },
  { label: 'Goals', detail: 'Savings, debts and your plan', icon: 'flag-outline', href: '/(tabs)/goals' },
  { label: 'Savings', detail: 'Add or change a savings goal', icon: 'wallet-outline', href: '/savings' },
  { label: 'Debts', detail: 'Add or change what you owe', icon: 'card-outline', href: '/debts' },
  { label: 'Plans', detail: 'Plans for your goals and budget', icon: 'map-outline', href: '/plans' },
  { label: 'Priorities', detail: 'What comes first', icon: 'list-outline', href: '/priorities' },
  { label: 'Payoff calculator', detail: 'How fast your debts could clear', icon: 'calculator-outline', href: '/payoff-calculator' },
  { label: 'Advisor', detail: 'Ask about your money', icon: 'chatbox-outline', href: '/(tabs)/ai-chat' },
  { label: 'Settings', detail: 'Profile, household, sharing and appearance', icon: 'options-outline', href: '/(tabs)/settings' },
];

export default function WebMore() {
  const router = useRouter();
  const household = useHousehold();
  const scope = useWebScope();
  const [bankErrors, setBankErrors] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      getLinkedAccountStatus()
        .then((accounts: any) => {
          if (!live) return;
          const broken = Array.isArray(accounts) ? accounts.filter((a) => a.item_status === 'error' || a.item_status === 'pending_expiration') : [];
          setBankErrors(broken.length);
        })
        .catch(() => {});
      return () => {
        live = false;
      };
    }, []),
  );

  return (
    <Page maxWidth={640}>
      <PageHeader title="More" />

      <Card>
        <View style={styles.who}>
          <View aria-hidden style={styles.avatar}>
            <Text style={styles.avatarText}>
              {household.isCouple ? household.members.slice(0, 2).map((m) => initials(m.full_name)[0]).join('') : initials(household.userName)}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[t.h2]} numberOfLines={1}>
              {householdTitle(household)}
            </Text>
            <Text style={t.meta}>{household.isCouple ? 'Shared household' : 'Personal'}</Text>
          </View>
        </View>
        {household.isCouple ? (
          <>
            <View style={{ marginTop: 14 }}>
              <ScopeSwitch value={scope} onChange={setWebScope} light />
            </View>
            <Text style={[t.meta, { marginTop: 8 }]}>Changes every screen. Just me shows only what you entered yourself.</Text>
          </>
        ) : null}
      </Card>

      {bankErrors > 0 ? (
        <Banner
          tone="warn"
          icon="alert-circle-outline"
          title={bankErrors === 1 ? 'A bank needs you to sign in again' : `${bankErrors} banks need you to sign in again`}
          body="Balances from it may be out of date."
          action="Reconnect"
          onAction={() => router.push('/linked-accounts')}
        />
      ) : null}

      <Card pad={0} style={{ overflow: 'hidden' }}>
        <View role="navigation" aria-label="More sections">
          {SECTIONS.map((s, i) => (
            <ListRow key={s.label} first={i === 0} onPress={() => router.push(s.href)} label={`${s.label}. ${s.detail}`} style={styles.row}>
              <View aria-hidden style={styles.rowIcon}>
                <Ionicons name={s.icon} size={19} color={web.linkStrong} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[t.body, t.strong, { fontSize: 15 }]}>{s.label}</Text>
                <Text style={t.meta}>{s.detail}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={web.muted} />
            </ListRow>
          ))}
        </View>
      </Card>
    </Page>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: web.ink, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: web.onInk, fontWeight: '700', fontSize: 14 },
  row: { minHeight: 64, paddingVertical: 10, paddingLeft: 16, paddingRight: 12, gap: 14 },
  rowIcon: { width: 38, height: 38, borderRadius: 11, backgroundColor: web.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
