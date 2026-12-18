import type { FastifyInstance } from 'fastify';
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
  /** Overrides for tests (ring timeout, disconnect grace, rate limits). */
  signaling?: SignalingOptions;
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

  const signaling = attachCallSignaling(io, {
    log: app.log,
    authService: deps.authService,
    callService: createCallService(deps.db),
    hooks: deps.hooks,
    options: deps.signaling,
  });

  io.on('connection', (socket) => {
    const userId = socket.data.userId as string;
    const username = socket.data.username as string;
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
  });

  app.addHook('onClose', async () => {
    signaling.close();
    await io.close();
  });

  return io;
}
