import React, { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Alert,
  RefreshControl,
  ActivityIndicator,
  Platform,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import GradientBackground from '@/components/GradientBackground';
import { BackButton } from '@/components/BackButton';
import { SkeletonStack } from '@/components/Skeleton';
import { colors, spacing, radius, typography, glassEffects } from '@/utils/design-system';
import {
  fetchAssistantTokens,
  createAssistantToken,
  revokeAssistantToken,
  fetchAssistantProposals,
  resolveAssistantProposal,
  fetchAssistantChanges,
  type AssistantToken,
  type AssistantTokenScope,
  type AssistantProposal,
  type AssistantChange,
} from '../../utils/api';

// Tint alphas appended to token colours: ~12% for chip fills, ~8% for quiet buttons.
const TINT_12 = '1f';
const TINT_08 = '14';

const MAX_LABEL = 80;

/** "2 min ago", "yesterday", or a short date. */
export function timeAgo(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'never';
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const mins = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const OUTCOME: Record<AssistantChange['outcome'], { label: string; color: string }> = {
  applied: { label: 'Done', color: colors.success },
  approved: { label: 'Approved', color: colors.success },
  pending: { label: 'Waiting', color: colors.warning },
  declined: { label: 'Declined', color: colors.textMuted },
  failed: { label: 'Not done', color: colors.error },
};

function ScopeChip({ scope }: { scope: AssistantTokenScope }) {
  const write = scope === 'write';
  const color = write ? colors.warning : colors.textMuted;
  return (
    <View style={[styles.chip, { backgroundColor: `${color}${TINT_12}` }]}>
      <Ionicons name={write ? 'create-outline' : 'eye-outline'} size={12} color={color} />
      <Text style={[styles.chipText, { color }]}>{write ? 'Can make changes' : 'Read only'}</Text>
    </View>
  );
}

function SectionTitle({ title, count }: { title: string; count?: number }) {
  return (
    <View style={styles.sectionRow} accessibilityRole="header">
      <Text style={styles.sectionTitle}>{title}</Text>
      {count ? (
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      ) : null}
    </View>
  );
}

function ScopeOption({
  selected,
  icon,
  title,
  body,
  onPress,
}: {
  selected: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.scopeOption, selected && styles.scopeOptionSelected]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${body}`}
    >
      <Ionicons name={icon} size={18} color={selected ? colors.primary2 : colors.textMuted} />
      <View style={styles.flex}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowMeta}>{body}</Text>
      </View>
      <Ionicons
        name={selected ? 'radio-button-on' : 'radio-button-off'}
        size={18}
        color={selected ? colors.primary2 : colors.textDark}
      />
    </TouchableOpacity>
  );
}

export default function AssistantAccessScreen() {
  const [tokens, setTokens] = useState<AssistantToken[]>([]);
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const [changes, setChanges] = useState<AssistantChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [scope, setScope] = useState<AssistantTokenScope>('read');
  const [creating, setCreating] = useState(false);
  // The value of a token just created. It is held here only, and only until dismissed.
  const [fresh, setFresh] = useState<{ label: string; value: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, p, c] = await Promise.all([
        fetchAssistantTokens(),
        fetchAssistantProposals(),
        fetchAssistantChanges(),
      ]);
      setTokens((t?.tokens ?? []).filter((x) => !x.revoked_at));
      setProposals(p?.proposals ?? []);
      setChanges(c?.changes ?? []);
      setError(false);
    } catch (err) {
      console.error('Error loading assistant access:', err);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // Loads on arrival and again on return, so an approval made elsewhere is not shown as waiting.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const resolve = useCallback(
    async (proposal: AssistantProposal, approve: boolean) => {
      setBusyId(proposal.id);
      try {
        await resolveAssistantProposal(proposal.id, approve);
      } catch (err) {
        console.error('Failed to resolve proposal:', err);
        Alert.alert(
          approve ? "Couldn't make that change" : "Couldn't decline",
          approve ? 'Nothing else was changed. Pull down to refresh and check.' : 'Try again.',
        );
      } finally {
        setBusyId(null);
        await load();
      }
    },
    [load],
  );

  const create = useCallback(async () => {
    const name = label.trim();
    if (!name) {
      Alert.alert('Name the token', 'Give it the name of the assistant that will use it.');
      return;
    }
    setCreating(true);
    try {
      const made = await createAssistantToken(name, scope);
      setFresh({ label: made.label, value: made.token });
      setCopied(false);
      setFormOpen(false);
      setLabel('');
      setScope('read');
      await load();
    } catch (err) {
      console.error('Failed to create token:', err);
      Alert.alert("Couldn't create the token", 'You can have up to 10. Revoke one you no longer use, then try again.');
    } finally {
      setCreating(false);
    }
  }, [label, scope, load]);

  const copyFresh = useCallback(async () => {
    if (!fresh) return;
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(fresh.value);
        setCopied(true);
      } else {
        // No clipboard module is installed; the share sheet offers Copy.
        await Share.share({ message: fresh.value });
      }
    } catch (err) {
      console.error('Copy failed:', err);
      Alert.alert("Couldn't copy", 'Press and hold the token to select it.');
    }
  }, [fresh]);

  const revoke = useCallback(
    (token: AssistantToken) => {
      Alert.alert(
        `Revoke ${token.label || 'this token'}?`,
        'The assistant using it stops working at once. This cannot be undone; you can create a new token.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Revoke',
            style: 'destructive',
            onPress: async () => {
              setBusyId(token.id);
              try {
                await revokeAssistantToken(token.id);
              } catch (err) {
                console.error('Failed to revoke token:', err);
                Alert.alert("Couldn't revoke", 'The token still works. Try again.');
              } finally {
                setBusyId(null);
                await load();
              }
            },
          },
        ],
      );
    },
    [load],
  );

  return (
    <GradientBackground variant="bgDarkPurple" style={styles.flex}>
      <SafeAreaView style={styles.flex}>
        <View style={styles.headerRow}>
          <BackButton fallback="/(tabs)/settings" color={colors.primary2} size={20} />
          <Text style={styles.headerTitle} numberOfLines={1}>
            Assistant access
          </Text>
          <View style={styles.headerSpacer}>
            {refreshing && <ActivityIndicator color={colors.primary2} size="small" />}
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.container}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary2}
              colors={[colors.primary2]}
            />
          }
        >
          <Text style={styles.intro}>
            {"Let an outside assistant read your household's numbers, or also make changes for you. " +
              'Budget, limit and plan changes always wait here for your OK.'}
          </Text>

          {loading ? (
            <View style={styles.card}>
              <SkeletonStack count={4} height={14} gap={spacing.md} />
            </View>
          ) : error ? (
            <View style={[styles.card, styles.centered]}>
              <Ionicons name="alert-circle-outline" size={28} color={colors.error} />
              <Text style={styles.rowTitle}>{"Couldn't load assistant access"}</Text>
              <Text style={styles.rowMeta}>Check your connection and try again.</Text>
              <TouchableOpacity style={styles.quietBtn} onPress={load} accessibilityRole="button">
                <Text style={styles.quietBtnText}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {proposals.length > 0 && (
                <View>
                  <SectionTitle title="Waiting for your OK" count={proposals.length} />
                  {proposals.map((p) => (
                    <View key={p.id} style={[styles.card, styles.proposalCard]}>
                      <Text style={styles.rowTitle}>{p.summary}</Text>
                      <Text style={styles.rowMeta}>
                        {p.token_label || 'An assistant'} · {timeAgo(p.created_at)}
                      </Text>
                      <View style={styles.actionsRow}>
                        <TouchableOpacity
                          style={[styles.primaryBtn, busyId === p.id && styles.dim]}
                          disabled={busyId === p.id}
                          onPress={() => resolve(p, true)}
                          accessibilityRole="button"
                          accessibilityLabel={`Approve: ${p.summary}`}
                        >
                          {busyId === p.id ? (
                            <ActivityIndicator color="#ffffff" size="small" />
                          ) : (
                            <Text style={styles.primaryBtnText}>Approve</Text>
                          )}
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.quietBtn, busyId === p.id && styles.dim]}
                          disabled={busyId === p.id}
                          onPress={() => resolve(p, false)}
                          accessibilityRole="button"
                          accessibilityLabel={`Decline: ${p.summary}`}
                        >
                          <Text style={styles.quietBtnText}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <SectionTitle title="Connected assistants" />

              {tokens.length === 0 && !fresh && !formOpen && (
                <View style={styles.card}>
                  <Text style={styles.rowMeta}>No assistant is connected. Create a token to connect one.</Text>
                </View>
              )}

              {tokens.map((tok) => (
                <View key={tok.id} style={[styles.card, busyId === tok.id && styles.dim]}>
                  <View style={styles.spread}>
                    <Text style={[styles.rowTitle, styles.flex]} numberOfLines={2}>
                      {tok.label || 'Unnamed token'}
                    </Text>
                    <ScopeChip scope={tok.scope} />
                  </View>
                  <View style={styles.spread}>
                    <Text style={[styles.rowMeta, styles.flex]}>
                      {tok.last_used_at ? `Used ${timeAgo(tok.last_used_at)}` : 'Not used yet'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => revoke(tok)}
                      disabled={busyId === tok.id}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Revoke ${tok.label || 'token'}`}
                    >
                      <Text style={styles.revokeText}>Revoke</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}

              {/* A new token's value takes the place of the form, so it is in view when it appears. */}
              {fresh ? (
                <View style={[styles.card, styles.freshCard]}>
                  <Text style={styles.rowTitle}>Token for {fresh.label}</Text>
                  <Text style={styles.rowMeta}>
                    Copy it into the assistant now. It is not shown again, and anyone who has it can use it.
                  </Text>
                  <Text style={styles.tokenValue} selectable accessibilityLabel="The new token">
                    {fresh.value}
                  </Text>
                  <View style={styles.actionsRow}>
                    <TouchableOpacity style={styles.primaryBtn} onPress={copyFresh} accessibilityRole="button">
                      <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color="#ffffff" />
                      <Text style={styles.primaryBtnText}>{copied ? 'Copied' : 'Copy'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quietBtn} onPress={() => setFresh(null)} accessibilityRole="button">
                      <Text style={styles.quietBtnText}>{"I've saved it"}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              
              ) : formOpen ? (
                <View style={styles.card}>
                  <Text style={styles.fieldLabel}>Name</Text>
                  <TextInput
                    style={styles.input}
                    value={label}
                    onChangeText={setLabel}
                    placeholder="Hermes"
                    placeholderTextColor={colors.textDark}
                    maxLength={MAX_LABEL}
                    autoCapitalize="words"
                    autoCorrect={false}
                    returnKeyType="done"
                    accessibilityLabel="Token name"
                  />
                  <View accessibilityRole="radiogroup" style={styles.scopeGroup}>
                    <ScopeOption
                      selected={scope === 'read'}
                      icon="eye-outline"
                      title="Read only"
                      body="Sees balances, transactions, budgets and bills. Changes nothing."
                      onPress={() => setScope('read')}
                    />
                    <ScopeOption
                      selected={scope === 'write'}
                      icon="create-outline"
                      title="Can make changes"
                      body="Also adds goals, bills and categories, and recategorises. Budgets, limits and plans wait for your OK. Never deletes."
                      onPress={() => setScope('write')}
                    />
                  </View>
                  <View style={styles.actionsRow}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, creating && styles.dim]}
                      disabled={creating}
                      onPress={create}
                      accessibilityRole="button"
                    >
                      {creating ? (
                        <ActivityIndicator color="#ffffff" size="small" />
                      ) : (
                        <Text style={styles.primaryBtnText}>Create token</Text>
                      )}
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.quietBtn}
                      onPress={() => setFormOpen(false)}
                      accessibilityRole="button"
                    >
                      <Text style={styles.quietBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.addBtn}
                  onPress={() => setFormOpen(true)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <Ionicons name="add" size={18} color={colors.primary2} />
                  <Text style={styles.addBtnText}>New access token</Text>
                </TouchableOpacity>
              )}

              <SectionTitle title="Recent changes" />
              {changes.length === 0 ? (
                <View style={styles.card}>
                  <Text style={styles.rowMeta}>Changes an assistant makes or proposes are listed here.</Text>
                </View>
              ) : (
                changes.map((c) => {
                  const o = OUTCOME[c.outcome] ?? OUTCOME.failed;
                  return (
                    <View key={c.id} style={styles.card}>
                      <View style={styles.spread}>
                        <Text style={[styles.changeText, styles.flex]}>{c.summary || c.tool}</Text>
                        <View style={[styles.chip, { backgroundColor: `${o.color}${TINT_12}` }]}>
                          <Text style={[styles.chipText, { color: o.color }]}>{o.label}</Text>
                        </View>
                      </View>
                      <Text style={styles.rowMeta}>
                        {c.token_label || 'An assistant'} · {timeAgo(c.created_at)}
                      </Text>
                    </View>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </GradientBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxxl * 2,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  headerTitle: {
    ...typography.h3,
    color: colors.text,
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: { width: 40, alignItems: 'center', justifyContent: 'center' },
  intro: {
    ...typography.small,
    color: colors.textMuted,
    marginBottom: spacing.sm,
  },

  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  sectionTitle: { ...typography.smallBold, color: colors.textMuted },
  countBadge: {
    backgroundColor: `${colors.warning}${TINT_12}`,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  countText: { ...typography.caption, fontWeight: '700', color: colors.warning },

  card: {
    ...glassEffects.glass,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  centered: { alignItems: 'center', gap: spacing.sm, padding: spacing.xl },
  proposalCard: { borderColor: colors.warning, borderWidth: 1 },
  freshCard: { borderColor: colors.primary2, borderWidth: 1 },
  dim: { opacity: 0.5 },
  spread: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  rowTitle: { ...typography.bodyBold, color: colors.text },
  changeText: { ...typography.small, color: colors.text },
  rowMeta: { ...typography.caption, color: colors.textMuted },

  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.full,
    flexShrink: 0,
  },
  chipText: { ...typography.caption, fontWeight: '700' },

  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 44,
    minWidth: 104,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  primaryBtnText: { ...typography.smallBold, color: '#ffffff' },
  quietBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: `${colors.primary2}${TINT_08}`,
    borderWidth: 1,
    borderColor: colors.borderGlass,
  },
  quietBtnText: { ...typography.smallBold, color: colors.text },
  revokeText: { ...typography.smallBold, color: colors.error },

  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderGlass,
    backgroundColor: `${colors.primary2}${TINT_08}`,
  },
  addBtnText: { ...typography.smallBold, color: colors.primary2 },

  fieldLabel: { ...typography.caption, color: colors.textMuted },
  input: {
    ...typography.body,
    color: colors.text,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.glassLight,
  },
  scopeGroup: { gap: spacing.sm, marginTop: spacing.sm },
  scopeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scopeOptionSelected: { borderColor: colors.primary2, backgroundColor: `${colors.primary2}${TINT_08}` },

  tokenValue: {
    ...typography.small,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    color: colors.text,
    backgroundColor: colors.glassLight,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
});
