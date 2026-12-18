import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Send } from 'lucide-react';
import type { RoomDetail, RoomMessageDto, RoomMessagesResponse } from '@kismet/shared';
import { Button, Panel, useToast } from '@kismet/ui';
import { apiRequest, isApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useSocialEvents, useSocialRealtime } from '../lib/social';

/** In-room text chat over the shared Socket.IO connection, backed by messages + group conversation. */
export function RoomChat({ room }: { room: RoomDetail }) {
  const { me } = useAuth();
  const { connected, emitAck } = useSocialRealtime();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  const queryKey = ['room-messages', room.id];
  const messagesQuery = useQuery({
    queryKey,
    queryFn: () => apiRequest<RoomMessagesResponse>(`/api/v1/rooms/${room.id}/messages?limit=50`),
    enabled: room.isMember,
  });

  useSocialEvents((event, payload) => {
    if (event !== 'room:message:new' || !payload || typeof payload !== 'object') return;
    const data = payload as { roomId?: string; message?: RoomMessageDto };
    if (data.roomId !== room.id || !data.message) return;
    queryClient.setQueryData<RoomMessagesResponse>(queryKey, (current) => {
      if (!current) return current;
      if (current.messages.some((message) => message.id === data.message!.id)) return current;
      return { ...current, messages: [...current.messages, data.message!] };
    });
  });

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messagesQuery.data?.messages.length]);

  const send = useMutation({
    mutationFn: async (body: string) => {
      const clientId = `room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      if (connected) {
        const ack = await emitAck('room:message:send', { roomId: room.id, body, clientId });
        if (!ack.ok) throw new Error(ack.error.message);
        const message = (ack as { message?: RoomMessageDto }).message;
        if (message) {
          queryClient.setQueryData<RoomMessagesResponse>(queryKey, (current) => {
            if (!current) return current;
            if (current.messages.some((item) => item.id === message.id)) return current;
            return { ...current, messages: [...current.messages, message] };
          });
        }
        return;
      }
      const message = await apiRequest<RoomMessageDto>(`/api/v1/rooms/${room.id}/messages`, {
        method: 'POST',
        body: { body, clientId },
      });
      queryClient.setQueryData<RoomMessagesResponse>(queryKey, (current) => {
        if (!current) return { messages: [message], nextCursor: null };
        if (current.messages.some((item) => item.id === message.id)) return current;
        return { ...current, messages: [...current.messages, message] };
      });
    },
    onSuccess: () => setDraft(''),
    onError: (error) => {
      toast({
        title: 'Message not sent',
        description: isApiError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Try again.',
        variant: 'danger',
      });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || send.isPending) return;
    send.mutate(body);
  };

  const ended = ['ended', 'archived', 'cancelled'].includes(room.status);
  const messages = messagesQuery.data?.messages ?? [];

  return (
    <Panel className="flex flex-col p-5" data-testid="room-chat">
      <div className="flex items-center gap-2">
        <MessageSquare className="size-4 text-ember-400" aria-hidden="true" />
        <h2 className="text-lg text-cream-50">Room chat</h2>
        <span className="ml-auto text-xs text-cream-500">
          {connected ? 'Live' : 'Reconnecting'}
        </span>
      </div>
      {!room.isMember ? (
        <p className="mt-3 text-sm text-cream-400" data-testid="room-chat-join-first">
          Join this room to read and send messages.
        </p>
      ) : (
        <>
          <div
            ref={listRef}
            data-testid="room-chat-messages"
            className="mt-3 flex max-h-72 min-h-32 flex-col gap-2 overflow-y-auto pr-1"
          >
            {messagesQuery.isPending ? (
              <p className="text-sm text-cream-500">Loading chat…</p>
            ) : messagesQuery.isError ? (
              <p className="text-sm text-danger-300">Could not load room chat.</p>
            ) : messages.length === 0 ? (
              <p className="text-sm text-cream-500">No messages yet. Say hello.</p>
            ) : (
              messages.map((message) => {
                const mine = message.sender?.id === me?.user.id;
                return (
                  <div
                    key={message.id}
                    data-testid="room-message"
                    className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${
                      mine
                        ? 'self-end border border-ember-500/30 bg-ember-500/10 text-cream-50'
                        : 'self-start border border-white/10 bg-ink-900/70 text-cream-100'
                    }`}
                  >
                    <p className="text-2xs text-cream-400">
                      {message.sender?.displayName ?? 'Former member'} ·{' '}
                      {new Date(message.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words">{message.body}</p>
                  </div>
                );
              })
            )}
          </div>
          {ended ? (
            <p className="mt-3 text-xs text-cream-500">This room has ended. Chat is read-only.</p>
          ) : (
            <form onSubmit={submit} className="mt-3 flex gap-2">
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={2000}
                placeholder="Message the room"
                aria-label="Room chat message"
                data-testid="room-chat-input"
                className="h-10 min-w-0 flex-1 rounded-md border border-white/10 bg-ink-900/80 px-3 text-sm text-cream-50 placeholder:text-cream-600 focus:border-iris-400 focus:ring-2 focus:ring-iris-400/25 focus:outline-none"
              />
              <Button
                type="submit"
                size="sm"
                loading={send.isPending}
                disabled={!draft.trim()}
                leftIcon={<Send className="size-3.5" aria-hidden="true" />}
                data-testid="room-chat-send"
              >
                Send
              </Button>
            </form>
          )}
        </>
      )}
    </Panel>
  );
}
