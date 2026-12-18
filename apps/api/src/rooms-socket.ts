import type { Server, Socket } from 'socket.io';
import type { FastifyBaseLogger } from 'fastify';
import { ERROR_CODES } from '@kismet/shared';
import {
  ROOM_CLIENT_EVENTS,
  ROOM_RATE_LIMITS,
  ROOM_SERVER_EVENTS,
  roomChannel,
  type RoomAck,
  type SignalingError,
} from '@kismet/realtime';
import { roomMessageSchema, uuidSchema } from '@kismet/validation';
import { z } from 'zod';
import type { AuthService } from './services/auth-service.js';
import type { RoomsService } from './services/rooms-service.js';
import { toMessageAckError } from './services/messaging-service.js';

const subscribeSchema = z.object({ roomId: uuidSchema });
const sendSchema = roomMessageSchema.extend({ roomId: uuidSchema });

type Ack = (value: RoomAck) => void;

export interface RoomRealtimeDeps {
  log: FastifyBaseLogger;
  authService: AuthService;
  rooms: RoomsService;
  limits?: {
    eventsPerWindow: number;
    eventsWindowMs: number;
    sendsPerWindow: number;
    sendsWindowMs: number;
  };
}

function fail(code: string, message: string): RoomAck {
  return { ok: false, error: { code, message } satisfies SignalingError };
}

/**
 * Socket.IO controller for room state sync and room text chat.
 * - `room:subscribe` re-checks room access on the server before joining the channel.
 * - `room:message:send` checks membership, bans, blocks and session state server-side.
 * Clients can never grant themselves roles or join a channel they cannot read.
 */
export function attachRoomRealtime(_io: Server, deps: RoomRealtimeDeps) {
  const limits = deps.limits ?? ROOM_RATE_LIMITS;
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
    handler: (userId: string, input: z.infer<Schema>) => Promise<RoomAck>,
  ): void {
    socket.on(event, (payload: unknown, ack?: unknown) => {
      const reply: Ack = typeof ack === 'function' ? (ack as Ack) : () => undefined;
      void (async () => {
        try {
          const userId = socket.data.userId as string;
          const sessionId = socket.data.sessionId as string;
          if (!allow(userId, kind)) {
            return reply(fail(ERROR_CODES.RATE_LIMITED, 'Too many room requests. Wait a moment.'));
          }
          if (!(await deps.authService.isSessionActive(sessionId))) {
            return reply(
              fail(ERROR_CODES.UNAUTHENTICATED, 'Your session has ended. Sign in again.'),
            );
          }
          const parsed = schema.safeParse(payload);
          if (!parsed.success) {
            return reply(fail(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.'));
          }
          return reply(await handler(userId, parsed.data));
        } catch (error) {
          return reply({ ok: false, error: toMessageAckError(error) });
        }
      })();
    });
  }

  return {
    bindSocket(socket: Socket): void {
      register(
        socket,
        ROOM_CLIENT_EVENTS.subscribe,
        subscribeSchema,
        'event',
        async (userId, input) => {
          const room = await deps.rooms.subscribe(userId, input.roomId);
          await socket.join(roomChannel(input.roomId));
          socket.emit(ROOM_SERVER_EVENTS.state, {
            roomId: input.roomId,
            room,
            at: new Date().toISOString(),
          });
          return { ok: true, roomId: input.roomId, room };
        },
      );

      register(
        socket,
        ROOM_CLIENT_EVENTS.unsubscribe,
        subscribeSchema,
        'event',
        async (_userId, input) => {
          await socket.leave(roomChannel(input.roomId));
          return { ok: true, roomId: input.roomId };
        },
      );

      register(
        socket,
        ROOM_CLIENT_EVENTS.messageSend,
        sendSchema,
        'send',
        async (userId, input) => {
          const message = await deps.rooms.sendRoomMessage(userId, input.roomId, {
            body: input.body,
            ...(input.clientId ? { clientId: input.clientId } : {}),
          });
          return { ok: true, roomId: input.roomId, message };
        },
      );
    },
    close(): void {
      buckets.clear();
    },
  };
}
