// components/web/WebIntro.tsx
//
// The first page a signed-out visitor sees in a browser: what CoupleFlow is, what it does,
// and the two ways in (create an account, log in).
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DISPLAY_FONT, web } from '@/utils/webLayout';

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

      <View style={styles.hero}>
        <Text style={styles.eyebrow}>Money management for couples</Text>
        <Text style={[styles.headline, stacked && styles.headlineSmall]} accessibilityRole="header">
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

      <View style={[styles.preview, stacked && styles.previewStacked]} accessibilityLabel="Example of the overview page, with sample figures">
        <View style={[styles.previewColumn, stacked && styles.previewColumnStacked]}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewEyebrow}>Net worth</Text>
            <Text style={styles.sampleTag}>Example</Text>
          </View>
          <Text style={styles.previewHero}>$13,880.00</Text>
          <View style={styles.previewTiles}>
            {[
              ['Income', '$6,400'],
              ['Spent', '$3,910'],
              ['Saved', '$2,490'],
            ].map(([label, value]) => (
              <View key={label} style={styles.previewTile}>
                <Text style={styles.previewLabel}>{label}</Text>
                <Text style={[styles.previewTileValue, label === 'Saved' && { color: web.positive }]}>{value}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={[styles.previewColumn, styles.previewChart, stacked && styles.previewColumnStacked]}>
          {SAMPLE_BARS.map(([income, spent], i) => (
            <View key={i} style={styles.previewBars}>
              <View style={[styles.previewBar, { height: `${income}%`, backgroundColor: web.accent }]} />
              <View style={[styles.previewBar, { height: `${spent}%`, backgroundColor: web.neutralBar }]} />
            </View>
          ))}
        </View>
        <View style={[styles.previewColumn, { flex: 1.3 }, stacked && styles.previewColumnStacked]}>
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
                <Ionicons name={f.icon} size={20} color={web.accent} />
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
  page: { width: '100%', maxWidth: 1136, alignSelf: 'center', paddingHorizontal: 28, paddingBottom: 72 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 20 },
  brand: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 26, fontWeight: '500' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ghost: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 999 },
  ghostHover: { backgroundColor: web.surfaceRaised },
  ghostText: { color: web.text, fontSize: 15, fontWeight: '600' },
  secondary: { paddingHorizontal: 20, minHeight: 44, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: web.border, backgroundColor: web.surface },
  primary: { backgroundColor: web.accent, paddingHorizontal: 20, minHeight: 44, justifyContent: 'center', borderRadius: 999 },
  primaryHover: { opacity: 0.9 },
  primaryText: { color: web.onAccent, fontSize: 15, fontWeight: '600' },
  large: { paddingHorizontal: 26, minHeight: 48 },
  largeText: { fontSize: 15 },
  hero: { alignItems: 'center', paddingTop: 52, paddingBottom: 44, gap: 18 },
  eyebrow: { color: web.accent, fontSize: 12, fontWeight: '600', letterSpacing: 1.2, textTransform: 'uppercase' },
  headline: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 58, lineHeight: 63, fontWeight: '500', letterSpacing: -0.5, textAlign: 'center', maxWidth: 820 },
  headlineSmall: { fontSize: 44, lineHeight: 49 },
  lead: { color: web.textMuted, fontSize: 18, lineHeight: 27, textAlign: 'center', maxWidth: 600 },
  heroActions: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 8, flexWrap: 'wrap' },
  preview: { flexDirection: 'row', gap: 28, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 20, padding: 28 },
  previewStacked: { flexDirection: 'column' },
  previewColumn: { flex: 1, minWidth: 0 },
  // Stacked, each block takes its own height instead of sharing the card's.
  previewColumnStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  previewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  previewEyebrow: { color: web.textMuted, fontSize: 11, letterSpacing: 0.9, textTransform: 'uppercase' },
  previewLabel: { color: web.textMuted, fontSize: 12 },
  previewHero: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 42, lineHeight: 50, fontWeight: '500', fontVariant: ['tabular-nums'], marginTop: 4 },
  sampleTag: { color: web.textMuted, fontSize: 12, borderWidth: 1, borderColor: web.border, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  previewTiles: { flexDirection: 'row', gap: 10, marginTop: 14 },
  previewTile: { flex: 1, backgroundColor: web.bg, borderRadius: 12, padding: 12 },
  previewTileValue: { color: web.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 2 },
  previewChart: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, height: 150, borderBottomWidth: 1, borderBottomColor: web.border },
  previewBars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: '100%' },
  previewBar: { flex: 1, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: web.border, paddingVertical: 11 },
  previewRowName: { color: web.text, fontSize: 14, fontWeight: '500', flex: 2 },
  previewRowCategory: { color: web.textMuted, fontSize: 14, flex: 1 },
  previewRowAmount: { color: web.text, fontSize: 14, fontVariant: ['tabular-nums'], textAlign: 'right' },
  section: { paddingTop: 56 },
  sectionTitle: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 32, fontWeight: '500', marginBottom: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  feature: { width: '31.5%', backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, padding: 24 },
  featureStacked: { width: '48.2%' },
  featureIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: web.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  featureTitle: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 21, lineHeight: 26, fontWeight: '500' },
  featureBody: { color: web.textMuted, fontSize: 15, lineHeight: 22, marginTop: 6 },
  steps: { flexDirection: 'row', gap: 20 },
  step: { flex: 1, flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  stepNumber: {
    color: web.accent,
    fontSize: 14,
    fontWeight: '600',
    width: 34,
    height: 34,
    lineHeight: 34,
    textAlign: 'center',
    borderRadius: 17,
    backgroundColor: web.accentSoft,
  },
  trust: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', marginTop: 56, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, padding: 24, paddingTop: 24 },
  closing: { alignItems: 'center', paddingTop: 64 },
  closingTitle: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 36, fontWeight: '500' },
});
