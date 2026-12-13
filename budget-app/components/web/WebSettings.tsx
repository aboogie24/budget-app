// components/web/WebSettings.tsx
//
// The settings page of the wide-screen web layout: a list of sections on the left and the chosen
// section on the right. Simple settings are changed in place; the larger areas (categories,
// bank links, the household) open their own pages.
//
// The data and the actions come from the settings screen, which also renders the phone layout.
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import AccountForms from '@/components/AccountForms';
import { CURRENCIES } from '@/utils/currency';
import { DISPLAY_FONT, web } from '@/utils/webLayout';

type IconName = keyof typeof Ionicons.glyphMap;

export type WebSettingsProps = {
  loading: boolean;
  userName: string;
  userEmail: string;
  planLabel: string;
  plus: boolean;
  householdName?: string;
  partnerEmail?: string;
  hasHousehold: boolean;
  householdError: boolean;
  onRetryHousehold: () => void;
  pendingInviteCount: number;
  sharingSummary: string;
  linkedAccountErrors: number;
  accountsError: boolean;
  currencyCode: string;
  onCurrencyChange: (code: string) => void;
  onLogout: () => void;
  onProfileSaved: (profile: { full_name: string; email: string }) => void;
  onAccountDeleted: () => void | Promise<void>;
};

const SECTIONS = [
  { key: 'account', label: 'Account', icon: 'person-outline' },
  { key: 'plan', label: 'Plan', icon: 'diamond-outline' },
  { key: 'household', label: 'Household', icon: 'people-outline' },
  { key: 'banks', label: 'Banks', icon: 'link-outline' },
  { key: 'budgeting', label: 'Budgeting', icon: 'pie-chart-outline' },
  { key: 'preferences', label: 'Preferences', icon: 'options-outline' },
] as const satisfies readonly { key: string; label: string; icon: IconName }[];

type SectionKey = (typeof SECTIONS)[number]['key'];

/** A row that opens another page. */
function LinkRow({
  icon,
  title,
  detail,
  value,
  tone,
  href,
  first,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  value?: string;
  tone?: 'default' | 'accent' | 'negative';
  href: Href;
  first?: boolean;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="link"
      accessibilityLabel={[title, detail, value].filter(Boolean).join(', ')}
      style={({ hovered }: any) => [styles.row, !first && styles.rowDivider, hovered && styles.rowHover]}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={icon} size={17} color={web.accent} />
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      {value ? (
        <Text
          style={[styles.rowValue, tone === 'accent' && styles.valueAccent, tone === 'negative' && styles.valueNegative]}
          numberOfLines={1}
        >
          {value}
        </Text>
      ) : null}
      <Ionicons name="chevron-forward" size={15} color={web.textMuted} />
    </Pressable>
  );
}

function Panel({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <View style={styles.panel}>
      <Text style={styles.h2} accessibilityRole="header">
        {title}
      </Text>
      {intro ? <Text style={styles.intro}>{intro}</Text> : null}
      <View style={styles.panelBody}>{children}</View>
    </View>
  );
}

export default function WebSettings(props: WebSettingsProps) {
  const router = useRouter();
  const [section, setSection] = useState<SectionKey>('account');

  const account = (
    <Panel title="Account">
      <View style={[styles.card, styles.profile]}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{props.userName.charAt(0).toUpperCase() || 'A'}</Text>
        </View>
        <View style={styles.rowText}>
          <Text style={styles.profileName}>{props.loading ? ' ' : props.userName || 'Your name'}</Text>
          <Text style={styles.rowDetail}>{props.userEmail}</Text>
        </View>
        <View style={styles.planPill}>
          <Text style={styles.planPillText}>{props.planLabel}</Text>
        </View>
      </View>
      <AccountForms onProfileSaved={props.onProfileSaved} onDeleted={props.onAccountDeleted} />
      <View style={styles.card}>
        <View style={styles.actionRow}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Log out</Text>
            <Text style={styles.rowDetail}>Ends your session in this browser.</Text>
          </View>
          <Pressable
            onPress={props.onLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out"
            style={({ hovered }: any) => [styles.dangerButton, hovered && styles.dangerButtonHover]}
          >
            <Ionicons name="log-out-outline" size={15} color={web.negative} />
            <Text style={styles.dangerButtonText}>Log out</Text>
          </Pressable>
        </View>
      </View>
    </Panel>
  );

  const plan = (
    <Panel title="Plan">
      <View style={styles.card}>
        <View style={styles.actionRow}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{props.plus ? 'Plus · Household' : 'Free'}</Text>
            <Text style={styles.rowDetail}>
              {props.plus
                ? 'Covers you and your partner.'
                : 'Shared budgets, bills and goals are free. Plus adds the full advisor and more bank links.'}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/paywall')}
            accessibilityRole="link"
            style={({ hovered }: any) => [styles.button, hovered && styles.buttonHover]}
          >
            <Text style={styles.buttonText}>{props.plus ? 'View plan' : 'See Plus'}</Text>
          </Pressable>
        </View>
      </View>
    </Panel>
  );

  const household = (
    <Panel title="Household" intro="Who you share CoupleFlow with, and what they can see.">
      {props.householdError ? (
        <View style={styles.card}>
          <View style={styles.actionRow}>
            <Text style={[styles.rowTitle, styles.rowText]}>Couldn’t load your household.</Text>
            <Pressable
              onPress={props.onRetryHousehold}
              accessibilityRole="button"
              style={({ hovered }: any) => [styles.button, hovered && styles.buttonHover]}
            >
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        </View>
      ) : !props.hasHousehold && !props.loading ? (
        <View style={styles.card}>
          <View style={styles.actionRow}>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Set up your household</Text>
              <Text style={styles.rowDetail}>
                Invite your partner to share budgets, bills and goals, or keep using CoupleFlow solo.
              </Text>
            </View>
            <Pressable
              onPress={() => router.push('/household-setup')}
              accessibilityRole="link"
              style={({ hovered }: any) => [styles.primaryButton, hovered && styles.primaryButtonHover]}
            >
              <Text style={styles.primaryButtonText}>Set up household</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <LinkRow
            first
            icon="home-outline"
            title={props.householdName || 'Household'}
            detail={props.partnerEmail ? `With ${props.partnerEmail}` : 'Members and invitations'}
            href="/household-setup"
          />
          <LinkRow
            icon="share-social-outline"
            title="Sharing preferences"
            detail="What your partner sees"
            value={props.sharingSummary}
            href="/sharing-preferences"
          />
        </View>
      )}
      <View style={styles.card}>
        <LinkRow
          first
          icon="mail-unread-outline"
          title="Invitations for you"
          detail="Households you’ve been invited to"
          value={props.pendingInviteCount > 0 ? `${props.pendingInviteCount} new` : 'None'}
          tone={props.pendingInviteCount > 0 ? 'accent' : 'default'}
          href="/pending-invites"
        />
      </View>
    </Panel>
  );

  const banks = (
    <Panel title="Banks" intro="The bank connections that bring in balances and transactions.">
      <View style={styles.card}>
        <LinkRow
          first
          icon="link-outline"
          title="Linked accounts"
          detail="Connections and sync status"
          value={
            props.accountsError
              ? 'Couldn’t load'
              : props.linkedAccountErrors > 0
                ? `${props.linkedAccountErrors} need${props.linkedAccountErrors === 1 ? 's' : ''} attention`
                : undefined
          }
          tone={props.accountsError || props.linkedAccountErrors > 0 ? 'negative' : 'default'}
          href="/linked-accounts"
        />
      </View>
    </Panel>
  );

  const budgeting = (
    <Panel title="Budgeting" intro="How spending is grouped, limited and sorted.">
      <View style={styles.card}>
        <LinkRow first icon="pie-chart-outline" title="Budget settings" detail="Limits and rollovers" href="/settings/budget-settings" />
        <LinkRow icon="pricetags-outline" title="Categories" detail="The category list and icons" href="/settings/categories" />
        <LinkRow icon="git-branch-outline" title="Category rules" detail="Sort transactions automatically" href="/settings/category-rules" />
        <LinkRow icon="sparkles-outline" title="Advisor memory" detail="What your advisor remembers" href="/settings/advisor-memory" />
      </View>
      <View style={styles.card}>
        <LinkRow first icon="home-outline" title="Properties" detail="Home values and equity" href="/properties" />
      </View>
    </Panel>
  );

  const preferences = (
    <Panel title="Preferences">
      <View style={styles.card}>
        <View style={styles.actionRow}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} nativeID="settings-currency-label">
              Default currency
            </Text>
            <Text style={styles.rowDetail}>Used for new transactions.</Text>
          </View>
          {/* This component is only rendered in a browser, so a real <select> is available. */}
          {React.createElement(
            'select',
            {
              value: props.currencyCode,
              'aria-labelledby': 'settings-currency-label',
              onChange: (e: { target: { value: string } }) => props.onCurrencyChange(e.target.value),
              style: selectStyle,
            },
            CURRENCIES.map((c) =>
              React.createElement('option', { key: c.code, value: c.code }, `${c.code} · ${c.name}`),
            ),
          )}
        </View>
      </View>
    </Panel>
  );

  const panels: Record<SectionKey, React.ReactNode> = { account, plan, household, banks, budgeting, preferences };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
      <Text style={styles.h1} accessibilityRole="header">
        Settings
      </Text>
      <View style={styles.columns}>
        <View style={styles.sections} accessibilityRole={'tablist' as any}>
          {SECTIONS.map((s) => {
            const active = s.key === section;
            const flagged =
              (s.key === 'household' && props.pendingInviteCount > 0) ||
              (s.key === 'banks' && props.linkedAccountErrors > 0);
            return (
              <Pressable
                key={s.key}
                onPress={() => setSection(s.key)}
                accessibilityRole={'tab' as any}
                accessibilityState={{ selected: active }}
                style={({ hovered }: any) => [styles.section, active && styles.sectionActive, hovered && !active && styles.sectionHover]}
              >
                <Ionicons name={s.icon} size={16} color={active ? web.accent : web.textMuted} />
                <Text style={[styles.sectionLabel, active && styles.sectionLabelActive]}>{s.label}</Text>
                {flagged ? <View style={styles.dot} /> : null}
              </Pressable>
            );
          })}
          <Text style={styles.version}>CoupleFlow v1.0.0</Text>
        </View>
        {panels[section]}
      </View>
    </ScrollView>
  );
}

const selectStyle = {
  height: 40,
  minWidth: 220,
  paddingLeft: 12,
  paddingRight: 12,
  borderRadius: 10,
  border: `1px solid ${web.border}`,
  backgroundColor: web.surface,
  color: web.text,
  fontSize: 14,
  // The same system sans the rest of the page's text uses; a <select> would otherwise pick its own.
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
};

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: web.bg },
  content: { paddingHorizontal: 40, paddingTop: 36, paddingBottom: 48, gap: 24, maxWidth: 1040, width: '100%', alignSelf: 'center' },
  h1: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 34, lineHeight: 38, fontWeight: '500' },
  h2: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 22, fontWeight: '500' },
  intro: { color: web.textMuted, fontSize: 14, marginTop: 4 },
  columns: { flexDirection: 'row', gap: 32, alignItems: 'flex-start' },
  sections: { width: 200, gap: 2 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40, paddingHorizontal: 12, borderRadius: 10 },
  sectionActive: { backgroundColor: web.accentSoft },
  sectionHover: { backgroundColor: web.surface },
  sectionLabel: { color: web.textMuted, fontSize: 14, flex: 1 },
  sectionLabelActive: { color: web.text, fontWeight: '500' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: web.accent },
  version: { color: web.textMuted, fontSize: 12, paddingHorizontal: 12, marginTop: 18 },
  panel: { flex: 1, minWidth: 0 },
  panelBody: { gap: 16, marginTop: 16 },
  card: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, paddingHorizontal: 20, paddingVertical: 6 },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 20 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: web.accent, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: web.onAccent, fontSize: 20, fontWeight: '600' },
  profileName: { color: web.text, fontSize: 17, fontWeight: '600' },
  planPill: { backgroundColor: web.accentSoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  planPillText: { color: web.accent, fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: web.border },
  rowHover: { backgroundColor: web.surfaceRaised },
  rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: web.accentSoft, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: web.text, fontSize: 14, fontWeight: '500' },
  rowDetail: { color: web.textMuted, fontSize: 13 },
  rowValue: { color: web.textMuted, fontSize: 13, maxWidth: 220 },
  valueAccent: { color: web.accent, fontWeight: '600' },
  valueNegative: { color: web.negative, fontWeight: '600' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 20, minHeight: 60, paddingVertical: 12 },
  button: { minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: web.border, alignItems: 'center', justifyContent: 'center' },
  buttonHover: { backgroundColor: web.surfaceRaised },
  buttonText: { color: web.text, fontSize: 14, fontWeight: '500' },
  primaryButton: { minHeight: 40, paddingHorizontal: 18, borderRadius: 999, backgroundColor: web.accent, alignItems: 'center', justifyContent: 'center' },
  primaryButtonHover: { opacity: 0.92 },
  primaryButtonText: { color: web.onAccent, fontSize: 14, fontWeight: '600' },
  dangerButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: web.border },
  dangerButtonHover: { backgroundColor: '#FBEEEC' },
  dangerButtonText: { color: web.negative, fontSize: 14, fontWeight: '500' },
});
