// components/web/WebSettings.tsx
//
// The Settings page in a browser, at every width: one page of section cards (household and
// sharing, banks, budgeting, alerts, preferences, plan, account), with a list of the sections
// beside them when the window is wide enough. Switches and choices save as they are changed
// and say "Saved" beside the row; there is no Save button.
//
// The profile, plan, currency and sign-out come from the settings screen as props. What only
// this page shows (sharing choices, sent invitations, budget alerts) it loads itself, with the
// same calls the phone screens use.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import AccountForms from '@/components/AccountForms';
import { fetchSpendingAlerts, upsertSpendingAlert } from '@/utils/api';
import { api } from '@/utils/apiClient';
import { alertRowsForBudgets, type AlertRow } from '@/utils/budgetRows';
import { CURRENCIES } from '@/utils/currency';
import { setAppearance, useAppearance, type Appearance } from '@/utils/paperScheme';
import { getCurrentUser } from '@/utils/storage';
import { BODY_FONT, web } from '@/utils/webLayout';
import { formatDay, formatRound } from './format';
import { householdTitle, refreshHousehold, useHousehold } from './household';
import {
  ALERT_THRESHOLDS,
  bankBannerTitle,
  bankRows,
  countOn,
  pendingSentInvites,
  roleLabel,
  SHARING_STORAGE_KEY,
  sharingFromServer,
  sharingPayload,
  sharingRows,
  type LinkedAccountStatus,
  type SentInvite,
  type SharingKey,
  type SharingPrefs,
} from './settingsModel';
import {
  Avatar,
  Banner,
  Button,
  Card,
  EmptyState,
  H2,
  InlineError,
  ListRow,
  Page,
  PageHeader,
  SavedNote,
  SegmentedControl,
  Sheet,
  Skeleton,
  SkeletonCard,
  StatusTag,
  t,
  TextLink,
  Toggle,
  useNarrow,
  useSavedFlash,
} from './ui';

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
  /** The bank connections themselves, so the page can name the one that needs fixing. */
  linkedAccounts?: LinkedAccountStatus[];
  accountsError: boolean;
  onRetryAccounts?: () => void;
  currencyCode: string;
  onCurrencyChange: (code: string) => void;
  onLogout: () => void;
  onProfileSaved: (profile: { full_name: string; email: string }) => void;
  onAccountDeleted: () => void | Promise<void>;
};

const SECTIONS = [
  { id: 'household', label: 'Household' },
  { id: 'banks', label: 'Banks' },
  { id: 'budgeting', label: 'Budgeting' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'plan', label: 'Plan' },
  { id: 'account', label: 'Your account' },
] as const;

type SectionId = (typeof SECTIONS)[number]['id'];

/** The section list sits beside the cards only when both fit: sidebar, list and a 560px card. */
const NAV_MIN_WIDTH = 1100;

/** How long "Saved" stays beside a sharing switch: long enough to reach Undo. */
const UNDO_MS = 6000;

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const dom = (props: Record<string, unknown>) => props as object;
const domId = (id: SectionId) => `settings-${id}`;

function scrollToSection(id: SectionId): void {
  if (typeof document === 'undefined') return;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(domId(id))?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

// ─── Pieces of a section ────────────────────────────────────────

/** A section card. The id lets the section list scroll to it. */
function Section({ id, children, style }: { id: SectionId; children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View nativeID={domId(id)} style={styles.sectionAnchor}>
      <Card style={[styles.sectionCard, style]}>{children}</Card>
    </View>
  );
}

function SectionHeader({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.headerText}>
        <H2>{title}</H2>
        {sub ? <Text style={[t.meta, { marginTop: 2 }]}>{sub}</Text> : null}
      </View>
      {children}
    </View>
  );
}

function RowText({ title, sub, id }: { title: string; sub?: string; id?: string }) {
  return (
    <View style={styles.rowText}>
      <Text nativeID={id} style={[t.body, t.medium]}>
        {title}
      </Text>
      {sub ? <Text style={t.meta}>{sub}</Text> : null}
    </View>
  );
}

/** A setting with its control on the right; the control drops under the words when there is no room. */
function Row({ title, sub, labelId, children }: { title: string; sub?: string; labelId?: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <RowText title={title} sub={sub} id={labelId} />
      <View style={styles.rowControl}>{children}</View>
    </View>
  );
}

/** A row that opens another page, with the word for what happens there on the right. */
function LinkRow({ title, sub, action = 'Manage', href }: { title: string; sub?: string; action?: string; href: Href }) {
  const router = useRouter();
  return (
    <ListRow onPress={() => router.push(href)} label={`${title}. ${action}`}>
      <RowText title={title} sub={sub} />
      <Text style={[t.meta, t.link]}>{action}</Text>
      <Ionicons name="chevron-forward" size={16} color={web.muted} />
    </ListRow>
  );
}

/**
 * A switch with the note for what just happened to it: beside it in a wide window, beneath it
 * in a narrow one (where there is no room to hold a place for the note).
 */
function SwitchRow({ toggle, note }: { toggle: React.ReactNode; note: React.ReactNode }) {
  const narrow = useNarrow();
  return (
    <View style={[styles.switchRow, narrow && styles.switchRowNarrow]}>
      <View style={narrow ? undefined : styles.switchMain}>{toggle}</View>
      <View style={[styles.note, narrow && styles.noteNarrow]}>{note}</View>
    </View>
  );
}

function NotSaved() {
  return (
    <Text role="alert" style={[t.meta, t.neg]}>
      Not saved. Try again.
    </Text>
  );
}

/** The browser's own <select>, in the kit's colours. `labelledBy` is the id of the visible label. */
function Select({
  value,
  onChange,
  options,
  labelledBy,
  label,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  labelledBy?: string;
  label?: string;
  disabled?: boolean;
}) {
  const narrow = useNarrow();
  return React.createElement(
    'select',
    {
      value,
      disabled,
      'aria-labelledby': labelledBy,
      'aria-label': label,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      style: {
        minHeight: 44,
        maxWidth: '100%',
        paddingLeft: 12,
        paddingRight: 12,
        borderRadius: 10,
        border: `1px solid ${web.borderStrong}`,
        backgroundColor: web.surface,
        color: web.text,
        // 16px in the phone-width layout so iOS does not zoom the page.
        fontSize: narrow ? 16 : 14,
        fontFamily: BODY_FONT,
      },
    },
    options.map((o) => React.createElement('option', { key: o.value, value: o.value }, o.label)),
  );
}

/** In a narrow window a long group of switches folds behind one row that says how many are on. */
function Fold({ title, summary, children }: { title: string; summary?: string; children: React.ReactNode }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  if (!narrow) {
    return (
      <View>
        <Text role="heading" aria-level={3} style={styles.h3}>
          {title}
        </Text>
        {children}
      </View>
    );
  }
  return (
    <View>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={summary ? `${title}, ${summary}` : title}
        {...dom({ 'aria-expanded': open })}
        style={styles.fold}
      >
        <Text style={[t.body, t.medium, styles.foldTitle]}>{title}</Text>
        {summary ? <Text style={t.meta}>{summary}</Text> : null}
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={web.muted} />
      </Pressable>
      {open ? children : null}
    </View>
  );
}

// ─── Sharing ────────────────────────────────────────────────────

type SwitchNote<K> = { key: K; failed?: boolean; undo?: boolean | null } | null;

/**
 * The switches for what the partner sees. Each change is sent at once (the server takes the
 * whole set every time) and can be taken back with Undo while "Saved" is showing.
 */
function SharingSwitches({ partner, userId, householdId }: { partner: string; userId: string; householdId: string | null }) {
  const [prefs, setPrefs] = useState<SharingPrefs | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [note, setNote] = useState<SwitchNote<SharingKey>>(null);
  const [saved, flash] = useSavedFlash(UNDO_MS);
  const latest = useRef<SharingPrefs | null>(null);
  // Saves go one after another, each sending the newest choices, so a quick second change
  // cannot be overtaken by the first.
  const queue = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(async () => {
    try {
      const params: Record<string, string> = { user_id: userId };
      if (householdId) params.household_id = householdId;
      const mapped = sharingFromServer(await api.get<Record<string, unknown>>('/auth/sharing-preferences', params));
      latest.current = mapped;
      setPrefs(mapped);
      setLoadError(false);
      AsyncStorage.setItem(SHARING_STORAGE_KEY, JSON.stringify(mapped)).catch(() => {});
    } catch {
      // Better no switches than switches that may show the wrong thing.
      setLoadError(true);
    }
  }, [userId, householdId]);

  // On every return to the page, since the phone-style screens can change the same things.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const change = (key: SharingKey, value: boolean, undoable = true) => {
    const before = latest.current;
    if (!before) return;
    const previous = before[key];
    const next = { ...before, [key]: value };
    latest.current = next;
    setPrefs(next);
    setNote(null);
    queue.current = queue.current.then(async () => {
      const sending = latest.current ?? next;
      try {
        await api.post('/auth/sharing-preferences', sharingPayload(sending, userId, householdId));
        AsyncStorage.setItem(SHARING_STORAGE_KEY, JSON.stringify(sending)).catch(() => {});
        setNote({ key, undo: undoable ? previous : null });
        flash();
      } catch {
        setNote({ key, failed: true });
        // Show what the server really holds again.
        await load();
      }
    });
  };

  if (loadError) {
    return (
      <View style={styles.groupState}>
        <InlineError message="Could not load your sharing choices." onRetry={load} />
      </View>
    );
  }
  if (!prefs) {
    return (
      <View style={[styles.groupState, { gap: 14 }]}>
        <Skeleton height={14} width="70%" />
        <Skeleton height={14} width="55%" />
        <Skeleton height={14} width="62%" />
      </View>
    );
  }

  const rows = sharingRows(partner);
  const renderRow = (key: SharingKey, label: string, detail: string) => {
    const mine = note?.key === key ? note : null;
    return (
      <SwitchRow
        key={key}
        toggle={<Toggle checked={prefs[key]} onChange={(v) => change(key, v)} label={label} detail={detail} />}
        note={
          mine?.failed ? (
            <NotSaved />
          ) : (
            <>
              <SavedNote show={saved && !!mine} />
              {saved && mine && mine.undo != null ? (
                <TextLink label="Undo" small accessibilityLabel={`Undo the change to ${label}`} onPress={() => change(key, mine.undo as boolean, false)} />
              ) : null}
            </>
          )
        }
      />
    );
  };

  return (
    <>
      <Fold title={`What ${partner} can see of yours`} summary={countOn(rows.map((r) => prefs[r.key]))}>
        {rows.map((r) => renderRow(r.key, r.label, r.detail))}
        <Text style={[t.meta, styles.footnote]}>Changes apply right away.</Text>
      </Fold>
      <Fold title="Activity" summary={prefs.notifyPartner ? 'On' : 'Off'}>
        {renderRow('notifyPartner', `Notify ${partner}`, 'When you update budgets, debts, savings or priorities')}
      </Fold>
    </>
  );
}

// ─── Household ──────────────────────────────────────────────────

function HouseholdSection(props: WebSettingsProps) {
  const router = useRouter();
  const household = useHousehold();
  const { userId, householdId, isCouple, members } = household;
  const [invites, setInvites] = useState<SentInvite[]>([]);

  const loadInvites = useCallback(async () => {
    if (!userId || !householdId) {
      setInvites([]);
      return;
    }
    try {
      const data = await api.get<SentInvite[]>('/auth/households/invites/sent', { user_id: userId, household_id: householdId });
      setInvites(pendingSentInvites(Array.isArray(data) ? data : []));
    } catch {
      // The invitation rows are extra; the page they are managed on still shows them.
      setInvites([]);
    }
  }, [userId, householdId]);

  // Coming back from the household page: someone may have joined, or an invitation gone out.
  useFocusEffect(
    useCallback(() => {
      refreshHousehold();
      loadInvites();
    }, [loadInvites]),
  );

  const partner = members.find((m) => String(m.user_id) !== household.userId);
  const partnerName = (partner?.full_name || '').trim().split(/\s+/)[0] || 'your partner';
  const exists = props.hasHousehold || !!householdId;
  const invitationsRow =
    props.pendingInviteCount > 0 || !isCouple ? (
      <LinkRow
        title="Invitations for you"
        sub={props.pendingInviteCount > 0 ? `${props.pendingInviteCount} waiting for your answer` : 'Households you have been invited to'}
        action={props.pendingInviteCount > 0 ? 'Review' : 'Open'}
        href="/pending-invites"
      />
    ) : null;

  if (props.householdError) {
    return (
      <Section id="household">
        <SectionHeader title="Household" />
        <View style={styles.groupState}>
          <InlineError message="Could not load your household." onRetry={props.onRetryHousehold} />
        </View>
      </Section>
    );
  }

  // Until the members are known, a couple would read as one person.
  if (!household.loaded) {
    return (
      <Section id="household">
        <SectionHeader title="Household" />
        <View style={[styles.groupState, { gap: 14 }]}>
          <Skeleton height={14} width="50%" />
          <Skeleton height={14} width="64%" />
        </View>
      </Section>
    );
  }

  if (!exists) {
    return (
      <Section id="household">
        <SectionHeader title="Household" />
        <EmptyState
          icon="people-outline"
          title="Set up your household"
          body="Invite your partner to share budgets, bills and goals, or keep using CoupleFlow on your own. Your partner and what they can see will show here."
          action="Set up household"
          onAction={() => router.push('/household-setup')}
        />
        {invitationsRow}
      </Section>
    );
  }

  return (
    <Section id="household">
      <SectionHeader
        title="Household"
        sub={isCouple ? `${householdTitle(household)} · ${members.length} members` : props.householdName ? `${props.householdName} · just you so far` : 'Just you so far'}
      >
        <Button label="Invite someone" variant="secondary" onPress={() => router.push('/household-setup')} />
      </SectionHeader>

      {isCouple || invites.length > 0 ? (
        <View style={styles.members}>
          {isCouple
            ? members.map((m) => {
                const you = String(m.user_id) === household.userId;
                return (
                  <View key={String(m.user_id)} style={styles.member}>
                    <Avatar name={m.full_name} size={38} />
                    <View style={styles.memberText}>
                      <Text style={[t.body, t.strong]} numberOfLines={1}>
                        {m.full_name}
                        {you ? <Text style={t.muted}> (you)</Text> : null}
                      </Text>
                      <Text style={t.meta}>{roleLabel(m.role)}</Text>
                    </View>
                  </View>
                );
              })
            : null}
          {invites.map((inv) => (
            <View key={inv.code} style={[styles.member, styles.memberPending]}>
              <View style={styles.memberText}>
                <Text style={[t.body, t.strong]} numberOfLines={1}>
                  {inv.invitee_email || 'Invitation'}
                </Text>
                <View style={styles.pendingLine}>
                  <StatusTag tone="warn" label="Invite pending" icon="time-outline" />
                  {inv.expires_at ? <Text style={t.meta}>Expires {formatDay(inv.expires_at)}</Text> : null}
                </View>
              </View>
              <TextLink
                label="Manage"
                small
                accessibilityLabel={`Manage the invitation to ${inv.invitee_email || 'your partner'}`}
                onPress={() => router.push('/household-setup')}
              />
            </View>
          ))}
        </View>
      ) : null}

      {/* Sharing is between two people: nothing to switch for someone on their own. */}
      {isCouple && household.userId ? <SharingSwitches partner={partnerName} userId={household.userId} householdId={householdId} /> : null}
      {invitationsRow}
    </Section>
  );
}

// ─── Alerts ─────────────────────────────────────────────────────

const ALERTS_SHOWN = 6;

/** One switch per budget, with the share of the budget that sets it off. Same calls as the phone's alerts screen. */
function AlertsSection() {
  const router = useRouter();
  const [rows, setRows] = useState<AlertRow[] | null>(null);
  const [error, setError] = useState(false);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<SwitchNote<string>>(null);
  const [saved, flash] = useSavedFlash();

  const load = useCallback(async () => {
    try {
      const user = await getCurrentUser();
      const [configs, budgets] = await Promise.all([
        fetchSpendingAlerts(),
        user?.id ? api.get<any[]>(`/auth/budgets/user/${user.id}`) : Promise.resolve([]),
      ]);
      setRows(alertRowsForBudgets(Array.isArray(budgets) ? budgets : [], configs || []));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  // On every return to the page, since the phone-style screens can change the same things.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const change = async (row: AlertRow, patch: Partial<Pick<AlertRow, 'is_enabled' | 'threshold_percent'>>) => {
    const next = { ...row, ...patch };
    const put = (r: AlertRow) => setRows((list) => (list ? list.map((x) => (x.budget_id === r.budget_id ? r : x)) : list));
    put(next);
    setNote(null);
    try {
      await upsertSpendingAlert(next.budget_id, next.threshold_percent, next.is_enabled);
      setNote({ key: next.budget_id });
      flash();
    } catch {
      put(row);
      setNote({ key: row.budget_id, failed: true });
    }
  };

  const shown = rows ? (all ? rows : rows.slice(0, ALERTS_SHOWN)) : [];

  return (
    <Section id="alerts">
      <SectionHeader title="Alerts" sub="Tells you when a budget passes the share you set" />
      {error ? (
        <View style={styles.groupState}>
          <InlineError message="Could not load your alerts." onRetry={load} />
        </View>
      ) : null}
      {!rows && !error ? (
        <View style={[styles.groupState, { gap: 14 }]}>
          <Skeleton height={14} width="60%" />
          <Skeleton height={14} width="48%" />
        </View>
      ) : null}
      {rows && rows.length === 0 ? (
        <EmptyState
          icon="notifications-outline"
          title="No budgets to watch yet"
          body="Each budget gets a switch here once you set one."
          action="Set a budget"
          onAction={() => router.push('/(tabs)/budget')}
        />
      ) : null}
      {rows && rows.length > 0 ? (
        <Fold title="Budget alerts" summary={countOn(rows.map((r) => r.is_enabled))}>
          {shown.map((row) => {
            const mine = note?.key === row.budget_id ? note : null;
            return (
              <SwitchRow
                key={row.budget_id}
                toggle={
                  <Toggle
                    checked={row.is_enabled}
                    onChange={(v) => change(row, { is_enabled: v })}
                    label={row.budget_name}
                    detail={
                      row.is_enabled
                        ? `On: tells you at ${row.threshold_percent}% of ${formatRound(row.budget_amount)}`
                        : `Off: no alert for this ${formatRound(row.budget_amount)} budget`
                    }
                  />
                }
                note={
                  <>
                    {row.is_enabled ? (
                      <Select
                        value={String(row.threshold_percent)}
                        onChange={(v) => change(row, { threshold_percent: Number(v) })}
                        label={`Alert for ${row.budget_name} at`}
                        options={thresholdOptions(row.threshold_percent)}
                      />
                    ) : null}
                    {mine?.failed ? <NotSaved /> : <SavedNote show={saved && !!mine} />}
                  </>
                }
              />
            );
          })}
          {rows.length > ALERTS_SHOWN ? (
            <View style={styles.more}>
              <TextLink label={all ? 'Show fewer' : `Show all ${rows.length} budgets`} small onPress={() => setAll((v) => !v)} />
            </View>
          ) : null}
        </Fold>
      ) : null}
    </Section>
  );
}

/** The usual steps, plus the saved value when it is not one of them, so the menu never shows a wrong figure. */
function thresholdOptions(current: number): { value: string; label: string }[] {
  const steps = ALERT_THRESHOLDS.includes(current) ? ALERT_THRESHOLDS : [...ALERT_THRESHOLDS, current].sort((a, b) => a - b);
  return steps.map((p) => ({ value: String(p), label: `${p}%` }));
}

// ─── Onboarding ─────────────────────────────────────────────────

/**
 * True when the person skipped out of onboarding before the end. The saved session can lag
 * behind the server, so the server is asked before anything is shown.
 */
function useOnboardingUnfinished(): boolean {
  const [unfinished, setUnfinished] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const session = await getCurrentUser();
      if (!session?.id || session.onboarding_complete === true) return;
      try {
        const me = await api.get<{ onboarding_complete?: boolean }>('/auth/users/me', { user_id: session.id });
        if (live) setUnfinished(me?.onboarding_complete !== true);
      } catch {
        // Not known: say nothing rather than nag someone who has finished.
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return unfinished;
}

// ─── The page ───────────────────────────────────────────────────

export default function WebSettings(props: WebSettingsProps) {
  const router = useRouter();
  const narrow = useNarrow();
  const { width } = useWindowDimensions();
  const household = useHousehold();
  const appearance = useAppearance();
  const unfinished = useOnboardingUnfinished();
  const [active, setActive] = useState<SectionId>('household');
  const [accountOpen, setAccountOpen] = useState(false);
  const [appearanceSaved, flashAppearance] = useSavedFlash();
  const [currencySaved, flashCurrency] = useSavedFlash();
  const closeAccount = useCallback(() => setAccountOpen(false), []);

  const banks = bankRows(props.linkedAccounts ?? []);
  const bannerTitle = props.accountsError ? null : bankBannerTitle(banks, props.linkedAccountErrors);
  const brokenCount = Math.max(banks.filter((b) => b.broken).length, props.linkedAccountErrors);
  const showNav = width >= NAV_MIN_WIDTH;
  const name = props.userName || household.userName || 'Your name';

  if (props.loading) {
    return (
      <Page>
        <PageHeader title="Settings" sub="Everything on one page. Changes save as you make them." />
        <SkeletonCard rows={4} />
        <SkeletonCard rows={3} />
        <SkeletonCard rows={3} />
      </Page>
    );
  }

  return (
    <>
      <Page>
        <PageHeader title="Settings" sub="Everything on one page. Changes save as you make them." />

        {narrow ? (
          <Card pad={0} style={{ overflow: 'hidden' }}>
            <ListRow first onPress={() => setAccountOpen(true)} label={`${name}. Your account`} style={styles.profile}>
              <Avatar name={name} size={48} />
              <View style={styles.memberText}>
                <Text style={[t.h2, { fontSize: 17 }]} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={t.meta} numberOfLines={1}>
                  {[props.userEmail, household.isCouple ? householdTitle(household) : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={web.muted} />
            </ListRow>
          </Card>
        ) : null}

        {bannerTitle ? (
          <Banner
            tone="warn"
            icon="alert-circle-outline"
            title={bannerTitle}
            body={brokenCount === 1 ? 'Balances from it may be out of date until you do.' : 'Balances from them may be out of date until you do.'}
            action="Reconnect"
            onAction={() => router.push('/linked-accounts')}
          />
        ) : null}

        {unfinished ? (
          <Banner
            tone="accent"
            icon="flag-outline"
            title="Finish setting up"
            body="You left a few steps for later. Pick up where you stopped."
            action="Continue"
            onAction={() => router.push('/onboarding')}
          />
        ) : null}

        <View style={styles.layout}>
          {showNav ? (
            <View role="navigation" aria-label="Settings sections" style={styles.nav}>
              {SECTIONS.map((s) => {
                const on = s.id === active;
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="link"
                    onPress={() => {
                      setActive(s.id);
                      scrollToSection(s.id);
                    }}
                    {...dom(on ? { 'aria-current': 'true' } : {})}
                    style={({ hovered }: any) => [styles.navItem, on && styles.navItemOn, hovered && !on && styles.navItemHover]}
                  >
                    <Text style={[t.body, on ? [t.strong, { color: web.linkStrong }] : { color: web.text2 }]}>{s.label}</Text>
                    {s.id === 'banks' && brokenCount > 0 ? (
                      <View style={styles.navPill}>
                        <Text style={styles.navPillText}>{brokenCount} to fix</Text>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
              <Text style={[t.micro, styles.version]}>CoupleFlow v1.0.0</Text>
            </View>
          ) : null}

          <View style={styles.sections}>
            <HouseholdSection {...props} />

            <Section id="banks">
              <SectionHeader
                title="Banks"
                sub={
                  props.accountsError
                    ? undefined
                    : banks.length === 0
                      ? 'No banks linked yet'
                      : `${banks.length} ${banks.length === 1 ? 'connection' : 'connections'}`
                }
              >
                <Button label="Link an account" onPress={() => router.push('/linked-accounts')} />
              </SectionHeader>
              {props.accountsError ? (
                <View style={styles.groupState}>
                  <InlineError message="Could not load your bank connections." onRetry={props.onRetryAccounts} />
                </View>
              ) : banks.length === 0 ? (
                <EmptyState
                  icon="link-outline"
                  title="No banks linked yet"
                  body="Link a bank and its balances and transactions arrive here on their own. Each connection will be listed with its state."
                />
              ) : (
                banks.map((b) => (
                  <View key={b.id} style={styles.row}>
                    <View aria-hidden style={[styles.dot, { backgroundColor: b.broken ? web.warnFill : web.posFill }]} />
                    <View style={styles.rowText}>
                      <Text style={[t.body, t.medium]}>{b.name}</Text>
                      <Text style={[t.meta, b.broken && t.warn]}>{b.meta}</Text>
                    </View>
                    <Button
                      label={b.broken ? 'Reconnect' : 'Manage'}
                      variant="secondary"
                      accessibilityLabel={`${b.broken ? 'Reconnect' : 'Manage'} ${b.name}`}
                      onPress={() => router.push('/linked-accounts')}
                    />
                  </View>
                ))
              )}
              <Text style={[t.meta, styles.footnote]}>Connections are read-only. CoupleFlow cannot move money.</Text>
            </Section>

            <Section id="budgeting">
              <SectionHeader title="Budgeting" />
              <LinkRow title="Categories and budget" sub="Categories, limits and rollovers" href="/settings/budget-settings" />
              <LinkRow title="Category rules" sub="File transactions for you as they arrive" href="/settings/category-rules" />
            </Section>

            <AlertsSection />

            <Section id="preferences">
              <SectionHeader title="Preferences" />
              <Row title="Appearance" sub="Switches straight away, no reload">
                <SavedNote show={appearanceSaved} />
                <SegmentedControl
                  label="Appearance"
                  options={APPEARANCES}
                  value={appearance}
                  onChange={(next) => {
                    if (next === appearance) return;
                    setAppearance(next);
                    flashAppearance();
                  }}
                  style={styles.appearance}
                />
              </Row>
              <Row title="Default currency" sub="Used for new transactions" labelId="settings-currency-label">
                <SavedNote show={currencySaved} />
                <Select
                  value={props.currencyCode}
                  labelledBy="settings-currency-label"
                  options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.name}, ${c.code}` }))}
                  onChange={(code) => {
                    if (code === props.currencyCode) return;
                    props.onCurrencyChange(code);
                    flashCurrency();
                  }}
                />
              </Row>
              <LinkRow title="Advisor memory" sub="What the advisor remembers about your goals" action="Review" href="/settings/advisor-memory" />
              <LinkRow title="Assistant access" sub="Tokens, approvals and changes by outside assistants" action="Manage" href="/settings/assistant-access" />
            </Section>

            <Section id="plan" style={styles.plan}>
              <View style={styles.planText}>
                <H2>{`Plan · ${props.planLabel}`}</H2>
                <Text style={[t.body2, { marginTop: 4 }]}>
                  {props.plus
                    ? 'Covers you and your partner.'
                    : 'Plus adds the full advisor, more than one bank per person, and push nudges.'}
                </Text>
              </View>
              <Button
                label={props.plus ? 'View plan' : 'See Plus'}
                variant={props.plus ? 'secondary' : 'primary'}
                onPress={() => router.push('/paywall')}
              />
            </Section>

            <Section id="account">
              <SectionHeader title="Your account" />
              <Row title="Name and email" sub={[name, props.userEmail].filter(Boolean).join(' · ')}>
                <Button label="Change" variant="secondary" accessibilityLabel="Change your name or email" onPress={() => setAccountOpen(true)} />
              </Row>
              <Row title="Password" sub="The password you sign in with">
                <Button label="Change" variant="secondary" accessibilityLabel="Change your password" onPress={() => setAccountOpen(true)} />
              </Row>
              <Row title="Log out" sub="On this browser only">
                <Button label="Log out" variant="destructive" icon="log-out-outline" onPress={props.onLogout} />
              </Row>
              <Row title="Delete account" sub="Removes your data. You are asked to confirm first.">
                <Button label="Delete" variant="destructive" accessibilityLabel="Delete account" onPress={() => setAccountOpen(true)} />
              </Row>
            </Section>

            {showNav ? null : <Text style={[t.micro, { textAlign: 'center' }]}>CoupleFlow v1.0.0</Text>}
          </View>
        </View>
      </Page>

      {accountOpen ? (
        <Sheet title="Your account" onClose={closeAccount}>
          {/* The same forms the phone's Account screen uses, deleting with its typed confirmation included. */}
          <AccountForms
            onProfileSaved={(profile) => {
              props.onProfileSaved(profile);
              refreshHousehold();
            }}
            onDeleted={props.onAccountDeleted}
          />
        </Sheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  layout: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  // The list stays in view while the cards scroll past it.
  nav: { width: 200, gap: 2, position: 'sticky' as 'relative', top: 0 },
  navItem: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 10 },
  navItemOn: { backgroundColor: web.accentSoft },
  navItemHover: { backgroundColor: web.surface2 },
  navPill: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: 999, backgroundColor: web.warnSoft },
  navPillText: { color: web.warn, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  version: { paddingHorizontal: 12, marginTop: 16 },
  sections: { flex: 1, minWidth: 0, gap: 20 },

  // Clear of the top edge when the section list scrolls a card into view.
  sectionAnchor: { scrollMarginTop: 16 } as ViewStyle,
  sectionCard: { paddingBottom: 8 },
  sectionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 },
  headerText: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  h3: { color: web.text2, fontSize: 13, lineHeight: 18, fontWeight: '600', paddingTop: 14, paddingBottom: 4, borderTopWidth: 1, borderTopColor: web.line },

  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 8, paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line },
  rowText: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 2 },
  rowControl: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, maxWidth: '100%' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  appearance: { minWidth: 236 },

  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 16, borderTopWidth: 1, borderTopColor: web.line },
  switchRowNarrow: { flexDirection: 'column', alignItems: 'stretch', gap: 0 },
  switchMain: { flex: 1, minWidth: 0 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  noteNarrow: { flexWrap: 'wrap', paddingBottom: 6 },
  fold: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: web.line },
  foldTitle: { flex: 1, minWidth: 0 },
  footnote: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line },
  more: { paddingVertical: 12, borderTopWidth: 1, borderTopColor: web.line, alignItems: 'flex-start' },
  groupState: { paddingVertical: 12 },

  members: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 6, marginBottom: 16 },
  member: { flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderColor: web.border, borderRadius: 10 },
  memberPending: { borderStyle: 'dashed', borderColor: web.dash },
  memberText: { flex: 1, minWidth: 0, gap: 2 },
  pendingLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 2 },

  plan: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16, paddingBottom: 22 },
  planText: { flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0 },
  profile: { paddingVertical: 14, paddingHorizontal: 16 },
});
