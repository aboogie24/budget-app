// components/web/WebIntro.tsx
//
// The first page a signed-out visitor sees in a browser: what CoupleFlow is, what it does,
// and the two ways in (create an account, log in).
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { web } from '@/utils/webLayout';

type Props = { onRegister: () => void; onLogin: () => void };

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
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
  { title: 'Create your account', body: 'It takes an email address and a password.' },
  { title: 'Add your money', body: 'Link a bank account, or enter transactions by hand.' },
  { title: 'Invite your partner', body: 'Share a household when you are both ready.' },
];

// Sample figures for the preview panel. They are not anyone's data.
const SAMPLE_ROWS = [
  { name: 'Grocery store', category: 'Groceries', amount: '-$84.20' },
  { name: 'Paycheck', category: 'Income', amount: '+$3,200.00', positive: true },
  { name: 'Electric bill', category: 'Utilities', amount: '-$112.00' },
  { name: 'Coffee shop', category: 'Dining out', amount: '-$6.50' },
];
const SAMPLE_BARS = [
  [70, 55],
  [72, 64],
  [80, 50],
  [74, 78],
  [90, 58],
  [100, 61],
];

export default function WebIntro({ onRegister, onLogin }: Props) {
  const { width } = useWindowDimensions();
  const stacked = width < 1040;

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.page}>
      <View style={styles.topBar} accessibilityRole={'banner' as any}>
        <Text style={styles.brand} accessibilityRole="header">
          CoupleFlow
        </Text>
        <View style={styles.topActions}>
          <Pressable onPress={onLogin} accessibilityRole="link" style={({ hovered }: any) => [styles.ghost, hovered && styles.ghostHover]}>
            <Text style={styles.ghostText}>Log in</Text>
          </Pressable>
          <Pressable onPress={onRegister} accessibilityRole="link" style={({ hovered }: any) => [styles.primary, hovered && styles.primaryHover]}>
            <Text style={styles.primaryText}>Create account</Text>
          </Pressable>
        </View>
      </View>

      <View style={[styles.hero, stacked && styles.heroStacked]}>
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>Money management for couples</Text>
          <Text style={styles.headline} accessibilityRole="header">
            See all your money together, and decide what it does next.
          </Text>
          <Text style={styles.lead}>
            CoupleFlow brings your accounts, budgets, bills and goals into one ledger that you and your partner both
            keep up to date.
          </Text>
          <View style={styles.heroActions}>
            <Pressable onPress={onRegister} accessibilityRole="link" style={({ hovered }: any) => [styles.primary, styles.large, hovered && styles.primaryHover]}>
              <Text style={[styles.primaryText, styles.largeText]}>Create your account</Text>
            </Pressable>
            <Pressable onPress={onLogin} accessibilityRole="link" style={({ hovered }: any) => [styles.secondary, styles.large, hovered && styles.ghostHover]}>
              <Text style={[styles.ghostText, styles.largeText]}>Log in</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.preview} accessibilityLabel="Example of the overview page, with sample figures">
          <View style={styles.previewHeader}>
            <View>
              <Text style={styles.previewLabel}>Net worth</Text>
              <Text style={styles.previewHero}>$16,080.00</Text>
            </View>
            <Text style={styles.sampleTag}>Example</Text>
          </View>
          <View style={styles.previewTiles}>
            {[
              ['Income', '$6,400'],
              ['Spent', '$3,910'],
              ['Saved', '$2,490'],
            ].map(([label, value]) => (
              <View key={label} style={styles.previewTile}>
                <Text style={styles.previewLabel}>{label}</Text>
                <Text style={styles.previewTileValue}>{value}</Text>
              </View>
            ))}
          </View>
          <View style={styles.previewChart}>
            {SAMPLE_BARS.map(([income, spent], i) => (
              <View key={i} style={styles.previewBars}>
                <View style={[styles.previewBar, { height: `${income}%`, backgroundColor: web.positive }]} />
                <View style={[styles.previewBar, { height: `${spent}%`, backgroundColor: web.neutralBar }]} />
              </View>
            ))}
          </View>
          {SAMPLE_ROWS.map((r) => (
            <View key={r.name} style={styles.previewRow}>
              <Text style={styles.previewRowName}>{r.name}</Text>
              <Text style={styles.previewRowCategory}>{r.category}</Text>
              <Text style={[styles.previewRowAmount, r.positive && { color: web.positive }]}>{r.amount}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          What you can do
        </Text>
        <View style={styles.grid}>
          {FEATURES.map((f) => (
            <View key={f.title} style={[styles.feature, stacked && styles.featureStacked]}>
              <View style={styles.featureIcon}>
                <Ionicons name={f.icon} size={18} color={web.accent} />
              </View>
              <Text style={styles.featureTitle}>{f.title}</Text>
              <Text style={styles.featureBody}>{f.body}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          How it works
        </Text>
        <View style={[styles.steps, stacked && { flexDirection: 'column' }]}>
          {STEPS.map((s, i) => (
            <View key={s.title} style={styles.step}>
              <Text style={styles.stepNumber}>{i + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.featureTitle}>{s.title}</Text>
                <Text style={styles.featureBody}>{s.body}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View style={[styles.section, styles.trust]}>
        <Ionicons name="lock-closed-outline" size={20} color={web.positive} />
        <View style={{ flex: 1 }}>
          <Text style={styles.featureTitle}>CoupleFlow reads your accounts. It can't move your money.</Text>
          <Text style={styles.featureBody}>
            A linked bank account is read-only: balances and transactions come in, and nothing can be paid or
            transferred from here. CoupleFlow is a budgeting tool, not a bank.
          </Text>
        </View>
      </View>

      <View style={[styles.section, styles.closing]}>
        <Text style={styles.closingTitle} accessibilityRole="header">
          Start your shared ledger
        </Text>
        <View style={styles.heroActions}>
          <Pressable onPress={onRegister} accessibilityRole="link" style={({ hovered }: any) => [styles.primary, styles.large, hovered && styles.primaryHover]}>
            <Text style={[styles.primaryText, styles.largeText]}>Create your account</Text>
          </Pressable>
          <Pressable onPress={onLogin} accessibilityRole="link" style={({ hovered }: any) => [styles.secondary, styles.large, hovered && styles.ghostHover]}>
            <Text style={[styles.ghostText, styles.largeText]}>Log in</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  page: { width: '100%', maxWidth: 1120, alignSelf: 'center', paddingHorizontal: 28, paddingBottom: 64 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 18 },
  brand: { color: web.text, fontSize: 19, fontWeight: '600' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ghost: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8 },
  ghostHover: { backgroundColor: web.surfaceRaised },
  ghostText: { color: web.text, fontSize: 14, fontWeight: '500' },
  secondary: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, borderWidth: 1, borderColor: web.border },
  primary: { backgroundColor: web.accent, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 8 },
  primaryHover: { opacity: 0.9 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  large: { paddingHorizontal: 22, paddingVertical: 13 },
  largeText: { fontSize: 16 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 48, paddingTop: 48, paddingBottom: 56 },
  heroStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 32 },
  heroCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: web.accent, fontSize: 14, fontWeight: '500', marginBottom: 14 },
  headline: { color: web.text, fontSize: 44, lineHeight: 52, fontWeight: '600', letterSpacing: -0.5 },
  lead: { color: web.textMuted, fontSize: 18, lineHeight: 28, marginTop: 18, maxWidth: 520 },
  heroActions: { flexDirection: 'row', gap: 12, marginTop: 28, flexWrap: 'wrap' },
  preview: { flex: 1, minWidth: 0, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 14, padding: 22 },
  previewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  previewLabel: { color: web.textMuted, fontSize: 12 },
  previewHero: { color: web.text, fontSize: 30, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 2 },
  sampleTag: { color: web.textMuted, fontSize: 12, borderWidth: 1, borderColor: web.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  previewTiles: { flexDirection: 'row', gap: 10, marginTop: 16 },
  previewTile: { flex: 1, backgroundColor: web.surfaceRaised, borderRadius: 8, padding: 12 },
  previewTileValue: { color: web.text, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 2 },
  previewChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, height: 84, marginVertical: 18 },
  previewBars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: '100%' },
  previewBar: { flex: 1, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  previewRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: web.border, paddingVertical: 9 },
  previewRowName: { color: web.text, fontSize: 14, flex: 2 },
  previewRowCategory: { color: web.textMuted, fontSize: 13, flex: 1 },
  previewRowAmount: { color: web.text, fontSize: 14, fontVariant: ['tabular-nums'], width: 100, textAlign: 'right' },
  section: { paddingVertical: 36, borderTopWidth: 1, borderTopColor: web.border },
  sectionTitle: { color: web.text, fontSize: 24, fontWeight: '600', marginBottom: 22 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  feature: { width: '31.8%', backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 12, padding: 20 },
  featureStacked: { width: '48.5%' },
  featureIcon: { width: 34, height: 34, borderRadius: 8, backgroundColor: web.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  featureTitle: { color: web.text, fontSize: 16, fontWeight: '600' },
  featureBody: { color: web.textMuted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  steps: { flexDirection: 'row', gap: 16 },
  step: { flex: 1, flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  stepNumber: {
    color: web.accent,
    fontSize: 14,
    fontWeight: '600',
    width: 30,
    height: 30,
    lineHeight: 30,
    textAlign: 'center',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: web.border,
  },
  trust: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  closing: { alignItems: 'center', paddingTop: 48 },
  closingTitle: { color: web.text, fontSize: 28, fontWeight: '600' },
});
