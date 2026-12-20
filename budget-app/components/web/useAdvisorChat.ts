// components/web/useAdvisorChat.ts
//
// The Advisor conversation for the web screen: the list of past conversations, the messages,
// the reply as it streams in, and the changes the advisor has queued for approval. It calls
// the same endpoints as the phone screen (app/(tabs)/ai-chat.tsx), which keeps its own copy
// of this logic so that nothing about the phone changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '@/utils/apiClient';
import { atAiCap, isPlus, parseEntitlementErrorCode, type Entitlements } from '@/utils/entitlements';
import { approvedNote, failureReason, readStream } from './advisorModel';

export type AdvisorMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  created_at: string;
};

export type AdvisorConversation = {
  id: string;
  title: string;
  conversation_type: string;
  last_message?: string;
  updated_at: string;
};

/** A change the advisor wants to make. Nothing is applied until it is approved. */
export type AdvisorAction = {
  action_id: string;
  tool_name: string;
  summary: string;
  status: 'pending' | 'approved' | 'declined' | 'failed';
  /** What happened, once settled: where the change shows, or why it failed. */
  note?: string;
  /** Why the last press did nothing; the card is still waiting. */
  problem?: string;
};

/** Why the last question got no reply. `limit` means the message allowance ran out. */
export type SendFailure = { text: string; limit: boolean };

type Options = {
  plan: string;
  entitlements: Entitlements | null;
  refreshEntitlements: () => Promise<void> | void;
};

async function storedToken(): Promise<string> {
  // A browser signs in with the API's cookie; a stored token is sent too when there is one.
  try {
    const json = await AsyncStorage.getItem('budgetAppSession');
    return json ? JSON.parse(json)?.token || '' : '';
  } catch {
    return '';
  }
}

const now = () => new Date().toISOString();

export function useAdvisorChat({ plan, entitlements, refreshEntitlements }: Options) {
  const [conversations, setConversations] = useState<AdvisorConversation[]>([]);
  const [listLoaded, setListLoaded] = useState(false);
  const [listFailed, setListFailed] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AdvisorMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamId, setStreamId] = useState<string | null>(null);
  const [actions, setActions] = useState<AdvisorAction[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const [lastReply, setLastReply] = useState('');

  // The latest values, for callbacks that outlive the render that made them.
  const activeRef = useRef<string | null>(null);
  const streamingRef = useRef(false);
  const resolvingRef = useRef(false);
  const openSeq = useRef(0);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const capRef = useRef({ plan, entitlements });
  useEffect(() => {
    capRef.current = { plan, entitlements };
  }, [plan, entitlements]);

  const setActive = (id: string | null) => {
    activeRef.current = id;
    setActiveId(id);
  };

  useEffect(
    () => () => {
      xhrRef.current?.abort();
    },
    [],
  );

  const loadConversations = useCallback(async () => {
    try {
      const data = await api.get<AdvisorConversation[]>('/auth/ai/conversations');
      setConversations(Array.isArray(data) ? data : []);
      setListFailed(false);
    } catch {
      // The last good list stays on screen.
      setListFailed(true);
    } finally {
      setListLoaded(true);
    }
  }, []);

  const loadActions = useCallback(async (convoId: string, seq: number) => {
    try {
      const res = await api.get<{ actions: any[] }>('/auth/ai/actions', { status: 'pending' });
      if (openSeq.current !== seq) return;
      const mine = (res?.actions || []).filter((a) => a.conversation_id === convoId);
      setActions(mine.map((a) => ({ action_id: a.id, tool_name: a.tool_name, summary: a.summary, status: 'pending' as const })));
    } catch {
      // The conversation still reads without its waiting approvals.
    }
  }, []);

  const openConversation = useCallback(
    async (convoId: string) => {
      const seq = ++openSeq.current;
      setActive(convoId);
      setActions([]);
      setFailure(null);
      setMessages([]);
      setMessagesFailed(false);
      setMessagesLoading(true);
      loadActions(convoId, seq);
      try {
        const data = await api.get<{ messages: AdvisorMessage[] }>(`/auth/ai/conversations/${convoId}`);
        if (openSeq.current !== seq) return;
        setMessages(data?.messages || []);
      } catch {
        if (openSeq.current !== seq) return;
        setMessagesFailed(true);
      } finally {
        if (openSeq.current === seq) setMessagesLoading(false);
      }
    },
    [loadActions],
  );

  const startNew = useCallback(() => {
    openSeq.current++;
    setActive(null);
    setMessages([]);
    setActions([]);
    setFailure(null);
    setMessagesFailed(false);
    setMessagesLoading(false);
  }, []);

  const deleteConversation = useCallback(
    async (convoId: string): Promise<boolean> => {
      try {
        await api.delete(`/auth/ai/conversations/${convoId}`);
        setConversations((prev) => prev.filter((c) => c.id !== convoId));
        if (activeRef.current === convoId) startNew();
        return true;
      } catch {
        return false;
      }
    },
    [startNew],
  );

  /**
   * Sends a question and streams the reply. `fresh` starts a new conversation first (a
   * question handed over from another screen); `again` resends one whose bubble is already shown.
   */
  const send = useCallback(
    async (raw: string, opts: { fresh?: boolean; again?: boolean } = {}) => {
      const text = raw.trim();
      if (!text || streamingRef.current) return;
      streamingRef.current = true;
      setFailure(null);

      if (opts.fresh) startNew();
      if (!opts.again) {
        setMessages((prev) => [...prev, { id: `temp-${Date.now()}`, role: 'user', content: text, created_at: now() }]);
      }

      const capped = !isPlus(capRef.current.plan) && atAiCap(capRef.current.entitlements);
      if (capped) {
        // The composer is already replaced by the allowance panel; this covers a handed-over question.
        streamingRef.current = false;
        setFailure({ text, limit: true });
        return;
      }

      setStreaming(true);
      setStreamingText('');
      let convoId = opts.fresh ? null : activeRef.current;
      let reply = '';
      let streamError = false;

      try {
        if (!convoId) {
          const created = await api.post<{ id: string }>('/auth/ai/conversations', { title: 'New Conversation', conversation_type: 'general' });
          convoId = created?.id || null;
          if (!convoId) throw new Error('No conversation');
          openSeq.current++;
          setActive(convoId);
        }
        const target = convoId;
        setStreamId(target);
        const token = await storedToken();

        await new Promise<void>((resolve, reject) => {
          // XMLHttpRequest gives the reply as it arrives, the same way the phone reads it.
          const xhr = new XMLHttpRequest();
          xhrRef.current = xhr;
          let read = 0;
          let buffer = '';
          const drain = (final: boolean) => {
            buffer += xhr.responseText.substring(read);
            read = xhr.responseText.length;
            const { events, rest } = readStream(final ? buffer + '\n' : buffer);
            buffer = rest;
            let grew = false;
            for (const event of events) {
              if (event.type === 'text') {
                reply += event.text;
                grew = true;
              } else if (event.type === 'pending_action') {
                const queued = event;
                if (activeRef.current === target) {
                  setActions((prev) =>
                    prev.some((a) => a.action_id === queued.action_id)
                      ? prev
                      : [...prev, { action_id: queued.action_id, tool_name: queued.tool_name, summary: queued.summary, status: 'pending' }],
                  );
                }
              } else {
                streamError = true;
              }
            }
            if (grew) setStreamingText(reply);
          };
          xhr.open('POST', `${api.getBaseUrl()}/auth/ai/conversations/${target}/messages`);
          xhr.setRequestHeader('Content-Type', 'application/json');
          if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          xhr.withCredentials = true;
          xhr.onprogress = () => drain(false);
          xhr.onload = () => {
            if (xhr.status >= 400) {
              reject(new Error(xhr.responseText || `HTTP ${xhr.status}`));
              return;
            }
            drain(true);
            resolve();
          };
          xhr.onerror = () => reject(new Error('Network error'));
          xhr.onabort = () => reject(new Error('Stopped'));
          xhr.send(JSON.stringify({ content: text }));
        });

        if (reply) {
          // Only into the conversation it belongs to, if another was opened meanwhile.
          if (activeRef.current === target) {
            setMessages((prev) => [...prev, { id: `assistant-${Date.now()}`, role: 'assistant', content: reply, created_at: now() }]);
            setLastReply(reply);
          }
        } else if (streamError && activeRef.current === target) {
          setFailure({ text, limit: false });
        }
        loadConversations();
        refreshEntitlements();
      } catch (err: any) {
        const message = typeof err?.message === 'string' ? err.message : '';
        const limit = parseEntitlementErrorCode(message) === 'ai_message_budget' || message.includes('ai_message_budget');
        if (limit) refreshEntitlements();
        if (!convoId || activeRef.current === convoId) setFailure({ text, limit });
      } finally {
        xhrRef.current = null;
        streamingRef.current = false;
        setStreaming(false);
        setStreamingText('');
        setStreamId(null);
      }
    },
    [loadConversations, refreshEntitlements, startNew],
  );

  /** Approve applies the queued change; declining drops it. Either way the card is settled. */
  const resolveAction = useCallback(async (action: AdvisorAction, approve: boolean) => {
    if (resolvingRef.current) return;
    resolvingRef.current = true;
    setResolvingId(action.action_id);
    const settle = (change: Partial<AdvisorAction>) => {
      const patch = { problem: undefined, ...change };
      setActions((prev) => prev.map((a) => (a.action_id === action.action_id ? { ...a, ...patch } : a)));
    };
    try {
      const res: any = await api.post(`/auth/ai/actions/${action.action_id}/${approve ? 'approve' : 'decline'}`, undefined);
      if (!approve) settle({ status: 'declined' });
      else if (res?.status === 'failed') settle({ status: 'failed', note: failureReason(res?.error) });
      else settle({ status: 'approved', note: approvedNote(res?.result?.visible_at) });
    } catch (e: any) {
      // An answer from the server settles the card. No answer at all leaves it waiting, to try again.
      if (typeof e?.status === 'number') settle({ status: 'failed', note: failureReason(e?.body?.error ?? e?.message) });
      else settle({ problem: 'That did not reach CoupleFlow. Check your connection and try again.' });
    } finally {
      resolvingRef.current = false;
      setResolvingId(null);
    }
  }, []);

  return {
    conversations,
    listLoaded,
    listFailed,
    loadConversations,
    activeId,
    openConversation,
    startNew,
    deleteConversation,
    messages,
    messagesLoading,
    messagesFailed,
    streaming,
    /** The reply so far, when it belongs to the conversation on screen. */
    streamingText: streamId === activeId ? streamingText : '',
    actions,
    resolvingId,
    resolveAction,
    failure,
    clearFailure: () => setFailure(null),
    send,
    /** The newest finished reply, for the polite live region. */
    lastReply,
  };
}
