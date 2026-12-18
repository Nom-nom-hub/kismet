import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Flag,
  MessagesSquare,
  SendHorizontal,
  ShieldBan,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import type {
  ConversationListResponse,
  MessageDto,
  MessageListResponse,
  MessageReactionSummary,
} from '@kismet/shared';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  Panel,
  PresenceDot,
  Select,
  useToast,
} from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSocialEvents, useSocialRealtime } from '../lib/social';

type ThreadMessage = MessageDto & { pending?: boolean; failed?: boolean };

const QUICK_REACTIONS = ['👍', '❤️', '😂'];
const REPORT_CATEGORIES: Array<[string, string]> = [
  ['harassment', 'Harassment or bullying'],
  ['spam', 'Spam or scam'],
  ['suspicious_behavior', 'Suspicious behavior'],
  ['sexual_content', 'Sexual content'],
  ['hate_speech', 'Hate speech'],
  ['violence_threats', 'Violence or threats'],
  ['impersonation', 'Impersonation'],
  ['other', 'Something else'],
];

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function errorMessage(error: unknown): string {
  return isApiError(error) ? error.message : 'Try again.';
}

/** Direct messages: conversation list, realtime thread, reactions, receipts and safety actions. */
export function Messages() {
  const { me } = useAuth();
  const myId = me?.user.id ?? '';
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get('c');
  const { emitAck, connected } = useSocialRealtime();

  const [thread, setThread] = useState<ThreadMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [typingPeer, setTypingPeer] = useState(false);
  const [reportFor, setReportFor] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState('spam');
  const [reportDescription, setReportDescription] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  const latestMarkedRef = useRef<string | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['conversations'],
    queryFn: () => apiRequest<ConversationListResponse>('/api/v1/conversations?limit=50'),
  });

  const conversations = useMemo(
    () => conversationsQuery.data?.conversations ?? [],
    [conversationsQuery.data],
  );
  const selectedFromList = useMemo(
    () => conversations.find((item) => item.id === selectedId) ?? null,
    [conversations, selectedId],
  );
  const [lastSelected, setLastSelected] = useState<(typeof conversations)[number] | null>(null);
  useEffect(() => {
    if (!selectedFromList) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setLastSelected(selectedFromList);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [selectedFromList]);
  const selected =
    selectedFromList ?? (selectedId && lastSelected?.id === selectedId ? lastSelected : null);

  const threadQuery = useQuery({
    queryKey: ['messages', selectedId],
    queryFn: () =>
      apiRequest<MessageListResponse>(`/api/v1/conversations/${selectedId}/messages?limit=30`),
    enabled: Boolean(selectedId),
  });

  useEffect(() => {
    if (!threadQuery.data || !selectedId) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setThread(threadQuery.data.messages);
    setNextCursor(threadQuery.data.nextCursor);
    setTypingPeer(false);
    setReportFor(null);
    latestMarkedRef.current = null;
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [threadQuery.data, selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [thread.length, selectedId]);

  const markLatestRead = (conversationId: string, messages: ThreadMessage[]) => {
    const latest = messages[messages.length - 1];
    if (!latest || latest.id.startsWith('pending-') || latest.senderId === myId) return;
    if (latestMarkedRef.current === latest.id) return;
    latestMarkedRef.current = latest.id;
    void emitAck('message:read', { conversationId, messageId: latest.id });
  };

  useEffect(() => {
    if (selectedId && thread.length > 0) markLatestRead(selectedId, thread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, thread.length]);

  useSocialEvents((event, payload) => {
    const data = payload as Record<string, unknown>;
    if (event === 'message:new') {
      const message = payload as MessageDto;
      if (message.conversationId === selectedId) {
        setThread((current) => {
          const existingIndex = current.findIndex(
            (item) =>
              item.id === message.id ||
              (message.clientId && item.clientId === message.clientId) ||
              (message.clientId && item.id === `pending-${message.clientId}`),
          );
          if (existingIndex >= 0) {
            const copy = [...current];
            copy[existingIndex] = message;
            markLatestRead(message.conversationId, copy);
            return copy;
          }
          const copy = [...current, message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          markLatestRead(message.conversationId, copy);
          return copy;
        });
      }
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-unread'] });
      return;
    }
    if (event === 'message:read') {
      const conversationId = data.conversationId as string;
      const userId = data.userId as string;
      const lastReadAt = data.lastReadAt as string;
      if (conversationId === selectedId && selected && userId === selected.peer.id) {
        setThread((current) =>
          current.map((item) =>
            item.senderId === myId && item.createdAt <= lastReadAt
              ? { ...item, readByPeer: true }
              : item,
          ),
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      return;
    }
    if (event === 'message:reaction') {
      const messageId = data.messageId as string;
      const conversationId = data.conversationId as string;
      const reactions = data.reactions as MessageReactionSummary[];
      if (conversationId === selectedId) {
        setThread((current) =>
          current.map((item) => (item.id === messageId ? { ...item, reactions } : item)),
        );
      }
      return;
    }
    if (event === 'message:deleted') {
      const messageId = data.messageId as string;
      const conversationId = data.conversationId as string;
      if (conversationId === selectedId) {
        setThread((current) =>
          current.map((item) =>
            item.id === messageId
              ? { ...item, deleted: true, body: '', deletedAt: data.deletedAt as string }
              : item,
          ),
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      return;
    }
    if (event === 'typing') {
      const conversationId = data.conversationId as string;
      const userId = data.userId as string;
      const isTyping = Boolean(data.isTyping);
      if (conversationId !== selectedId || !selected || userId !== selected.peer.id) return;
      setTypingPeer(isTyping);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (isTyping) {
        typingTimerRef.current = window.setTimeout(() => setTypingPeer(false), 4000);
      }
    }
  });

  const selectConversation = (id: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('c', id);
    else next.delete('c');
    setSearchParams(next, { replace: true });
    if (!id) setThread([]);
  };

  const sendMessage = async () => {
    if (!selectedId || !selected) return;
    const body = draft.trim();
    if (!body) return;
    if (body.length > 2000) {
      toast({
        title: 'Message is too long',
        description: 'Keep messages under 2000 characters.',
        variant: 'danger',
      });
      return;
    }
    const clientId = crypto.randomUUID();
    const optimistic: ThreadMessage = {
      id: `pending-${clientId}`,
      conversationId: selectedId,
      senderId: myId,
      body,
      kind: 'text',
      replyToId: null,
      editedAt: null,
      deletedAt: null,
      createdAt: new Date().toISOString(),
      deleted: false,
      reactions: [],
      readByPeer: false,
      clientId,
      pending: true,
    };
    setThread((current) => [...current, optimistic]);
    setDraft('');
    void emitAck('message:typing', { conversationId: selectedId, isTyping: false });
    const response = await emitAck('message:send', { conversationId: selectedId, body, clientId });
    if (response.ok && response.message) {
      const saved = response.message as MessageDto;
      setThread((current) => {
        const withoutPending = current.filter(
          (item) => item.id !== optimistic.id || item.id === saved.id,
        );
        const exists = withoutPending.some((item) => item.id === saved.id);
        if (exists) {
          return withoutPending.map((item) => (item.id === saved.id ? saved : item));
        }
        const replaced = current.map((item) => (item.id === optimistic.id ? saved : item));
        return replaced;
      });
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } else {
      setThread((current) =>
        current.map((item) =>
          item.id === optimistic.id ? { ...item, pending: false, failed: true } : item,
        ),
      );
      toast({
        title: 'Message not sent',
        description: response.ok ? 'Try again.' : response.error.message,
        variant: 'danger',
      });
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!selectedId) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = now;
      void emitAck('message:typing', { conversationId: selectedId, isTyping: true });
    }
  };

  const loadOlder = async () => {
    if (!selectedId || !nextCursor) return;
    setLoadingOlder(true);
    try {
      const data = await apiRequest<MessageListResponse>(
        `/api/v1/conversations/${selectedId}/messages?limit=30&cursor=${encodeURIComponent(nextCursor)}`,
      );
      setThread((current) => [...data.messages, ...current]);
      setNextCursor(data.nextCursor);
    } catch (error) {
      toast({
        title: 'Could not load older messages',
        description: errorMessage(error),
        variant: 'danger',
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const blockMutation = useMutation({
    mutationFn: (conversationId: string) =>
      apiRequest(`/api/v1/conversations/${conversationId}/block`, { method: 'POST' }),
    onSuccess: () => {
      toast({
        title: 'Member blocked',
        description: 'They can no longer message you.',
        variant: 'success',
      });
      selectConversation(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      void queryClient.invalidateQueries({ queryKey: ['friends'] });
      void queryClient.invalidateQueries({ queryKey: ['discover-people'] });
    },
    onError: (error) => {
      toast({
        title: 'Could not block member',
        description: errorMessage(error),
        variant: 'danger',
      });
    },
  });

  const react = async (message: MessageDto, emoji: string) => {
    const mine = message.reactions.some(
      (reaction) => reaction.emoji === emoji && reaction.reactedByMe,
    );
    try {
      const result = mine
        ? await apiRequest<{ reactions: MessageReactionSummary[] }>(
            `/api/v1/messages/${message.id}/reactions/${encodeURIComponent(emoji)}`,
            { method: 'DELETE' },
          )
        : await apiRequest<{ reactions: MessageReactionSummary[] }>(
            `/api/v1/messages/${message.id}/reactions`,
            { method: 'POST', body: { emoji } },
          );
      setThread((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, reactions: result.reactions } : item,
        ),
      );
    } catch (error) {
      toast({ title: 'Reaction failed', description: errorMessage(error), variant: 'danger' });
    }
  };

  const deleteMessage = async (messageId: string) => {
    try {
      const updated = await apiRequest<MessageDto>(`/api/v1/messages/${messageId}`, {
        method: 'DELETE',
      });
      setThread((current) =>
        current.map((item) => (item.id === messageId ? { ...updated, pending: false } : item)),
      );
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      toast({
        title: 'Could not delete message',
        description: errorMessage(error),
        variant: 'danger',
      });
    }
  };

  const submitReport = async (messageId: string) => {
    try {
      await apiRequest(`/api/v1/messages/${messageId}/report`, {
        method: 'POST',
        body: {
          category: reportCategory,
          ...(reportDescription.trim() ? { description: reportDescription.trim() } : {}),
        },
      });
      setReportFor(null);
      setReportDescription('');
      toast({
        title: 'Report sent',
        description: 'Our safety team will review it.',
        variant: 'success',
      });
    } catch (error) {
      toast({
        title: 'Could not send report',
        description: errorMessage(error),
        variant: 'danger',
      });
    }
  };

  const unreadTotal = conversations.reduce((sum, item) => sum + item.unreadCount, 0);

  const listPanel = (
    <Panel className={`flex flex-col overflow-hidden ${selectedId ? 'hidden md:flex' : 'flex'}`}>
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <h2 className="text-sm font-medium text-cream-100">Conversations</h2>
        {unreadTotal > 0 ? <Badge tone="ember">{unreadTotal} unread</Badge> : null}
      </div>
      {conversationsQuery.isPending ? (
        <div className="p-6">
          <LoadingState label="Loading conversations…" />
        </div>
      ) : conversationsQuery.isError ? (
        <div className="p-4">
          <ErrorState
            title="Could not load conversations"
            description="Check your connection and try again."
            onRetry={() => void conversationsQuery.refetch()}
          />
        </div>
      ) : conversations.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<MessagesSquare className="size-5" aria-hidden="true" />}
            title="No conversations yet"
            description="Add a friend or find someone in Discover to start a private chat."
            action={
              <Link to="/discover">
                <Button size="sm" variant="secondary">
                  Find people
                </Button>
              </Link>
            }
          />
        </div>
      ) : (
        <ul className="divide-y divide-white/8" data-testid="conversation-list">
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button
                type="button"
                onClick={() => selectConversation(conversation.id)}
                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5 ${
                  selectedId === conversation.id ? 'bg-white/8' : ''
                }`}
                data-testid={`conversation-${conversation.peer.username}`}
              >
                <Avatar
                  name={conversation.peer.displayName}
                  src={conversation.peer.avatarUrl ?? undefined}
                  size="sm"
                  presence={conversation.peer.onlineStatus ?? undefined}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-cream-50">
                      {conversation.peer.displayName}
                    </span>
                    {conversation.unreadCount > 0 ? (
                      <span
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-ember-500 px-1.5 text-[11px] font-semibold text-ink-950"
                        data-testid={`conversation-unread-${conversation.peer.username}`}
                      >
                        {conversation.unreadCount}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-cream-400">
                    {conversation.lastMessage
                      ? `${conversation.lastMessage.senderId === myId ? 'You: ' : ''}${conversation.lastMessage.preview}`
                      : 'No messages yet'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <div className="animate-fade-up">
      <div className="mb-5">
        <p className="text-xs font-medium tracking-[0.12em] text-ember-400 uppercase">
          Private conversations
        </p>
        <h1 className="mt-2 text-3xl text-cream-50 sm:text-4xl">Messages</h1>
      </div>

      <div className="grid gap-4 md:grid-cols-[320px_1fr]">
        {listPanel}

        <Panel
          className={`flex min-h-[60vh] flex-col overflow-hidden ${selectedId ? 'flex' : 'hidden md:flex'}`}
        >
          {!selectedId ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <EmptyState
                icon={<MessagesSquare className="size-5" aria-hidden="true" />}
                title="Choose a conversation"
                description="Pick someone from the list to read and send messages."
              />
            </div>
          ) : threadQuery.isPending && thread.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <LoadingState label="Loading messages…" />
            </div>
          ) : threadQuery.isError && thread.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <ErrorState
                title="Could not load this conversation"
                description={errorMessage(threadQuery.error)}
                onRetry={() => void threadQuery.refetch()}
              />
            </div>
          ) : selected ? (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    className="inline-flex size-8 items-center justify-center rounded-full text-cream-400 hover:bg-white/5 hover:text-cream-100 md:hidden"
                    onClick={() => selectConversation(null)}
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                  </button>
                  <Avatar
                    name={selected.peer.displayName}
                    src={selected.peer.avatarUrl ?? undefined}
                    size="sm"
                    presence={selected.peer.onlineStatus ?? undefined}
                  />
                  <div className="min-w-0">
                    <Link
                      to={`/u/${selected.peer.username}`}
                      className="block truncate text-sm font-medium text-cream-50 hover:text-ember-300"
                    >
                      {selected.peer.displayName}
                    </Link>
                    <p className="flex items-center gap-1.5 text-xs text-cream-400">
                      <PresenceDot status={selected.peer.onlineStatus ?? 'offline'} />
                      {typingPeer ? 'typing…' : `@${selected.peer.username}`}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<ShieldBan className="size-3.5" aria-hidden="true" />}
                  loading={blockMutation.isPending}
                  onClick={() => blockMutation.mutate(selected.id)}
                  data-testid="conversation-block"
                >
                  Block
                </Button>
              </div>

              <div
                className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
                data-testid="message-thread"
              >
                {nextCursor ? (
                  <div className="flex justify-center">
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={loadingOlder}
                      onClick={() => void loadOlder()}
                    >
                      Load older messages
                    </Button>
                  </div>
                ) : null}
                {thread.length === 0 ? (
                  <div className="flex h-full items-center justify-center py-10">
                    <EmptyState
                      icon={<MessagesSquare className="size-5" aria-hidden="true" />}
                      title="No messages yet"
                      description={`Say hello to ${selected.peer.displayName}.`}
                    />
                  </div>
                ) : (
                  thread.map((message, index) => {
                    const own = message.senderId === myId;
                    const previous = thread[index - 1];
                    const showDay =
                      !previous || formatDay(previous.createdAt) !== formatDay(message.createdAt);
                    return (
                      <div key={message.id} data-testid={`message-${message.id}`}>
                        {showDay ? (
                          <p className="my-3 text-center text-[11px] text-cream-500">
                            {formatDay(message.createdAt)}
                          </p>
                        ) : null}
                        <div className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}>
                          <div
                            className={`max-w-[85%] rounded-lg border px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                              message.deleted
                                ? 'border-white/8 bg-ink-900 text-cream-500 italic'
                                : own
                                  ? 'border-ember-500/25 bg-ember-500/12 text-cream-50'
                                  : 'border-white/8 bg-ink-800 text-cream-100'
                            } ${message.pending ? 'opacity-60' : ''}`}
                          >
                            {message.deleted ? 'Message deleted' : message.body}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[11px] text-cream-500">
                            <time dateTime={message.createdAt}>
                              {formatClock(message.createdAt)}
                            </time>
                            {message.pending ? <span>Sending…</span> : null}
                            {message.failed ? (
                              <span className="text-danger-400">Not sent</span>
                            ) : null}
                            {own && !message.deleted && !message.pending && !message.failed ? (
                              <span
                                data-testid={message.readByPeer ? 'message-read' : 'message-sent'}
                              >
                                {message.readByPeer ? 'Read' : 'Sent'}
                              </span>
                            ) : null}
                            {!message.deleted && !message.pending ? (
                              <span className="inline-flex items-center gap-1">
                                {QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void react(message, emoji)}
                                    className="rounded-full px-1 hover:bg-white/10"
                                    aria-label={`React with ${emoji}`}
                                  >
                                    {emoji}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  className="rounded-full p-0.5 hover:bg-white/10"
                                  aria-label="Add reaction"
                                  onClick={() => void react(message, '🔥')}
                                >
                                  <SmilePlus className="size-3" aria-hidden="true" />
                                </button>
                              </span>
                            ) : null}
                            {own && !message.deleted && !message.pending ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 hover:text-cream-200"
                                onClick={() => void deleteMessage(message.id)}
                                aria-label="Delete message"
                              >
                                <Trash2 className="size-3" aria-hidden="true" />
                                Delete
                              </button>
                            ) : null}
                            {!own && !message.deleted && !message.pending ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 hover:text-cream-200"
                                onClick={() => {
                                  setReportFor(reportFor === message.id ? null : message.id);
                                  setReportCategory('spam');
                                  setReportDescription('');
                                }}
                                aria-label="Report message"
                              >
                                <Flag className="size-3" aria-hidden="true" />
                                Report
                              </button>
                            ) : null}
                          </div>
                          {message.reactions.length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {message.reactions.map((reaction) => (
                                <button
                                  key={reaction.emoji}
                                  type="button"
                                  onClick={() => void react(message, reaction.emoji)}
                                  className={`rounded-full border px-1.5 py-0.5 text-[11px] ${
                                    reaction.reactedByMe
                                      ? 'border-ember-500/50 bg-ember-500/15 text-ember-200'
                                      : 'border-white/10 bg-ink-900 text-cream-300'
                                  }`}
                                >
                                  {reaction.emoji} {reaction.count}
                                </button>
                              ))}
                            </div>
                          ) : null}
                          {reportFor === message.id ? (
                            <div className="mt-2 w-full max-w-sm rounded-md border border-white/10 bg-ink-900 p-3">
                              <Select
                                id={`report-category-${message.id}`}
                                label="Why are you reporting this message?"
                                value={reportCategory}
                                onChange={(event) => setReportCategory(event.target.value)}
                              >
                                {REPORT_CATEGORIES.map(([value, label]) => (
                                  <option key={value} value={value}>
                                    {label}
                                  </option>
                                ))}
                              </Select>
                              <textarea
                                className="mt-2 h-16 w-full rounded-md border border-white/10 bg-ink-950 p-2 text-xs text-cream-100"
                                placeholder="Optional details"
                                maxLength={2000}
                                value={reportDescription}
                                onChange={(event) => setReportDescription(event.target.value)}
                              />
                              <div className="mt-2 flex gap-2">
                                <Button size="sm" onClick={() => void submitReport(message.id)}>
                                  Send report
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setReportFor(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form
                className="flex items-end gap-2 border-t border-white/10 p-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void sendMessage();
                }}
              >
                <label htmlFor="message-composer" className="sr-only">
                  Write a message
                </label>
                <textarea
                  id="message-composer"
                  data-testid="message-composer"
                  value={draft}
                  onChange={(event) => handleDraftChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={connected ? 'Write a message…' : 'Connecting…'}
                  maxLength={2000}
                  rows={1}
                  className="min-h-11 flex-1 resize-none rounded-md border border-white/10 bg-ink-900/80 px-3.5 py-2.5 text-sm text-cream-50 placeholder:text-cream-600 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
                />
                <Button
                  type="submit"
                  disabled={!draft.trim()}
                  leftIcon={<SendHorizontal className="size-4" aria-hidden="true" />}
                  data-testid="message-send"
                >
                  Send
                </Button>
              </form>
            </>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}
