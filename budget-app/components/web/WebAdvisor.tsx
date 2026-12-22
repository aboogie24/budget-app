// components/web/WebAdvisor.tsx
//
// The Advisor page of the web app: one conversation with the composer beneath it, and beside
// it the past conversations, what the advisor can see and what it remembers. Anything the
// advisor wants to change waits in an approval card; nothing is applied until Approve.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextStyle, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import Markdown from 'react-native-markdown-display';
import { useEntitlements } from '@/hooks/useEntitlements';
import { fetchAdvisorMemories, getLinkedAccountStatus, type AdvisorMemory } from '@/utils/api';
import { atAiCap, isPlus } from '@/utils/entitlements';
import { CONTENT_READING_WIDTH, web } from '@/utils/webLayout';
import { allowance, allowanceLine, conversationTitle, seeRows, starterPrompts, type Allowance, type LinkedBank, type SeeRow } from './advisorModel';
import { formatRelativeDay } from './format';
import { useHousehold } from './household';
import {
  Banner,
  BudgetBar,
  Button,
  Card,
  Columns,
  EmptyState,
  H1,
  H2,
  IconButton,
  InlineError,
  Page,
  PageHeader,
  Sheet,
  Skeleton,
  StatusTag,
  TextLink,
  col,
  t,
  useNarrow,
} from './ui';
import { useAdvisorChat, type AdvisorAction, type AdvisorConversation, type AdvisorMessage } from './useAdvisorChat';

/** Props React Native's types do not list but react-native-web passes to the DOM. */
const dom = (props: Record<string, unknown>) => props as object;

const PAYWALL = '/paywall?reason=ai_message_budget' as Href;
const LIST_PREVIEW = 8;

/** Markdown marks read badly aloud; the live region gets the words only. */
function spoken(markdown: string): string {
  return markdown.replace(/[*_`#>|]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
}

// ─── Messages ───────────────────────────────────────────────────

/** Memoised: while a reply streams in, the finished bubbles above it are not drawn again. */
const Bubble = React.memo(function Bubble({ message, narrow }: { message: AdvisorMessage; narrow: boolean }) {
  if (message.role === 'user') {
    return (
      <View style={[styles.userBubble, narrow && styles.userBubbleNarrow]}>
        <Text style={styles.hidden}>You asked: </Text>
        <Text style={[styles.userText, narrow && { fontSize: 15 }]}>{message.content}</Text>
      </View>
    );
  }
  return <Reply text={message.content} narrow={narrow} />;
});

function Reply({ text, narrow, replying }: { text: string; narrow: boolean; replying?: boolean }) {
  return (
    <View style={[styles.reply, narrow && styles.replyNarrow]}>
      {narrow ? null : (
        <View aria-hidden style={styles.replyMark}>
          <Ionicons name="chatbox-outline" size={17} color={web.linkStrong} />
        </View>
      )}
      <View style={styles.replyBody}>
        <Text style={styles.hidden}>Advisor: </Text>
        <Markdown style={markdown}>{text}</Markdown>
        {replying ? <Text style={t.meta}>Still replying</Text> : null}
      </View>
    </View>
  );
}

// ─── Approval card ──────────────────────────────────────────────

function ApprovalCard({
  action,
  busy,
  locked,
  narrow,
  onApprove,
  onChange,
  onDecline,
}: {
  action: AdvisorAction;
  /** This card's request is in flight. */
  busy: boolean;
  /** Another card's request is in flight. */
  locked: boolean;
  narrow: boolean;
  onApprove: () => void;
  onChange: () => void;
  onDecline: () => void;
}) {
  if (action.status !== 'pending') {
    const approved = action.status === 'approved';
    const failed = action.status === 'failed';
    const line = approved
      ? action.note || 'Done. The change is made.'
      : failed
        ? `This could not be done.${action.note ? ` ${action.note}.` : ''}`
        : 'Not now. Nothing was changed.';
    return (
      <View role="status" style={[styles.approval, styles.settled, approved && styles.settledDone, failed && styles.settledFailed]}>
        <Ionicons
          name={approved ? 'checkmark-circle' : failed ? 'alert-circle-outline' : 'remove-circle-outline'}
          size={18}
          color={approved ? web.pos : failed ? web.neg : web.muted}
        />
        <View style={styles.flexText}>
          <Text style={[t.body, t.strong]}>{action.summary}</Text>
          <Text style={[t.meta, approved && t.pos, failed && t.neg, (approved || failed) && t.strong]}>{line}</Text>
        </View>
      </View>
    );
  }
  const off = busy || locked;
  return (
    <View role="group" aria-label={`Advisor wants to: ${action.summary}`} style={styles.approval}>
      <Text style={[t.label, { color: web.linkStrong, letterSpacing: 0.7 }]}>Advisor wants to</Text>
      <Text style={[t.body, t.strong, { fontSize: narrow ? 15 : 16, lineHeight: 22, marginTop: 4 }]}>{action.summary}</Text>
      <Text style={[t.meta, { color: web.text2 }]}>Nothing changes until you approve.</Text>
      <View style={styles.approvalButtons}>
        <Button label="Approve" onPress={onApprove} loading={busy} disabled={locked} accessibilityLabel={`Approve: ${action.summary}`} style={narrow && styles.grow} />
        <Button label="Change" variant="secondary" onPress={onChange} disabled={off} accessibilityLabel={`Change: ${action.summary}`} style={narrow && styles.grow} />
        <Button label="Not now" variant="text" onPress={onDecline} disabled={off} accessibilityLabel={`Not now: ${action.summary}`} style={narrow && styles.grow} />
      </View>
      {action.problem ? (
        <Text role="alert" style={[t.meta, t.neg, { marginTop: 8 }]}>
          {action.problem}
        </Text>
      ) : null}
    </View>
  );
}

// ─── Side column ────────────────────────────────────────────────

function ConversationList({
  conversations,
  loaded,
  failed,
  activeId,
  onOpen,
  onDelete,
  onRetry,
}: {
  conversations: AdvisorConversation[];
  loaded: boolean;
  failed: boolean;
  activeId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<boolean>;
  onRetry: () => void;
}) {
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const shown = all ? conversations : conversations.slice(0, LIST_PREVIEW);

  const confirmDelete = async (id: string) => {
    setDeleting(true);
    setDeleteFailed(false);
    const ok = await onDelete(id);
    setDeleting(false);
    if (ok) setAsking(null);
    else setDeleteFailed(true);
  };

  return (
    <View role="navigation" aria-label="Conversations">
      <H2 style={[t.label, styles.listHeading]}>Conversations</H2>
      {failed ? (
        <View style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
          <InlineError message="The conversations could not be loaded." onRetry={onRetry} />
        </View>
      ) : null}
      {!loaded ? (
        <View style={{ gap: 14, padding: 10 }}>
          <Skeleton height={14} width="80%" />
          <Skeleton height={14} width="60%" />
          <Skeleton height={14} width="70%" />
        </View>
      ) : conversations.length === 0 && !failed ? (
        <EmptyState title="No conversations yet" body="Ask a question and the conversation is kept here." />
      ) : (
        shown.map((c) => {
          const title = conversationTitle(c.title);
          const current = c.id === activeId;
          if (asking === c.id) {
            return (
              <View key={c.id} style={styles.confirm}>
                <Text style={t.body}>
                  Delete <Text style={t.strong}>{title}</Text>? This cannot be undone.
                </Text>
                <View style={styles.confirmButtons}>
                  <Button label="Delete" variant="destructive" small loading={deleting} onPress={() => confirmDelete(c.id)} accessibilityLabel={`Delete conversation: ${title}`} />
                  <Button label="Keep" variant="text" small disabled={deleting} onPress={() => setAsking(null)} />
                </View>
                {deleteFailed ? (
                  <Text role="alert" style={[t.meta, t.neg]}>
                    It could not be deleted. Try again.
                  </Text>
                ) : null}
              </View>
            );
          }
          return (
            <View key={c.id} style={styles.convoRow}>
              <Pressable
                onPress={() => onOpen(c.id)}
                accessibilityRole="link"
                accessibilityLabel={`${title}, ${formatRelativeDay(c.updated_at)}`}
                {...dom({ 'aria-current': current ? 'page' : undefined })}
                style={({ hovered }: any) => [styles.convoLink, current && styles.convoCurrent, hovered && !current && styles.hover]}
              >
                <Text style={[t.body, current ? t.strong : t.medium]} numberOfLines={1}>
                  {title}
                </Text>
                <Text style={t.micro}>{formatRelativeDay(c.updated_at)}</Text>
              </Pressable>
              <IconButton
                icon="trash-outline"
                label={`Delete conversation: ${title}`}
                color={web.muted}
                onPress={() => {
                  setDeleteFailed(false);
                  setAsking(c.id);
                }}
              />
            </View>
          );
        })
      )}
      {conversations.length > LIST_PREVIEW ? (
        <View style={{ paddingHorizontal: 10, paddingTop: 6, minHeight: 36, justifyContent: 'center' }}>
          <TextLink small label={all ? 'Show fewer' : `Show all ${conversations.length}`} onPress={() => setAll(!all)} />
        </View>
      ) : null}
    </View>
  );
}

function CanSee({ rows, failed, isCouple, onRetry, onManage, onLink }: { rows: SeeRow[] | null; failed: boolean; isCouple: boolean; onRetry: () => void; onManage: () => void; onLink: () => void }) {
  const broken = rows ? rows.filter((r) => r.broken) : [];
  return (
    <Card pad={18}>
      <H2 style={{ fontSize: 15 }}>What it can see</H2>
      <Text style={[t.meta, { marginTop: 2 }]}>{isCouple ? 'Banks linked to your household.' : 'Your linked banks.'}</Text>
      {rows === null && failed ? (
        <View style={{ marginTop: 10 }}>
          <InlineError message="The bank links could not be checked." onRetry={onRetry} />
        </View>
      ) : rows === null ? (
        <View style={{ gap: 12, marginTop: 14 }}>
          <Skeleton height={14} width="85%" />
          <Skeleton height={14} width="65%" />
        </View>
      ) : rows.length === 0 ? (
        <>
          <Text style={[t.body2, { marginTop: 10 }]}>No bank is linked, so the advisor works from what has been entered by hand.</Text>
          <View style={styles.cardLink}>
            <TextLink label="Link a bank" onPress={onLink} />
          </View>
        </>
      ) : (
        <>
          {broken.length > 0 ? (
            <View role="status" style={styles.seeWarning}>
              <Ionicons name="alert-circle-outline" size={18} color={web.warn} />
              <Text style={[t.meta, styles.flexText, { color: web.text }]}>
                {broken.length === 1 ? `${broken[0].name} needs you to sign in again.` : `${broken.length} banks need you to sign in again.`} Answers may use old figures
                from {broken.length === 1 ? 'it' : 'them'}.
              </Text>
            </View>
          ) : null}
          <View style={{ marginTop: 8 }}>
            {rows.map((row, i) => (
              <View key={row.id} style={[styles.seeRow, i > 0 && styles.rule]}>
                <Text style={[t.body, styles.flexText]} numberOfLines={1}>
                  {row.name}
                </Text>
                <Text style={[t.meta, t.strong, { color: row.tone === 'pos' ? web.pos : row.tone === 'warn' ? web.warn : web.muted }]}>{row.state}</Text>
              </View>
            ))}
          </View>
          <View style={styles.cardLink}>
            <TextLink label={broken.length > 0 ? 'Reconnect' : 'Manage bank links'} onPress={onManage} />
          </View>
        </>
      )}
    </Card>
  );
}

function Remembers({ memories, onEdit }: { memories: AdvisorMemory[]; onEdit: () => void }) {
  const shown = memories.slice(0, 5);
  return (
    <Card pad={18}>
      <H2 style={{ fontSize: 15 }}>What it remembers</H2>
      <View role="list" style={{ gap: 6, marginTop: 10 }}>
        {shown.map((m) => (
          <View key={m.id} role="listitem" style={styles.memory}>
            <Text aria-hidden style={t.body2}>
              •
            </Text>
            <Text style={[t.body2, styles.flexText]}>{m.fact}</Text>
          </View>
        ))}
      </View>
      {memories.length > shown.length ? <Text style={[t.meta, { marginTop: 6 }]}>And {memories.length - shown.length} more.</Text> : null}
      <View style={styles.cardLink}>
        <TextLink label="Edit or clear memory" onPress={onEdit} />
      </View>
    </Card>
  );
}

function AllowanceCard({ a, onPlus }: { a: Allowance; onPlus: () => void }) {
  return (
    <View style={styles.allowance}>
      <H2 style={{ fontSize: 15 }}>{a.period === 'week' ? 'Free advisor this week' : 'Free advisor'}</H2>
      <Text style={[t.body2, t.num, { marginTop: 4 }]}>{allowanceLine(a)}</Text>
      <View style={{ marginTop: 10 }}>
        <BudgetBar pct={a.pct} tone="accent" label={`${a.used} of ${a.limit} free questions used`} />
      </View>
      <View style={styles.cardLink}>
        <TextLink label="See what Plus adds" onPress={onPlus} />
      </View>
    </View>
  );
}

// ─── Composer ───────────────────────────────────────────────────

function Composer({
  value,
  onChange,
  onSend,
  replying,
  prompts,
  narrow,
  inputRef,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  replying: boolean;
  prompts: string[];
  narrow: boolean;
  inputRef: React.RefObject<TextInput | null>;
}) {
  const [focused, setFocused] = useState(false);
  const canSend = value.trim().length > 0 && !replying;

  // The box grows with what is typed, up to a few lines, and shrinks again when it is cleared.
  useEffect(() => {
    const el = inputRef.current as unknown as HTMLTextAreaElement | null;
    if (!el?.style || typeof el.scrollHeight !== 'number') return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value, inputRef]);

  return (
    <View>
      <View style={styles.prompts}>
        {prompts.map((p) => (
          <Pressable
            key={p}
            onPress={() => {
              onChange(p);
              inputRef.current?.focus();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Use this question: ${p}`}
            style={({ hovered }: any) => [styles.prompt, narrow && { minHeight: 44 }, hovered && styles.hover]}
          >
            <Text style={[t.body, { color: web.text2 }]}>{p}</Text>
          </Pressable>
        ))}
      </View>
      <View style={[styles.inputBox, focused && styles.inputBoxFocused]}>
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChange}
          multiline
          {...dom({ rows: 1 })}
          maxLength={2000}
          accessibilityLabel="Ask the advisor"
          placeholder={narrow ? 'Ask about your money' : 'Ask about spending, bills, goals or what-ifs'}
          placeholderTextColor={web.muted}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // Enter sends; Shift+Enter (and Enter while composing in an input method) makes a new line.
          onKeyPress={(e: any) => {
            const key = e.nativeEvent || {};
            if (key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
            e.preventDefault?.();
            if (canSend) onSend();
          }}
          style={[styles.input, narrow && { fontSize: 16 }]}
        />
        <Pressable
          onPress={canSend ? onSend : undefined}
          accessibilityRole="button"
          accessibilityLabel="Send"
          aria-disabled={!canSend || undefined}
          style={({ hovered }: any) => [styles.send, hovered && canSend && { backgroundColor: web.accentHover }, !canSend && styles.off]}
        >
          <Ionicons name="arrow-up" size={18} color={web.onAccent} />
        </Pressable>
      </View>
      {replying ? (
        <Text role="status" style={[t.meta, { marginTop: 8, color: web.text2 }]}>
          The advisor is replying. You can send again when it finishes.
        </Text>
      ) : null}
      <Text style={[t.micro, { marginTop: 8 }]}>
        {narrow ? 'Can be wrong. Not professional financial advice.' : 'The advisor can be wrong. It explains your own data and is not professional financial advice.'}
      </Text>
    </View>
  );
}

/** Takes the composer's place when the free allowance is used up. */
function LimitPanel({ a, onPlus }: { a: Allowance | null; onPlus: () => void }) {
  return (
    <View role="status" style={styles.allowance}>
      <H2 style={{ fontSize: 15 }}>{!a || a.period === 'week' ? 'Free advisor this week' : 'Free advisor'}</H2>
      <Text style={[t.body2, t.num, { marginTop: 4 }]}>
        {a ? `You have used all ${a.limit} free questions for this ${a.period}.` : 'You have used the free questions for this week.'} Everything else in CoupleFlow still
        works.
      </Text>
      <Button label="See what Plus adds" onPress={onPlus} style={{ marginTop: 12 }} />
    </View>
  );
}

// ─── Page ───────────────────────────────────────────────────────

export default function WebAdvisor() {
  const router = useRouter();
  const narrow = useNarrow();
  const household = useHousehold();
  const { entitlements, plan, refresh: refreshEntitlements } = useEntitlements();
  // The free allowance only: a Plus household never sees the free panel.
  const capped = !isPlus(plan) && atAiCap(entitlements);
  const chat = useAdvisorChat({ plan, entitlements, refreshEntitlements });
  const { loadConversations, send } = chat;

  const [draft, setDraft] = useState('');
  const [banks, setBanks] = useState<SeeRow[] | null>(null);
  const [banksFailed, setBanksFailed] = useState(false);
  const [memories, setMemories] = useState<AdvisorMemory[]>([]);
  const [sheet, setSheet] = useState(false);
  const inputRef = useRef<TextInput | null>(null);
  const endRef = useRef<View | null>(null);

  const loadBanks = useCallback(() => {
    setBanksFailed(false);
    getLinkedAccountStatus()
      .then((data: unknown) => setBanks(seeRows(data as LinkedBank[])))
      .catch(() => setBanksFailed(true));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadConversations();
      loadBanks();
      // Memory is a nicety: when it cannot be read, the card is simply left out.
      fetchAdvisorMemories()
        .then((res) => setMemories(Array.isArray(res?.memories) ? res.memories : []))
        .catch(() => {});
    }, [loadConversations, loadBanks]),
  );

  // A question handed over by another screen opens a fresh conversation and is sent once.
  const params = useLocalSearchParams<{ seed?: string | string[] }>();
  const seed = Array.isArray(params.seed) ? params.seed[0] : params.seed;
  const sentSeed = useRef<string | null>(null);
  useEffect(() => {
    if (!seed || sentSeed.current === seed || !chat.listLoaded) return;
    sentSeed.current = seed;
    send(seed, { fresh: true });
  }, [seed, chat.listLoaded, send]);

  // Keep the newest words in view as they arrive.
  const messageCount = chat.messages.length;
  const actionCount = chat.actions.length;
  useEffect(() => {
    if (messageCount === 0 && !chat.streamingText) return;
    (endRef.current as unknown as HTMLElement | null)?.scrollIntoView?.({ block: 'end' });
  }, [messageCount, actionCount, chat.streamingText, chat.failure]);

  const submit = () => {
    const text = draft.trim();
    if (!text || chat.streaming) return;
    setDraft('');
    send(text);
  };

  const newConversation = () => {
    chat.startNew();
    setDraft('');
    setSheet(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const openConversation = (id: string) => {
    setSheet(false);
    chat.openConversation(id);
  };

  // "Change" has no call of its own: the request to the advisor is started in the composer,
  // and the card keeps waiting, so nothing is applied or dropped by pressing it.
  const changeAction = (action: AdvisorAction) => {
    setDraft(`Instead of "${action.summary}", `);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const active = chat.conversations.find((c) => c.id === chat.activeId);
  const title = conversationTitle(active?.title);
  const a = useMemo(() => allowance(entitlements?.ai_message_budget), [entitlements]);
  const prompts = useMemo(() => starterPrompts(household.isCouple), [household.isCouple]);
  const brokenBanks = banks ? banks.filter((b) => b.broken).length : 0;
  const empty = chat.messages.length === 0 && !chat.streaming && !chat.messagesLoading && !chat.messagesFailed && !chat.failure && chat.actions.length === 0;
  const goPlus = () => router.push(PAYWALL);

  const side = (
    <>
      <Card pad={0} style={styles.listCard}>
        <ConversationList
          conversations={chat.conversations}
          loaded={chat.listLoaded}
          failed={chat.listFailed}
          activeId={chat.activeId}
          onOpen={openConversation}
          onDelete={chat.deleteConversation}
          onRetry={loadConversations}
        />
      </Card>
      <CanSee
        rows={banks}
        failed={banksFailed}
        isCouple={household.isCouple}
        onRetry={loadBanks}
        onManage={() => router.push('/linked-accounts' as Href)}
        onLink={() => router.push('/link-account' as Href)}
      />
      {memories.length > 0 ? <Remembers memories={memories} onEdit={() => router.push('/settings/advisor-memory' as Href)} /> : null}
      {a && !capped && !isPlus(plan) ? <AllowanceCard a={a} onPlus={goPlus} /> : null}
    </>
  );

  const conversation = (
    <View role="region" aria-label="Conversation" style={narrow ? styles.conversationNarrow : [col(3, 540), styles.conversation]}>
      <View style={[styles.conversationHead, narrow && styles.conversationHeadNarrow]}>
        <H2 style={styles.flexText}>{title}</H2>
      </View>

      <View role="log" aria-label="Messages" {...dom({ 'aria-live': 'off' })} style={[styles.messages, narrow && styles.messagesNarrow]}>
        {chat.messagesLoading ? (
          <View aria-label="Loading the conversation" style={{ gap: 14 }}>
            <Skeleton height={44} width="60%" radius={14} style={{ alignSelf: 'flex-end' }} />
            <Skeleton height={16} width="85%" />
            <Skeleton height={16} width="70%" />
          </View>
        ) : null}
        {chat.messagesFailed && chat.activeId ? (
          <InlineError message="This conversation could not be loaded." onRetry={() => chat.activeId && chat.openConversation(chat.activeId)} />
        ) : null}
        {empty ? (
          <EmptyState
            icon="chatbox-outline"
            title="Ask about your money"
            body="Answers use your own numbers. Anything the advisor wants to change waits for your approval."
          />
        ) : null}

        {chat.messages
          .filter((m) => m.role !== 'system')
          .map((m) => (
            <Bubble key={m.id} message={m} narrow={narrow} />
          ))}

        {chat.streamingText ? <Reply text={chat.streamingText} narrow={narrow} replying /> : null}
        {chat.streaming && !chat.streamingText ? (
          <View style={styles.thinking}>
            <ActivityIndicator size="small" color={web.accent} />
            <Text style={t.meta}>Thinking</Text>
          </View>
        ) : null}

        {chat.actions.map((action) => (
          <ApprovalCard
            key={action.action_id}
            action={action}
            narrow={narrow}
            busy={chat.resolvingId === action.action_id}
            locked={chat.resolvingId !== null && chat.resolvingId !== action.action_id}
            onApprove={() => chat.resolveAction(action, true)}
            onChange={() => changeAction(action)}
            onDecline={() => chat.resolveAction(action, false)}
          />
        ))}

        {chat.failure && !chat.failure.limit ? (
          <InlineError message="The advisor could not be reached, so that question has no answer yet." onRetry={() => chat.failure && send(chat.failure.text, { again: true })} />
        ) : null}
        {chat.failure?.limit && !capped ? (
          <Banner
            tone="warn"
            icon="alert-circle-outline"
            title="The advisor's message limit is used up for now"
            body="That question was not answered. Everything else in CoupleFlow still works, and you can ask again when the limit resets."
          />
        ) : null}
        <View ref={endRef} style={styles.end} />
      </View>

      {/* One finished reply at a time is read out; the stream itself would interrupt on every word. */}
      <Text role="status" {...dom({ 'aria-live': 'polite' })} style={styles.hidden}>
        {chat.lastReply && !chat.streaming ? `Advisor replied: ${spoken(chat.lastReply)}` : ''}
      </Text>

      <View style={[styles.composer, narrow && styles.composerNarrow]}>
        {capped ? (
          <LimitPanel a={a} onPlus={goPlus} />
        ) : (
          <Composer value={draft} onChange={setDraft} onSend={submit} replying={chat.streaming} prompts={prompts} narrow={narrow} inputRef={inputRef} />
        )}
      </View>
    </View>
  );

  if (narrow) {
    return (
      <Page maxWidth={CONTENT_READING_WIDTH} gap={10}>
        <View style={styles.narrowHeader}>
          <IconButton icon="chevron-back" label="Back to More" color={web.text} onPress={() => router.push('/more' as Href)} />
          <H1 style={styles.flexText}>Advisor</H1>
          <IconButton icon="menu-outline" label="Past conversations and what the advisor can see" color={web.text} onPress={() => setSheet(true)} />
          <IconButton icon="add" label="New conversation" color={web.text} onPress={newConversation} />
        </View>
        {brokenBanks > 0 ? <StatusTag tone="warn" icon="alert-circle-outline" label={brokenBanks === 1 ? 'A bank is out of date' : `${brokenBanks} banks are out of date`} /> : null}
        {conversation}
        {sheet ? (
          <Sheet title="Advisor" onClose={() => setSheet(false)}>
            {side}
          </Sheet>
        ) : null}
      </Page>
    );
  }

  return (
    <Page maxWidth={CONTENT_READING_WIDTH}>
      <PageHeader title="Advisor" sub="Ask about your money in plain words. Answers use your own numbers.">
        <Button label="New conversation" icon="add" onPress={newConversation} />
      </PageHeader>
      <Columns>
        {conversation}
        <View role="complementary" aria-label="What the advisor knows" style={[col(1, 290), { gap: 20 }]}>
          {side}
        </View>
      </Columns>
    </Page>
  );
}

// ─── Styles ─────────────────────────────────────────────────────

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

// Every colour the markdown library sets by default is replaced, so replies follow the scheme.
const markdown = StyleSheet.create({
  body: { color: web.text, fontSize: 14, lineHeight: 21 },
  heading1: { color: web.text, fontSize: 18, lineHeight: 24, fontWeight: '600', marginTop: 10, marginBottom: 6 },
  heading2: { color: web.text, fontSize: 16, lineHeight: 22, fontWeight: '600', marginTop: 10, marginBottom: 4 },
  heading3: { color: web.text, fontSize: 15, lineHeight: 21, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  heading4: { color: web.text, fontSize: 14, fontWeight: '600', marginTop: 8, marginBottom: 4 },
  strong: { fontWeight: '600' },
  em: { fontStyle: 'italic' },
  paragraph: { marginTop: 0, marginBottom: 10 },
  bullet_list: { marginBottom: 6 },
  ordered_list: { marginBottom: 6 },
  list_item: { marginBottom: 4, flexDirection: 'row' },
  bullet_list_icon: { color: web.muted, marginRight: 8 },
  ordered_list_icon: { color: web.muted, marginRight: 8 },
  code_inline: { backgroundColor: web.surface2, color: web.text, borderWidth: 1, borderColor: web.border, borderRadius: 4, paddingHorizontal: 4, fontFamily: MONO, fontSize: 13 },
  code_block: { backgroundColor: web.surface2, color: web.text, borderWidth: 1, borderColor: web.border, borderRadius: 8, padding: 12, marginVertical: 8, fontFamily: MONO, fontSize: 13 },
  fence: { backgroundColor: web.surface2, color: web.text, borderWidth: 1, borderColor: web.border, borderRadius: 8, padding: 12, marginVertical: 8, fontFamily: MONO, fontSize: 13 },
  blockquote: { backgroundColor: 'transparent', borderLeftWidth: 3, borderLeftColor: web.accentLine, borderColor: web.accentLine, paddingLeft: 12, marginLeft: 0, marginVertical: 6 },
  hr: { backgroundColor: web.line, height: 1, marginVertical: 12 },
  table: { borderWidth: 1, borderColor: web.border, borderRadius: 8, marginVertical: 8 },
  thead: { backgroundColor: web.surface2 },
  th: { padding: 8, fontWeight: '600' },
  td: { padding: 8 },
  tr: { borderBottomWidth: 1, borderColor: web.line },
  link: { color: web.link, textDecorationLine: 'underline' },
});

const styles = StyleSheet.create({
  flexText: { flex: 1, minWidth: 0 },
  grow: { flexGrow: 1, flexBasis: 0, alignSelf: 'stretch', paddingHorizontal: 8 },
  hover: { backgroundColor: web.surface2 },
  off: { opacity: 0.5 },
  rule: { borderTopWidth: 1, borderTopColor: web.line },
  // Read by screen readers, not drawn.
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },

  conversation: { backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 14, minHeight: 520 },
  conversationNarrow: { minHeight: 420 },
  conversationHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: web.line },
  conversationHeadNarrow: { paddingVertical: 0, paddingHorizontal: 0, paddingBottom: 6, borderBottomWidth: 0 },
  messages: { flexGrow: 1, padding: 20, gap: 18 },
  messagesNarrow: { paddingHorizontal: 0, paddingVertical: 8, gap: 14 },
  end: { height: 1, scrollMarginBottom: 240 } as unknown as ViewStyle,

  userBubble: { alignSelf: 'flex-end', maxWidth: '78%', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, borderBottomRightRadius: 4, backgroundColor: web.accent },
  userBubbleNarrow: { maxWidth: '86%', paddingHorizontal: 14 },
  userText: { color: web.onAccent, fontSize: 14, lineHeight: 20 },
  reply: { flexDirection: 'row', gap: 12, maxWidth: '92%' },
  replyNarrow: { maxWidth: '100%', padding: 16, paddingBottom: 6, backgroundColor: web.surface, borderWidth: 1, borderColor: web.border, borderRadius: 16, borderBottomLeftRadius: 4 },
  replyMark: { width: 32, height: 32, borderRadius: 10, backgroundColor: web.accentSoft, alignItems: 'center', justifyContent: 'center' },
  replyBody: { flex: 1, minWidth: 0 },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 },

  approval: { padding: 16, borderWidth: 1, borderColor: web.accentLine, borderRadius: 14, backgroundColor: web.surface2 },
  approvalButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  settled: { flexDirection: 'row', gap: 10, borderColor: web.border },
  settledDone: { borderColor: web.posLine, backgroundColor: web.posSoft },
  settledFailed: { borderColor: web.negLine, backgroundColor: web.negSoft },

  // Stays at the foot of the window while a long conversation scrolls behind it.
  composer: { position: 'sticky' as 'relative', bottom: 0, zIndex: 1, paddingTop: 12, paddingHorizontal: 20, paddingBottom: 16, borderTopWidth: 1, borderTopColor: web.line, backgroundColor: web.surface, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  composerNarrow: { paddingTop: 8, paddingHorizontal: 0, paddingBottom: 10, backgroundColor: web.bg, borderTopColor: web.border, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  prompts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  prompt: { minHeight: 40, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: web.borderStrong, backgroundColor: web.surface, justifyContent: 'center' },
  inputBox: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingVertical: 6, paddingRight: 6, paddingLeft: 14, borderWidth: 1, borderColor: web.borderStrong, borderRadius: 14, backgroundColor: web.surface },
  inputBoxFocused: { borderColor: web.accent, outlineStyle: 'solid', outlineWidth: 2, outlineColor: web.accent, outlineOffset: 2 } as unknown as ViewStyle,
  // The box around it shows the focus, so the field's own outline is not drawn.
  input: { flex: 1, minWidth: 0, minHeight: 44, maxHeight: 160, paddingVertical: 11, color: web.text, fontSize: 15, lineHeight: 22, outlineStyle: 'none' } as unknown as TextStyle,
  send: { width: 44, height: 44, borderRadius: 10, backgroundColor: web.accent, alignItems: 'center', justifyContent: 'center' },

  narrowHeader: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: -10, marginRight: -6 },

  listCard: { paddingVertical: 14, paddingHorizontal: 10 },
  listHeading: { paddingHorizontal: 10, paddingBottom: 8, letterSpacing: 0.7 },
  convoRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  convoLink: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, justifyContent: 'center' },
  convoCurrent: { backgroundColor: web.accentSoft },
  confirm: { gap: 8, padding: 10, borderRadius: 10, backgroundColor: web.surface2 },
  confirmButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  seeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 9 },
  seeWarning: { flexDirection: 'row', gap: 8, marginTop: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: web.warnLine, backgroundColor: web.warnSoft },
  memory: { flexDirection: 'row', gap: 8 },
  cardLink: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start', marginBottom: -8 },
  allowance: { padding: 18, borderRadius: 14, borderWidth: 1, borderColor: web.accentLine, backgroundColor: web.accentSoft },
});
