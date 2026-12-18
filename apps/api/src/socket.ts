import type { FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import { Server as SocketIOServer } from 'socket.io';
import type { ServerConfig } from '@kismet/config';
import type { Database } from '@kismet/database';
import { isOriginAllowed } from '@kismet/security';
import { SOCKET_PATH } from '@kismet/realtime';
import { SESSION_COOKIE } from './plugins/auth.js';
import { createCallService } from './services/call-service.js';
import type { AuthService } from './services/auth-service.js';
import type { SessionHooks } from './services/session-hooks.js';
import { attachCallSignaling, type SignalingOptions } from './signaling.js';
import { attachMatchmaking, type MatchmakingController } from './matchmaking.js';
import {
  createMatchmakingService,
  type MatchmakingOptions,
} from './services/matchmaking-service.js';
import type { MessagingService } from './services/messaging-service.js';
import type { SocialService } from './services/social-service.js';
import type { RealtimeBus } from './realtime-bus.js';
import { attachSocialRealtime } from './social-socket.js';
import { attachRoomRealtime } from './rooms-socket.js';
import type { RoomsService } from './services/rooms-service.js';

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
}

export interface SocketGatewayDeps {
  authService: AuthService;
  hooks: SessionHooks;
  db: Database;
  redis?: Redis | null;
  /** Overrides for tests (ring timeout, disconnect grace, rate limits). */
  signaling?: SignalingOptions;
  /** Matchmaking overrides for tests (timers, skip limits, sweeper tick). */
  matchmaking?: {
    options?: MatchmakingOptions;
    sweepIntervalMs?: number;
    limits?: { eventsPerWindow: number; eventsWindowMs: number };
  };
  hub: RealtimeBus;
  socialService: SocialService;
  messagingService: MessagingService;
  roomsService: RoomsService;
  roomLimits?: {
    eventsPerWindow: number;
    eventsWindowMs: number;
    sendsPerWindow: number;
    sendsWindowMs: number;
  };
  messagingLimits?: {
    eventsPerWindow: number;
    eventsWindowMs: number;
    sendsPerWindow: number;
    sendsWindowMs: number;
  };
  /** Observability hook: called with the current Socket.IO client count. */
  onConnectionChange?: (count: number) => void;
}

/**
 * Socket.IO gateway with session-cookie handshake authentication.
 *
 * The handshake reuses the same opaque session cookie as HTTP: the cookie is hashed and
 * resolved against `sessions`, so revoked, expired, idle or restricted sessions are
 * rejected. Unauthenticated sockets never connect. Authenticated sockets join their
 * per-user channel and can use 1:1 call signaling (see `signaling.ts`).
 */
export function createSocketGateway(
  app: FastifyInstance,
  config: ServerConfig,
  deps: SocketGatewayDeps,
): SocketIOServer {
  const io = new SocketIOServer(app.server, {
    path: SOCKET_PATH,
    serveClient: false,
    transports: ['websocket', 'polling'],
    pingInterval: 20_000,
    pingTimeout: 15_000,
    connectTimeout: 10_000,
    maxHttpBufferSize: 64 * 1024,
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        callback(null, isOriginAllowed(origin, config.CORS_ORIGINS));
      },
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = cookies[SESSION_COOKIE];
      if (!token) return next(new Error('unauthorized'));
      const auth = await deps.authService.resolveSession(token);
      if (!auth) return next(new Error('unauthorized'));
      socket.data.userId = auth.user.id;
      socket.data.username = auth.user.username;
      socket.data.sessionId = auth.session.id;
      return next();
    } catch {
      return next(new Error('unauthorized'));
    }
  });

  deps.hub.attach(io);
  let matchmaking: MatchmakingController | null = null;
  const signaling = attachCallSignaling(io, {
    log: app.log,
    authService: deps.authService,
    callService: createCallService(deps.db),
    hooks: deps.hooks,
    options: {
      ...deps.signaling,
      onCallEnded: async (call) => {
        await matchmaking?.handleCallEnded(call);
      },
      onCallAccepted: async (call) => {
        await deps.socialService.recordCallConnected(call);
      },
    },
  });
  const matchmakingService = createMatchmakingService({
    db: deps.db,
    redis: deps.redis,
    options: {
      queueTimeoutMs: config.MATCHMAKING_QUEUE_TIMEOUT_SECONDS * 1000,
      noMatchAfterMs: config.MATCHMAKING_NO_MATCH_NOTICE_SECONDS * 1000,
      widenAfterMs: config.MATCHMAKING_WIDEN_AFTER_SECONDS * 1000,
      disconnectGraceMs: config.MATCHMAKING_DISCONNECT_GRACE_SECONDS * 1000,
      matchTtlMs: config.MATCHMAKING_MATCH_TTL_SECONDS * 1000,
      skipDailyLimit: config.MATCHMAKING_SKIP_DAILY_LIMIT,
      avoidWindowMs: config.MATCHMAKING_AVOID_WINDOW_MINUTES * 60 * 1000,
      escalationWindowMs: config.MATCHMAKING_AVOID_ESCALATION_HOURS * 3600 * 1000,
      avgMatchSeconds: config.MATCHMAKING_AVG_MATCH_SECONDS,
      ...(deps.matchmaking?.options ?? {}),
    },
  });
  matchmaking = attachMatchmaking(io, {
    log: app.log,
    db: deps.db,
    authService: deps.authService,
    service: matchmakingService,
    signaling,
    options: {
      ...(deps.matchmaking?.sweepIntervalMs !== undefined
        ? { sweepIntervalMs: deps.matchmaking.sweepIntervalMs }
        : {}),
      ...(deps.matchmaking?.limits ? { limits: deps.matchmaking.limits } : {}),
    },
  });

  const socialRealtime = attachSocialRealtime(io, {
    log: app.log,
    authService: deps.authService,
    messaging: deps.messagingService,
    ...(deps.messagingLimits ? { limits: deps.messagingLimits } : {}),
  });

  const roomRealtime = attachRoomRealtime(io, {
    log: app.log,
    authService: deps.authService,
    rooms: deps.roomsService,
    ...(deps.roomLimits ? { limits: deps.roomLimits } : {}),
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;
    const username = socket.data.username as string;
    deps.onConnectionChange?.(io.engine.clientsCount);
    socket.on('disconnect', () => {
      deps.onConnectionChange?.(io.engine.clientsCount);
    });
    app.log.debug({ socketId: socket.id, userId }, 'authenticated socket connected');
    socket.emit('hello', {
      userId,
      username,
      serverTime: new Date().toISOString(),
    });
    socket.on('presence:ping', (_payload: unknown, ack?: unknown) => {
      if (typeof ack === 'function') {
        (ack as (value: unknown) => void)({
          ok: true,
          online: true,
          serverTime: new Date().toISOString(),
        });
      }
    });
    signaling.bindSocket(socket);
    matchmaking?.bindSocket(socket);
    socialRealtime.bindSocket(socket);
    roomRealtime.bindSocket(socket);
  });

  app.addHook('onClose', async () => {
    signaling.close();
    matchmaking?.close();
    socialRealtime.close();
    roomRealtime.close();
    await io.close();
  });

  return io;
}
