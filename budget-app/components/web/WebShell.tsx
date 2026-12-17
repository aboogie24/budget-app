// components/web/WebShell.tsx
//
// The frame of the wide-screen web layout: a sidebar with every section and the account
// balances, and the current page beside it. On a phone or a narrow window it renders the page alone.
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter, type Href } from 'expo-router';
import { fetchAccountBalances } from '@/utils/api';
import { isDebtAccount } from '@/utils/ledger';
import { usePaperFonts } from '@/utils/paperFonts';
import { paperScheme, setPaperScheme } from '@/utils/paperScheme';
import { DISPLAY_FONT, SIDEBAR_WIDTH, useIsWideWeb, web } from '@/utils/webLayout';
import { formatMoney } from './format';

type NavItem = { label: string; icon: keyof typeof Ionicons.glyphMap; href: Href; match: string[] };

const NAV: NavItem[] = [
  { label: 'Overview', icon: 'grid-outline', href: '/(tabs)/dashboard', match: ['/dashboard'] },
  { label: 'Accounts', icon: 'business-outline', href: '/accounts', match: ['/accounts', '/linked-accounts', '/link-account'] },
  { label: 'Transactions', icon: 'list-outline', href: '/transaction/list', match: ['/transaction', '/transactions', '/add-transaction'] },
  { label: 'Budgets', icon: 'pie-chart-outline', href: '/(tabs)/budget', match: ['/budget'] },
  { label: 'Bills', icon: 'receipt-outline', href: '/bills', match: ['/bills'] },
  { label: 'Goals', icon: 'flag-outline', href: '/(tabs)/goals', match: ['/goals', '/savings', '/debts', '/plans'] },
  { label: 'Calendar', icon: 'calendar-outline', href: '/(tabs)/calendar', match: ['/calendar'] },
  { label: 'Advisor', icon: 'sparkles-outline', href: '/(tabs)/ai-chat', match: ['/ai-chat'] },
  { label: 'Settings', icon: 'settings-outline', href: '/(tabs)/settings', match: ['/settings', '/sharing-preferences', '/household-setup', '/pending-invites', '/paywall', '/properties'] },
];

/** Pages shown without the sidebar: signed-out pages and first-run setup. */
const BARE_PREFIXES = ['/intro', '/login', '/register', '/forgot-password', '/onboarding', '/welcome'];

/** Pages laid out as a single phone-width column. */
const NARROW_PREFIXES = ['/login', '/register', '/forgot-password', '/onboarding'];

/** Phone-width forms opened from inside the app: they keep the sidebar and sit in a centred column. */
const CENTRED_PREFIXES = ['/household-setup'];

export function showsSidebar(pathname: string | null | undefined): boolean {
  if (!pathname || pathname === '/') return false;
  return !BARE_PREFIXES.some((p) => pathname.startsWith(p));
}

type SidebarAccount = { id: string; name: string; type?: string; current_balance?: number | null };

export default function WebShell({ children }: { children: React.ReactNode }) {
  usePaperFonts();
  const wide = useIsWideWeb();
  const pathname = usePathname();
  const router = useRouter();
  const framed = wide && showsSidebar(pathname);
  const [accounts, setAccounts] = useState<SidebarAccount[] | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      setAccounts((await fetchAccountBalances()) as SidebarAccount[]);
    } catch {
      // The sidebar stays usable without balances; the Accounts page reports the error.
      setAccounts([]);
    }
  }, []);

  useEffect(() => {
    if (framed) loadAccounts();
  }, [framed, loadAccounts]);

  // Sign-in pages are phone-width forms: in a wide window they sit in a centred column.
  if (wide && NARROW_PREFIXES.some((p) => pathname?.startsWith(p))) {
    return (
      <View style={styles.narrowFrame}>
        <View style={styles.narrowColumn}>{children}</View>
      </View>
    );
  }

  if (!framed) return <>{children}</>;

  return (
    <View style={styles.frame}>
      <View style={styles.sidebar} accessibilityRole={'navigation' as any}>
        <Text style={styles.brand}>CoupleFlow</Text>
        <ScrollView showsVerticalScrollIndicator={false}>
          {NAV.map((item) => {
            const active = item.match.some((m) => pathname === m || pathname.startsWith(`${m}/`));
            return (
              <Pressable
                key={item.label}
                onPress={() => router.push(item.href)}
                accessibilityRole="link"
                accessibilityState={{ selected: active }}
                style={({ hovered }: any) => [styles.navItem, active && styles.navItemActive, hovered && !active && styles.navItemHover]}
              >
                <Ionicons name={item.icon} size={18} color={active ? web.accent : web.textMuted} />
                <Text style={[styles.navLabel, active && styles.navLabelActive]}>{item.label}</Text>
              </Pressable>
            );
          })}

          <Text style={styles.sectionLabel}>Accounts</Text>
          {accounts === null ? null : accounts.length === 0 ? (
            <Pressable onPress={() => router.push('/link-account')} accessibilityRole="link" style={styles.linkAccount}>
              <Ionicons name="add" size={15} color={web.accent} />
              <Text style={styles.linkAccountText}>Link an account</Text>
            </Pressable>
          ) : (
            accounts.slice(0, 8).map((a) => (
              <View key={a.id} style={styles.accountRow}>
                <Text style={styles.accountName} numberOfLines={1}>
                  {a.name}
                </Text>
                <Text style={[styles.accountBalance, isDebtAccount(a) && { color: web.negative }]}>
                  {formatMoney(isDebtAccount(a) ? -(a.current_balance || 0) : a.current_balance || 0, { cents: false })}
                </Text>
              </View>
            ))
          )}
        </ScrollView>

        <Pressable
          onPress={() => router.push('/add-transaction')}
          accessibilityRole="button"
          style={({ hovered }: any) => [styles.addButton, hovered && { opacity: 0.9 }]}
        >
          <Ionicons name="add" size={17} color={web.onAccent} />
          <Text style={styles.addButtonText}>Add transaction</Text>
        </Pressable>
        <Pressable
          onPress={() => setPaperScheme(paperScheme === 'dark' ? 'light' : 'dark')}
          accessibilityRole="button"
          style={({ hovered }: any) => [styles.schemeToggle, hovered && styles.navItemHover]}
        >
          <Ionicons name={paperScheme === 'dark' ? 'sunny-outline' : 'moon-outline'} size={16} color={web.textMuted} />
          <Text style={styles.schemeToggleText}>{paperScheme === 'dark' ? 'Light mode' : 'Dark mode'}</Text>
        </Pressable>
      </View>
      <View style={styles.page}>
        {CENTRED_PREFIXES.some((p) => pathname?.startsWith(p)) ? (
          <View style={styles.centredFrame}>
            <View style={styles.centredColumn}>{children}</View>
          </View>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  schemeToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 40, borderRadius: 999, marginTop: 8 },
  schemeToggleText: { color: web.textMuted, fontSize: 13, fontWeight: '500' },
  frame: { flex: 1, flexDirection: 'row', backgroundColor: web.bg },
  sidebar: {
    width: SIDEBAR_WIDTH,
    backgroundColor: web.surface,
    borderRightWidth: 1,
    borderRightColor: web.border,
    paddingHorizontal: 14,
    paddingVertical: 24,
  },
  brand: { color: web.text, fontFamily: DISPLAY_FONT, fontSize: 24, fontWeight: '500', paddingHorizontal: 12, marginBottom: 18 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, minHeight: 44, borderRadius: 10, marginBottom: 2 },
  navItemActive: { backgroundColor: web.accentSoft },
  navItemHover: { backgroundColor: web.bg },
  navLabel: { color: web.textMuted, fontSize: 14 },
  navLabelActive: { color: web.text, fontWeight: '500' },
  sectionLabel: { color: web.textMuted, fontSize: 11, letterSpacing: 0.9, textTransform: 'uppercase', paddingHorizontal: 12, marginTop: 26, marginBottom: 8 },
  accountRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, paddingVertical: 6 },
  accountName: { color: web.text, fontSize: 13, flexShrink: 1 },
  accountBalance: { color: web.text, fontSize: 13, fontVariant: ['tabular-nums'] },
  linkAccount: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6 },
  linkAccountText: { color: web.accent, fontSize: 13, fontWeight: '500' },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: web.accent,
    borderRadius: 999,
    minHeight: 44,
    marginTop: 12,
  },
  addButtonText: { color: web.onAccent, fontSize: 14, fontWeight: '600' },
  page: { flex: 1, minWidth: 0 },
  narrowFrame: { flex: 1, backgroundColor: web.bg, alignItems: 'center' },
  centredFrame: { flex: 1, backgroundColor: web.bg, alignItems: 'center' },
  centredColumn: { flex: 1, width: '100%', maxWidth: 560 },
  narrowColumn: { flex: 1, width: '100%', maxWidth: 480 },
});
