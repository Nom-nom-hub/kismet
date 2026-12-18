import type { Server as SocketIOServer, Socket } from 'socket.io';
import type { z } from 'zod';
import { MESSAGE_CLIENT_EVENTS, MESSAGING_RATE_LIMITS, type MessageAck } from '@kismet/realtime';
import { ERROR_CODES } from '@kismet/shared';
import {
  messageReadInputSchema,
  messageSendInputSchema,
  messageTypingInputSchema,
} from '@kismet/validation';
import type { AuthService } from './services/auth-service.js';
import type { MessagingService } from './services/messaging-service.js';
import { toMessageAckError } from './services/messaging-service.js';

export interface SocialRealtimeLogger {
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

export interface SocialRealtimeDeps {
  log: SocialRealtimeLogger;
  authService: AuthService;
  messaging: MessagingService;
  limits?: {
    eventsPerWindow: number;
    eventsWindowMs: number;
    sendsPerWindow: number;
    sendsWindowMs: number;
  };
}

export interface SocialRealtimeController {
  bindSocket(socket: Socket): void;
  close(): void;
}

type Ack = (response: MessageAck) => void;

const fail = (code: string, message: string): MessageAck => ({
  ok: false,
  error: { code, message },
});

/**
 * Socket.IO messaging controller. Events are authenticated by the shared session cookie
 * handshake; each handler re-checks that the session is still active, validates its
 * payload, applies per-user rate limits and delegates authorization to the messaging
 * service. Message bodies are never logged.
 */
export function attachSocialRealtime(
  io: SocketIOServer,
  deps: SocialRealtimeDeps,
): SocialRealtimeController {
  const { log, authService, messaging } = deps;
  const limits = deps.limits ?? MESSAGING_RATE_LIMITS;
  const buckets = new Map<string, { events: number[]; sends: number[] }>();

  function allow(userId: string, kind: 'event' | 'send'): boolean {
    const now = Date.now();
    let bucket = buckets.get(userId);
    if (!bucket) {
      bucket = { events: [], sends: [] };
      buckets.set(userId, bucket);
    }
    while (bucket.events.length > 0 && (bucket.events[0] ?? 0) <= now - limits.eventsWindowMs) {
      bucket.events.shift();
    }
    if (bucket.events.length >= limits.eventsPerWindow) return false;
    bucket.events.push(now);
    if (kind === 'send') {
      while (bucket.sends.length > 0 && (bucket.sends[0] ?? 0) <= now - limits.sendsWindowMs) {
        bucket.sends.shift();
      }
      if (bucket.sends.length >= limits.sendsPerWindow) return false;
      bucket.sends.push(now);
    }
    return true;
  }

  function register<Schema extends z.ZodType>(
    socket: Socket,
    event: string,
    schema: Schema,
    kind: 'event' | 'send',
    handler: (userId: string, input: z.infer<Schema>) => Promise<MessageAck>,
  ): void {
    socket.on(event, (payload: unknown, ack?: unknown) => {
      const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => undefined;
      void (async () => {
        try {
          const userId = socket.data.userId as string;
          const sessionId = socket.data.sessionId as string;
          if (!allow(userId, kind)) {
            return reply(
              fail(ERROR_CODES.RATE_LIMITED, 'Too many messaging requests. Wait a moment.'),
            );
          }
          if (!(await authService.isSessionActive(sessionId))) {
            return reply(
              fail(ERROR_CODES.UNAUTHENTICATED, 'Your session has ended. Sign in again.'),
            );
          }
          const parsed = schema.safeParse(payload);
          if (!parsed.success) {
            return reply(
              fail(ERROR_CODES.VALIDATION_ERROR, 'The message request contains invalid data.'),
            );
          }
          return reply(await handler(userId, parsed.data));
        } catch (error) {
          const mapped = toMessageAckError(error);
          if (mapped.code === ERROR_CODES.INTERNAL_ERROR) {
            log.error({ err: error, event }, 'Messaging handler failed');
          }
          return reply({ ok: false, error: mapped });
        }
      })();
    });
  }

  void io;

  return {
    bindSocket(socket: Socket) {
      register(
        socket,
        MESSAGE_CLIENT_EVENTS.send,
        messageSendInputSchema,
        'send',
        async (userId, input) => {
          const message = await messaging.sendMessage(userId, input.conversationId, {
            body: input.body,
            ...(input.clientId ? { clientId: input.clientId } : {}),
          });
          return { ok: true, message };
        },
      );

      register(
        socket,
        MESSAGE_CLIENT_EVENTS.typing,
        messageTypingInputSchema,
        'event',
        async (userId, input) => {
          await messaging.emitTyping(userId, input.conversationId, input.isTyping);
          return { ok: true };
        },
      );

      register(
        socket,
        MESSAGE_CLIENT_EVENTS.read,
        messageReadInputSchema,
        'event',
        async (userId, input) => {
          const result = await messaging.markRead(userId, input.conversationId, input.messageId);
          return { ok: true, lastReadAt: result.lastReadAt };
        },
      );
    },
    close() {
      buckets.clear();
    },
  };
}
