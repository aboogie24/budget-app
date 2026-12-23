// components/web/WebShell.tsx
//
// The frame of the web app (docs/design/specs/web-redesign-handoff.md): in a wide window a dark
// sidebar with the scope switch, the seven sections and the account balances, and the current
// page beside it; under 900px the page with a bottom tab bar (Home, Activity, Add, Budgets,
// More). On iPhone and Android it renders the page alone.
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter, type Href } from 'expo-router';
import { fetchAccountBalances, fetchUserTransactions } from '@/utils/api';
import { isDebtAccount } from '@/utils/ledger';
import { usePaperFonts } from '@/utils/paperFonts';
import { schemeChangedSinceLoad } from '@/utils/paperScheme';
import { needsReview } from '@/utils/reviewQueue';
import { DISPLAY_FONT, SIDEBAR_WIDTH, TAB_BAR_HEIGHT, side, useIsWideWeb, web } from '@/utils/webLayout';
import { setWebScope, useWebScope, type WebScope } from '@/utils/webScope';
import { formatRound, initials } from './format';
import { householdTitle, useHousehold } from './household';

type IconName = keyof typeof Ionicons.glyphMap;
type NavItem = { key: string; label: string; icon: IconName; href: Href; match: string[] };

const NAV: NavItem[] = [
  { key: 'overview', label: 'Overview', icon: 'grid-outline', href: '/(tabs)/dashboard', match: ['/dashboard', '/activity-feed', '/insights', '/partner-dashboard'] },
  { key: 'transactions', label: 'Transactions', icon: 'swap-horizontal-outline', href: '/transaction/list', match: ['/transaction', '/transactions', '/add-transaction'] },
  { key: 'budgets', label: 'Budgets', icon: 'pie-chart-outline', href: '/(tabs)/budget', match: ['/budget', '/spending-alerts'] },
  { key: 'bills', label: 'Bills and calendar', icon: 'calendar-outline', href: '/bills', match: ['/bills', '/calendar'] },
  { key: 'accounts', label: 'Accounts', icon: 'business-outline', href: '/accounts', match: ['/accounts', '/linked-accounts', '/link-account', '/investments', '/properties'] },
  { key: 'goals', label: 'Goals', icon: 'flag-outline', href: '/(tabs)/goals', match: ['/goals', '/savings', '/debts', '/plans', '/framework', '/priorities', '/payoff-calculator'] },
  { key: 'advisor', label: 'Advisor', icon: 'chatbox-outline', href: '/(tabs)/ai-chat', match: ['/ai-chat'] },
];

/** The pages inside Goals, listed under it in the sidebar while that section is open. */
export const GOALS_LINKS: { label: string; href: Href; path: string }[] = [
  { label: 'Savings', href: '/savings', path: '/savings' },
  { label: 'Debts', href: '/debts', path: '/debts' },
  { label: 'Plans', href: '/plans', path: '/plans' },
  { label: 'Priorities', href: '/priorities', path: '/priorities' },
  { label: 'Payoff calculator', href: '/payoff-calculator', path: '/payoff-calculator' },
];

const SETTINGS_MATCH = ['/settings', '/sharing-preferences', '/household-setup', '/pending-invites', '/paywall'];

/** Pages shown without the sidebar or the tab bar: signed-out pages and first-run setup. */
const BARE_PREFIXES = ['/intro', '/login', '/register', '/forgot-password', '/join', '/onboarding', '/welcome'];

/** Phone-width forms opened from inside the app: in a wide window they sit in a centred column. */
const CENTRED_PREFIXES = ['/household-setup'];

/** Pages that fill the window themselves: no tab bar under them in the phone-width layout. */
const FULL_HEIGHT_PREFIXES = ['/add-transaction'];

export function showsSidebar(pathname: string | null | undefined): boolean {
  if (!pathname || pathname === '/') return false;
  return !BARE_PREFIXES.some((p) => pathname.startsWith(p));
}

const matches = (pathname: string, prefixes: string[]) => prefixes.some((m) => pathname === m || pathname.startsWith(`${m}/`));

/** Which of the seven sections (or settings) a path belongs to. */
export function activeSection(pathname: string): string | null {
  if (matches(pathname, SETTINGS_MATCH) || pathname === '/more') return pathname === '/more' ? 'more' : 'settings';
  return NAV.find((item) => matches(pathname, item.match))?.key ?? null;
}

/** "Synced 4 min ago" from the newest sync time; null when no bank is linked or none has synced. */
export function syncLabel(times: (string | null | undefined)[], now: Date = new Date()): { text: string; stale: boolean } | null {
  const latest = Math.max(...times.map((v) => (v ? new Date(v).getTime() : NaN)).filter((n) => !isNaN(n)), -Infinity);
  if (!isFinite(latest)) return null;
  const minutes = Math.max(0, Math.round((now.getTime() - latest) / 60000));
  const stale = minutes >= 24 * 60;
  if (minutes < 1) return { text: 'Synced just now', stale };
  if (minutes < 60) return { text: `Synced ${minutes} min ago`, stale };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { text: `Synced ${hours} hr ago`, stale };
  const days = Math.round(hours / 24);
  return { text: `Synced ${days} ${days === 1 ? 'day' : 'days'} ago`, stale };
}

type SidebarAccount = { id: string; name: string; type?: string; current_balance?: number | null; updated_at?: string | null };

/** What the sidebar and the tab bar show beside the navigation: balances, the to-review count, sync state. */
function useShellData(enabled: boolean, pathname: string | null) {
  const [accounts, setAccounts] = useState<SidebarAccount[] | null>(null);
  const [toReview, setToReview] = useState(0);
  const [sync, setSync] = useState<{ text: string; stale: boolean } | null>(null);

  // Refreshed on each page change, so a count or balance changed on one page is right on the next.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchAccountBalances()
      .then((balances) => {
        if (!live) return;
        setAccounts(balances as SidebarAccount[]);
        // Balances are rewritten on every bank sync, so the newest one says when that was.
        setSync(syncLabel((balances as SidebarAccount[]).map((a) => a.updated_at)));
      })
      .catch(() => {
        // The sidebar stays usable without balances; the Accounts page reports the error.
        if (!live) return;
        setAccounts([]);
        setSync(null);
      });
    fetchUserTransactions()
      .then((tx) => {
        if (live) setToReview(Array.isArray(tx) ? (tx as { user_verified?: boolean; match_confidence?: string | null }[]).filter(needsReview).length : 0);
      })
      .catch(() => {
        if (live) setToReview(0);
      });
    return () => {
      live = false;
    };
  }, [enabled, pathname]);

  return { accounts, toReview, sync };
}

export default function WebShell({ children }: { children: React.ReactNode }) {
  usePaperFonts();
  const wide = useIsWideWeb();
  const pathname = usePathname();
  const router = useRouter();
  const onWeb = Platform.OS === 'web';
  const framed = onWeb && showsSidebar(pathname);
  const data = useShellData(framed, pathname);

  // Screens from before the redesign build their colours when the page loads. After a change of
  // scheme, load the page afresh on the next move between pages so they match.
  const firstPath = useRef(pathname);
  useEffect(() => {
    if (!onWeb || pathname === firstPath.current) return;
    firstPath.current = pathname;
    if (schemeChangedSinceLoad() && typeof window !== 'undefined') window.location.reload();
  }, [onWeb, pathname]);

  if (!framed) return <>{children}</>;

  const page = CENTRED_PREFIXES.some((p) => pathname?.startsWith(p)) ? (
    <View style={styles.centredFrame}>
      <View style={styles.centredColumn}>{children}</View>
    </View>
  ) : (
    children
  );

  if (!wide) {
    const hideBar = FULL_HEIGHT_PREFIXES.some((p) => pathname?.startsWith(p));
    return (
      <View style={styles.narrowFrame}>
        <View style={styles.page}>{page}</View>
        {hideBar ? null : <MobileTabBar pathname={pathname} toReview={data.toReview} onGo={(href) => router.push(href)} />}
      </View>
    );
  }

  return (
    <View style={styles.frame}>
      <Sidebar pathname={pathname} data={data} onGo={(href) => router.push(href)} />
      <View style={styles.page}>{page}</View>
    </View>
  );
}

// ─── Sidebar ────────────────────────────────────────────────────

function Sidebar({ pathname, data, onGo }: { pathname: string; data: ReturnType<typeof useShellData>; onGo: (href: Href) => void }) {
  const household = useHousehold();
  const scope = useWebScope();
  const active = activeSection(pathname);
  const { accounts, toReview, sync } = data;

  return (
    <View role="navigation" aria-label="Main" style={styles.sidebar}>
      <View style={styles.brandRow}>
        <View aria-hidden style={styles.brandMark}>
          <Ionicons name="analytics" size={18} color="#FFFFFF" />
        </View>
        <Text style={styles.brand}>CoupleFlow</Text>
      </View>

      {/* A person on their own has nobody to share with, so there is nothing to switch. */}
      {household.isCouple ? <ScopeSwitch value={scope} onChange={setWebScope} /> : null}

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 22 }}>
        <View style={{ gap: 2 }}>
          {NAV.map((item) => {
            const on = item.key === active;
            const badge = item.key === 'transactions' && toReview > 0 ? toReview : null;
            const subLinks = on && item.key === 'goals' ? GOALS_LINKS : [];
            const subOn = subLinks.some((link) => matches(pathname, [link.path]));
            return (
              <React.Fragment key={item.key}>
                <Pressable
                  onPress={() => onGo(item.href)}
                  accessibilityRole="link"
                  accessibilityLabel={badge ? `${item.label}, ${badge} to review` : item.label}
                  {...({ 'aria-current': on && !subOn ? 'page' : undefined } as object)}
                  style={({ hovered }: any) => [styles.navItem, on && styles.navItemActive, hovered && !on && styles.navItemHover]}
                >
                  <Ionicons name={item.icon} size={18} color={on ? side.textStrong : side.text} />
                  <Text style={[styles.navLabel, on && styles.navLabelActive]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {badge ? (
                    <View aria-hidden style={styles.badge}>
                      <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                    </View>
                  ) : null}
                </Pressable>
                {subLinks.map((link) => {
                  const here = matches(pathname, [link.path]);
                  return (
                    <Pressable
                      key={link.path}
                      onPress={() => onGo(link.href)}
                      accessibilityRole="link"
                      accessibilityLabel={link.label}
                      {...({ 'aria-current': here ? 'page' : undefined } as object)}
                      style={({ hovered }: any) => [styles.subItem, hovered && !here && styles.navItemHover]}
                    >
                      <Text style={[styles.subLabel, here && styles.navLabelActive]} numberOfLines={1}>
                        {link.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </React.Fragment>
            );
          })}
        </View>

        <View style={{ gap: 4 }}>
          <View style={styles.accountsHead}>
            <Text style={styles.sectionLabel}>Accounts</Text>
            {sync ? (
              <View style={styles.syncRow}>
                <View aria-hidden style={[styles.syncDot, sync.stale && { backgroundColor: side.badge }]} />
                <Text style={[styles.syncText, sync.stale && { color: side.badge }]}>{sync.text}</Text>
              </View>
            ) : null}
          </View>
          {accounts === null ? null : accounts.length === 0 ? (
            <Pressable onPress={() => onGo('/link-account')} accessibilityRole="link" style={styles.accountRow}>
              <Text style={styles.allAccounts}>Link an account</Text>
            </Pressable>
          ) : (
            <>
              {accounts.slice(0, 4).map((a) => {
                const debt = isDebtAccount(a);
                return (
                  <Pressable
                    key={a.id}
                    onPress={() => onGo(`/accounts?account=${encodeURIComponent(a.id)}` as Href)}
                    accessibilityRole="link"
                    style={({ hovered }: any) => [styles.accountRow, hovered && styles.navItemHover]}
                  >
                    <Text style={styles.accountName} numberOfLines={1}>
                      {a.name}
                    </Text>
                    <Text style={[styles.accountBalance, debt && { color: side.debt }]}>
                      {formatRound(debt ? -Math.abs(a.current_balance || 0) : a.current_balance || 0)}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable onPress={() => onGo('/accounts')} accessibilityRole="link" style={styles.accountRow}>
                <Text style={styles.allAccounts}>
                  All {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </ScrollView>

      <View style={styles.profile}>
        <View aria-hidden style={styles.profileAvatar}>
          <Text style={styles.profileInitials}>
            {household.isCouple ? household.members.slice(0, 2).map((m) => initials(m.full_name)[0]).join('') : initials(household.userName)}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.profileName} numberOfLines={1}>
            {householdTitle(household)}
          </Text>
          <Text style={styles.profileSub} numberOfLines={1}>
            {household.isCouple ? 'Shared household' : 'Personal'}
          </Text>
        </View>
        <Pressable
          onPress={() => onGo('/(tabs)/settings')}
          accessibilityRole="link"
          accessibilityLabel="Settings"
          {...({ 'aria-current': active === 'settings' ? 'page' : undefined } as object)}
          style={({ hovered }: any) => [styles.settingsButton, (hovered || active === 'settings') && styles.navItemActive]}
        >
          <Ionicons name="options-outline" size={18} color={active === 'settings' ? side.textStrong : side.text} />
        </Pressable>
      </View>
    </View>
  );
}

/** Household / Just me: changes whose money every screen shows. */
export function ScopeSwitch({ value, onChange, light }: { value: WebScope; onChange: (next: WebScope) => void; light?: boolean }) {
  const options: { value: WebScope; label: string }[] = [
    { value: 'household', label: 'Household' },
    { value: 'me', label: 'Just me' },
  ];
  return (
    <View role="group" aria-label="Whose money" style={[styles.scope, light && { backgroundColor: web.track }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="button"
            {...({ 'aria-pressed': on } as object)}
            style={[styles.scopeSegment, on && (light ? { backgroundColor: web.surface } : styles.scopeSegmentOn)]}
          >
            <Text style={[styles.scopeLabel, light && { color: web.text2 }, on && (light ? { color: web.text, fontWeight: '600' } : styles.scopeLabelOn)]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ─── Mobile tab bar ─────────────────────────────────────────────

const TABS: { key: string; label: string; icon: IconName; href: Href; sections: string[] }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', href: '/(tabs)/dashboard', sections: ['overview'] },
  { key: 'activity', label: 'Activity', icon: 'swap-horizontal-outline', href: '/transaction/list', sections: ['transactions'] },
  { key: 'budgets', label: 'Budgets', icon: 'pie-chart-outline', href: '/(tabs)/budget', sections: ['budgets'] },
  { key: 'more', label: 'More', icon: 'menu-outline', href: '/more', sections: ['more', 'bills', 'accounts', 'goals', 'advisor', 'settings'] },
];

function MobileTabBar({ pathname, toReview, onGo }: { pathname: string; toReview: number; onGo: (href: Href) => void }) {
  const section = activeSection(pathname);
  const tab = (key: string) => {
    const item = TABS.find((x) => x.key === key)!;
    const on = section != null && item.sections.includes(section);
    const badge = key === 'activity' && toReview > 0 ? toReview : null;
    return (
      <Pressable
        key={key}
        onPress={() => onGo(item.href)}
        accessibilityRole="link"
        accessibilityLabel={badge ? `${item.label}, ${badge} to review` : item.label}
        {...({ 'aria-current': on ? 'page' : undefined } as object)}
        style={styles.tab}
      >
        <View>
          <Ionicons name={item.icon} size={22} color={on ? web.link : web.muted} />
          {badge ? (
            <View aria-hidden style={styles.tabBadge}>
              <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{item.label}</Text>
      </Pressable>
    );
  };
  return (
    <View role="navigation" aria-label="Main" style={styles.tabBar}>
      {tab('home')}
      {tab('activity')}
      <Pressable onPress={() => onGo('/add-transaction')} accessibilityRole="link" accessibilityLabel="Add transaction" style={styles.tab}>
        <View style={styles.addTab}>
          <Ionicons name="add" size={26} color="#FFFFFF" />
        </View>
      </Pressable>
      {tab('budgets')}
      {tab('more')}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, flexDirection: 'row', backgroundColor: web.bg },
  narrowFrame: { flex: 1, backgroundColor: web.bg },
  page: { flex: 1, minWidth: 0, minHeight: 0 },
  centredFrame: { flex: 1, backgroundColor: web.bg, alignItems: 'center' },
  centredColumn: { flex: 1, width: '100%', maxWidth: 560 },

  sidebar: { width: SIDEBAR_WIDTH, backgroundColor: side.bg, paddingHorizontal: 14, paddingVertical: 22, gap: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 },
  brandMark: { width: 28, height: 28, borderRadius: 8, backgroundColor: side.brand, alignItems: 'center', justifyContent: 'center' },
  brand: { color: side.textStrong, fontFamily: DISPLAY_FONT, fontSize: 19, fontWeight: '600' },
  scope: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: side.switchTrack, borderRadius: 10 },
  scopeSegment: { flex: 1, minHeight: 36, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  scopeSegmentOn: { backgroundColor: '#FFFFFF' },
  scopeLabel: { color: side.text, fontSize: 13, fontWeight: '500' },
  scopeLabelOn: { color: '#111827', fontWeight: '600' },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: 10 },
  navItemActive: { backgroundColor: side.active },
  navItemHover: { backgroundColor: side.hover },
  navLabel: { flex: 1, color: side.text, fontSize: 14, fontWeight: '500' },
  subItem: { minHeight: 36, justifyContent: 'center', paddingLeft: 42, paddingRight: 12, borderRadius: 10 },
  subLabel: { color: side.text, fontSize: 13, fontWeight: '500' },
  navLabelActive: { color: side.textStrong, fontWeight: '600' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: side.badge },
  badgeText: { color: side.onBadge, fontSize: 12, lineHeight: 16, fontWeight: '700', textAlign: 'center' },
  accountsHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
  sectionLabel: { color: side.muted, fontSize: 12, fontWeight: '600', letterSpacing: 1, textTransform: 'uppercase' },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  syncDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: side.synced },
  syncText: { color: side.muted, fontSize: 12 },
  accountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  accountName: { color: side.account, fontSize: 13, flexShrink: 1 },
  accountBalance: { color: side.account, fontSize: 13, fontVariant: ['tabular-nums'] },
  allAccounts: { color: side.link, fontSize: 13, fontWeight: '500' },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 16, borderTopWidth: 1, borderTopColor: side.rule },
  profileAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: side.avatar, alignItems: 'center', justifyContent: 'center' },
  profileInitials: { color: side.textStrong, fontSize: 12, fontWeight: '600' },
  profileName: { color: side.textStrong, fontSize: 13, fontWeight: '600' },
  profileSub: { color: side.muted, fontSize: 12 },
  settingsButton: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },

  tabBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: TAB_BAR_HEIGHT,
    paddingHorizontal: 6,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: web.surface,
    borderTopWidth: 1,
    borderTopColor: web.border,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 44 },
  tabLabel: { color: web.muted, fontSize: 12, fontWeight: '500' },
  tabLabelOn: { color: web.link, fontWeight: '700' },
  tabBadge: { position: 'absolute', top: -5, left: 14, minWidth: 18, paddingHorizontal: 5, borderRadius: 999, backgroundColor: side.badge },
  // The one shadow in the design: under the Add button.
  addTab: { width: 52, height: 52, borderRadius: 16, backgroundColor: web.accent, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 14px rgba(91,63,214,0.35)' } as object,
});
