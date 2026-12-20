// components/web/WebIntro.tsx
//
// The first page a signed-out visitor sees in a browser, at every width: the one number
// CoupleFlow leads with (what is left to spend), what else it does, and the ways in
// (create an account, sign in, join a partner).
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { side, web } from '@/utils/webLayout';
import { BrandLockup, LeftToSpendSample } from './WebAuth';
import { Button, Card, Columns, H1, H2, Mark, Page, TextLink, col, t, useNarrow, type IconName } from './ui';

type Props = { onRegister: () => void; onLogin: () => void; onJoin?: () => void };

const FEATURES: { icon: IconName; title: string; body: string }[] = [
  {
    icon: 'people-outline',
    title: 'One picture for two people',
    body: 'Invite your partner to a shared household. Each of you chooses what the other sees.',
  },
  {
    icon: 'business-outline',
    title: 'Your accounts in one place',
    body: 'Link your bank and transactions arrive on their own, sorted into categories.',
  },
  {
    icon: 'pie-chart-outline',
    title: 'Budgets you can keep',
    body: 'Set a monthly amount for each category and see what is left before you spend it.',
  },
  {
    icon: 'receipt-outline',
    title: 'Bills before they are due',
    body: 'Recurring bills sit on a calendar, with a reminder ahead of each one.',
  },
  {
    icon: 'flag-outline',
    title: 'Goals with a finish line',
    body: 'Save toward a trip or a deposit together, and pay debts down with a plan.',
  },
  {
    icon: 'sparkles-outline',
    title: 'An advisor that knows your numbers',
    body: 'Ask where the money went last month and get an answer from your own ledger.',
  },
];

const STEPS = [
  { title: 'Create your account', body: 'It takes your name, an email address and a password.' },
  { title: 'Add your money', body: 'Link a bank account, or enter transactions by hand.' },
  { title: 'Invite your partner', body: 'Share a household when you are both ready.' },
];

export default function WebIntro({ onRegister, onLogin, onJoin }: Props) {
  const narrow = useNarrow();

  return (
    <Page maxWidth={1136} gap={narrow ? 32 : 56}>
      <View role="banner" style={styles.topBar}>
        <BrandLockup />
        <View style={styles.topActions}>
          <Button label="Sign in" variant="text" onPress={onLogin} />
          {/* Under 900px the hero's own button is a thumb away; one in the bar is enough to crowd it. */}
          {narrow ? null : <Button label="Create account" onPress={onRegister} />}
        </View>
      </View>

      <Columns gap={narrow ? 24 : 40} style={{ alignItems: 'center' }}>
        <View style={[col(1, 420), { gap: 16 }]}>
          <Text style={[t.label, { color: web.link }]}>Money for couples</Text>
          <H1 style={narrow ? styles.headlineNarrow : styles.headline}>One clear number for two people{'’'}s money.</H1>
          <Text style={styles.lead}>
            See what is left to spend after bills and goals, together or on your own. Accounts, budgets, bills and goals sit behind that one number.
          </Text>
          <View style={styles.actions}>
            <Button label="Create your account" onPress={onRegister} block={narrow} />
            <Button label="Sign in" variant="secondary" onPress={onLogin} block={narrow} />
          </View>
          {onJoin ? (
            <View style={styles.joinLink}>
              <TextLink label="Your partner invited you? Join their household" onPress={onJoin} />
            </View>
          ) : null}
        </View>

        {/* The same dark navy as the sidebar and the sign-in panel, in both schemes. */}
        <View style={[col(1, 340), styles.heroPanel, narrow && styles.heroPanelNarrow]}>
          <LeftToSpendSample />
          <Text style={styles.heroPanelNote}>
            Left to spend is income, less what is spent, less bills still due, less what goes to goals. It is the first thing on your overview.
          </Text>
        </View>
      </Columns>

      <View style={styles.section}>
        <H2 style={styles.sectionTitle}>What you can do</H2>
        <Columns>
          {FEATURES.map((f) => (
            <Card key={f.title} style={[col(1, 300), { gap: 6 }]}>
              <Mark tone="accent" icon={f.icon} />
              <Text style={[t.h2, { marginTop: 8 }]}>{f.title}</Text>
              <Text style={t.body2}>{f.body}</Text>
            </Card>
          ))}
        </Columns>
      </View>

      <View style={styles.section}>
        <H2 style={styles.sectionTitle}>How it works</H2>
        <Columns>
          {STEPS.map((s, i) => (
            <View key={s.title} style={[col(1, 260), styles.step]}>
              <Text aria-hidden style={styles.stepNumber}>
                {i + 1}
              </Text>
              <View style={styles.stepText}>
                <Text style={t.h2}>{s.title}</Text>
                <Text style={t.body2}>{s.body}</Text>
              </View>
            </View>
          ))}
        </Columns>
      </View>

      <Card style={styles.trust}>
        <Mark tone="pos" icon="lock-closed-outline" />
        <View style={styles.stepText}>
          <H2>CoupleFlow reads your accounts. It cannot move your money.</H2>
          <Text style={t.body2}>
            A linked bank account is read-only: balances and transactions come in, and nothing can be paid or transferred from here. CoupleFlow is a budgeting
            tool, not a bank.
          </Text>
        </View>
      </Card>

      <View style={styles.closing}>
        <H2 style={styles.sectionTitle}>Start with your own number</H2>
        <View style={[styles.actions, { justifyContent: 'center' }]}>
          <Button label="Create your account" onPress={onRegister} block={narrow} />
          <Button label="Sign in" variant="secondary" onPress={onLogin} block={narrow} />
        </View>
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headline: { fontSize: 46, lineHeight: 52, letterSpacing: -0.6 },
  headlineNarrow: { fontSize: 32, lineHeight: 38, letterSpacing: -0.3 },
  lead: { color: web.text2, fontSize: 17, lineHeight: 26, maxWidth: 520 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 8 },
  joinLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  heroPanel: { backgroundColor: side.bg, borderRadius: 20, padding: 28, gap: 16 },
  heroPanelNarrow: { borderRadius: 16, padding: 16 },
  heroPanelNote: { color: side.muted, fontSize: 13, lineHeight: 19 },
  section: { gap: 16 },
  sectionTitle: { fontSize: 22, lineHeight: 28 },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  stepNumber: { width: 32, height: 32, lineHeight: 32, borderRadius: 16, textAlign: 'center', backgroundColor: web.accentSoft, color: web.link, fontSize: 14, fontWeight: '700' },
  stepText: { flex: 1, minWidth: 0, gap: 4 },
  trust: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  closing: { alignItems: 'center', gap: 16, paddingTop: 8 },
});
