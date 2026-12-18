import type { FastifyInstance } from 'fastify';
import { Server as SocketIOServer } from 'socket.io';
import type { ServerConfig } from '@kismet/config';
import { isOriginAllowed } from '@kismet/security';
import { SOCKET_PATH } from '@kismet/realtime';

/**
 * Attaches the Socket.IO gateway to the Fastify HTTP server.
 *
 * Phase 1: transport only. No client events are registered and no product data is
 * accepted, so there is nothing to authorize yet. Phase 3 adds session-cookie
 * handshake authentication, per-event validation, rate limits and channel authz.
 */
export function createSocketGateway(app: FastifyInstance, config: ServerConfig): SocketIOServer {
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

  io.on('connection', (socket) => {
    app.log.debug({ socketId: socket.id }, 'socket connected (unauthenticated transport only)');
    socket.on('disconnect', (reason) => {
      app.log.debug({ socketId: socket.id, reason }, 'socket disconnected');
    });
  });

  app.addHook('onClose', async () => {
    await io.close();
  });

  return io;
}
