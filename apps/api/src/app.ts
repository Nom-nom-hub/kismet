import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Redis } from 'ioredis';
import type { ServerConfig } from '@kismet/config';
import { createDb, type DatabasePool } from '@kismet/database';
import {
  PERMISSIONS_POLICY,
  REDACT_PATHS,
  isOriginAllowed,
  requestLogFields,
  responseLogFields,
} from '@kismet/security';
import { LIMITS, errorEnvelope } from '@kismet/shared';
import type { AppContext } from './context.js';
import { AppError, toErrorEnvelope } from './errors.js';
import type { SignalingOptions } from './signaling.js';
import type { MatchmakingOptions } from './services/matchmaking-service.js';
import { registerAuthPlugin } from './plugins/auth.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerDevRoutes } from './routes/dev.js';
import { registerFileRoutes } from './routes/files.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMetricsRoute } from './routes/metrics.js';
import { createMetricsRegistry } from './metrics.js';
import { createErrorTracker } from './services/error-tracking.js';
import { registerMeRoutes } from './routes/me.js';
import { registerProfileRoutes } from './routes/profiles.js';
import { registerSocialRoutes } from './routes/social.js';
import { registerSafetyRoutes } from './routes/safety.js';
import { registerModerationRoutes } from './routes/moderation.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerMessagingRoutes } from './routes/messaging.js';
import { registerRoomsRoutes } from './routes/rooms.js';
import { registerEventsRoutes } from './routes/events.js';
import { registerNotificationRoutes } from './routes/notifications.js';
import { registerRtcRoutes } from './routes/rtc.js';
import { createAccountService } from './services/account-service.js';
import { createAuthService } from './services/auth-service.js';
import { createEmailSender } from './services/email.js';
import { createProfileService } from './services/profile-service.js';
import { createLocalAvatarStorage } from './services/storage.js';
import { createSessionHooks } from './services/session-hooks.js';
import { createSocketGateway } from './socket.js';
import { createRealtimeBus } from './realtime-bus.js';
import { createNotificationService } from './services/notification-service.js';
import { createSocialService } from './services/social-service.js';
import { createMessagingService } from './services/messaging-service.js';
import { createRoomsService } from './services/rooms-service.js';
import { createEventsService } from './services/events-service.js';
import { createLiveKitAdapter, type LiveKitAdapter } from './services/livekit.js';
import {
  createAgeAssuranceProvider,
  createAgeAssuranceService,
  type AgeAssuranceProvider,
} from './services/age-assurance.js';
import { createTrustService } from './services/trust-service.js';
import { createAdminAuthService } from './services/admin-auth-service.js';
import { createAdminService } from './services/admin-service.js';
import { registerAdminAuthPlugin } from './plugins/admin-auth.js';
import { registerAdvancedRoutes } from './routes/advanced.js';
import { createAdvancedService } from './services/advanced-service.js';
import { createReputationService } from './services/reputation-service.js';

export interface BuildAppOptions {
  config: ServerConfig;
  pool: DatabasePool;
  redis?: Redis | null;
  /** Set to false in tests to silence logs. */
  logger?: boolean;
  /** Overrides for call signaling timers and rate limits (tests only). */
  signaling?: SignalingOptions;
  /** Overrides for matchmaking timers, limits and sweeper tick (tests only). */
  matchmaking?: {
    options?: MatchmakingOptions;
    sweepIntervalMs?: number;
    limits?: { eventsPerWindow: number; eventsWindowMs: number };
  };
  /** Overrides for rooms/events timers, limits, LiveKit adapter and sweeper (tests only). */
  rooms?: {
    limits?: {
      inviteCreationsPerHour?: number;
      chatSendsPerWindow?: number;
      chatWindowMs?: number;
    };
    socketLimits?: {
      eventsPerWindow: number;
      eventsWindowMs: number;
      sendsPerWindow: number;
      sendsWindowMs: number;
    };
    reminderLeadMinutes?: number;
    /** Set to 0 in tests to disable background sweeping. */
    sweepIntervalMs?: number;
    livekit?: LiveKitAdapter;
  };
  /** Overrides the age-assurance adapter (tests only). */
  ageAssurance?: { provider?: AgeAssuranceProvider };
  /** Overrides for messaging rate limits (tests only). */
  messaging?: {
    rateLimits?: { sendsPerWindow: number; sendsWindowMs: number };
    socketLimits?: {
      eventsPerWindow: number;
      eventsWindowMs: number;
      sendsPerWindow: number;
      sendsWindowMs: number;
    };
  };
}

export interface KismetApp {
  app: FastifyInstance;
  io: ReturnType<typeof createSocketGateway>;
  ctx: AppContext;
  services: {
    rooms: ReturnType<typeof createRoomsService>;
    events: ReturnType<typeof createEventsService>;
  };
}

const SAFE_REQUEST_ID = /^[a-zA-Z0-9_-]{8,64}$/;

function buildLoggerOptions(config: ServerConfig): Record<string, unknown> {
  return {
    level: config.LOG_LEVEL,
    redact: { paths: [...REDACT_PATHS], censor: '[REDACTED]' },
    base: { service: 'kismet-api', version: config.APP_VERSION, env: config.NODE_ENV },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    formatters: {
      level: (label: string) => ({ level: label }),
    },
    // Keep raw IP addresses, cookies, headers and query strings out of request logs.
    serializers: {
      req: (request: Parameters<typeof requestLogFields>[0]) => requestLogFields(request),
      res: (response: { statusCode?: unknown }) => responseLogFields(response),
    },
  };
}

export async function buildApp(options: BuildAppOptions): Promise<KismetApp> {
  const { config, pool } = options;
  const redis = options.redis ?? null;
  const metrics = createMetricsRegistry();
  let wsConnections = 0;

  const app = Fastify({
    logger: options.logger === false ? false : buildLoggerOptions(config),
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 256 * 1024,
    genReqId: (request) => {
      const incoming = request.headers['x-request-id'];
      if (typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming)) return incoming;
      return randomUUID();
    },
  });

  // --- Security headers (helmet + Permissions-Policy) -----------------------
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: config.NODE_ENV === 'production' ? { maxAge: 15552000, includeSubDomains: true } : false,
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('permissions-policy', PERMISSIONS_POLICY);
    reply.header('x-request-id', String(request.id));
    return payload;
  });

  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions?.url ?? 'unmatched';
    metrics.observeHttp(
      request.method,
      route.split('?')[0] ?? route,
      reply.statusCode,
      reply.elapsedTime,
    );
  });

  // --- CORS: explicit origin allowlist --------------------------------------
  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      callback(null, isOriginAllowed(origin, config.CORS_ORIGINS));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-request-id', 'x-csrf-token'],
    maxAge: 600,
  });

  // --- Rate limiting (in-memory in Phase 1; Redis store when REDIS_URL is set) ---
  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
    // Some proxied or half-closed connections have no resolved IP; rate limit them
    // under a shared key instead of failing the request.
    keyGenerator: (request) => request.ip ?? request.raw.socket?.remoteAddress ?? 'unknown',
    errorResponseBuilder: (request, context) => ({
      statusCode: 429,
      ...errorEnvelope({
        code: 'RATE_LIMITED',
        message: `Too many requests. Try again in ${context.after}.`,
        requestId: String(request.id),
      }),
    }),
    // Shared counters across replicas when Redis is configured; in-process memory otherwise.
    // If the Redis store fails, allow the request (availability) and let /readyz report the
    // dependency failure instead of turning every request into a 500.
    ...(redis ? { redis, skipOnError: true } : {}),
  });

  const errorTracker = createErrorTracker({
    ...(config.ERROR_TRACKING_WEBHOOK_URL ? { url: config.ERROR_TRACKING_WEBHOOK_URL } : {}),
    log: app.log,
    environment: config.NODE_ENV,
    version: config.APP_VERSION,
  });

  // --- Errors: always the shared error envelope -----------------------------
  app.setNotFoundHandler((request, reply) => {
    reply.code(404).send(
      errorEnvelope({
        code: 'NOT_FOUND',
        message: `Route ${request.method} ${request.url.split('?')[0]} was not found.`,
        requestId: String(request.id),
      }),
    );
  });

  app.setErrorHandler((unknownError, request, reply) => {
    if (unknownError instanceof AppError) {
      return reply
        .code(unknownError.statusCode)
        .send(toErrorEnvelope(unknownError, String(request.id)));
    }
    const error = unknownError as { statusCode?: unknown; code?: unknown; message?: unknown };
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 500) {
      request.log.error({ err: unknownError, requestId: request.id }, 'Unhandled request error');
      errorTracker.capture(unknownError, {
        requestId: String(request.id),
        method: request.method,
        path: request.url.split('?')[0] ?? '/',
      });
    } else {
      request.log.info(
        { code: error.code, statusCode, requestId: request.id },
        'Client request error',
      );
    }
    const safeStatus = statusCode >= 400 && statusCode < 600 ? statusCode : 500;
    return reply.code(safeStatus).send(toErrorEnvelope(error, String(request.id)));
  });

  // --- Uploads (avatars) -----------------------------------------------------
  await app.register(multipart, {
    limits: {
      fileSize: LIMITS.avatarMaxBytes,
      files: 1,
      fields: 5,
      fieldSize: 1024,
    },
  });

  // --- Services --------------------------------------------------------------
  const db = createDb(pool);
  const ctx: AppContext = {
    config,
    db,
    pool,
    email: createEmailSender(config, app.log),
    storage: createLocalAvatarStorage(config),
    log: app.log,
  };
  const sessionHooks = createSessionHooks();
  const hub = createRealtimeBus();
  const notificationService = createNotificationService({ db, hub });
  const authService = createAuthService(ctx, sessionHooks, notificationService);
  const profileService = createProfileService(ctx);
  const accountService = createAccountService(ctx);
  const socialService = createSocialService({ ctx, notifications: notificationService });
  const ageAssuranceService = createAgeAssuranceService({
    db,
    config,
    provider: options.ageAssurance?.provider ?? createAgeAssuranceProvider(config),
  });
  const trustService = createTrustService({
    db,
    ageAssurance: ageAssuranceService,
    notifications: notificationService,
  });
  const messagingService = createMessagingService({
    db,
    hub,
    social: socialService,
    notifications: notificationService,
    trust: trustService,
    ...(options.messaging?.rateLimits ? { rateLimits: options.messaging.rateLimits } : {}),
  });

  const livekit =
    options.rooms?.livekit ??
    createLiveKitAdapter({
      enabled: config.LIVEKIT_ENABLED,
      url: config.LIVEKIT_URL,
      apiKey: config.LIVEKIT_API_KEY,
      apiSecret: config.LIVEKIT_API_SECRET,
      log: app.log,
    });
  const roomsService = createRoomsService({
    ctx,
    hub,
    social: socialService,
    notifications: notificationService,
    livekit,
    ...(options.rooms?.limits ? { limits: options.rooms.limits } : {}),
  });
  const eventsService = createEventsService({
    ctx,
    social: socialService,
    notifications: notificationService,
    rooms: roomsService,
    ...(options.rooms?.reminderLeadMinutes !== undefined
      ? { leadMinutes: options.rooms.reminderLeadMinutes }
      : {}),
  });

  const reputationService = createReputationService({ db });
  const advancedService = createAdvancedService({ ctx, social: socialService });

  const adminAuthService = createAdminAuthService(ctx);
  const adminService = createAdminService({
    ctx,
    redis,
    hub,
    livekit,
    notifications: notificationService,
  });

  // --- Session cookies, origin validation, CSRF helpers ----------------------
  await registerAuthPlugin(app, { config, authService });
  await registerAdminAuthPlugin(app, { config, adminAuthService });

  // --- Routes ----------------------------------------------------------------
  await registerHealthRoutes(app, { config, pool, redis });
  await registerMetricsRoute(app, {
    config,
    pool,
    registry: metrics,
    getWsConnections: () => wsConnections,
  });
  await registerAuthRoutes(app, { ctx, authService });
  await registerMeRoutes(app, { ctx, authService, profileService, accountService });
  await registerProfileRoutes(app, { ctx, profileService });
  await registerSocialRoutes(app, { ctx, socialService });
  await registerSafetyRoutes(app, { ctx, trustService, ageAssurance: ageAssuranceService });
  await registerModerationRoutes(app, { ctx, trustService });
  await registerAdminRoutes(app, { ctx, adminAuthService, adminService, trustService });
  await registerMessagingRoutes(app, { ctx, messagingService });
  await registerRoomsRoutes(app, { ctx, roomsService });
  await registerEventsRoutes(app, { ctx, eventsService });
  await registerNotificationRoutes(app, { notificationService });
  await registerAdvancedRoutes(app, { ctx, advancedService, reputationService });
  await registerFileRoutes(app, { ctx });
  await registerDevRoutes(app, { ctx });
  await registerRtcRoutes(app, { ctx });

  // --- Realtime transport ----------------------------------------------------
  const io = createSocketGateway(app, config, {
    authService,
    hooks: sessionHooks,
    db,
    redis,
    signaling: options.signaling,
    matchmaking: options.matchmaking,
    hub,
    socialService,
    messagingService,
    roomsService,
    ...(options.rooms?.socketLimits ? { roomLimits: options.rooms.socketLimits } : {}),
    ...(options.messaging?.socketLimits ? { messagingLimits: options.messaging.socketLimits } : {}),
    onConnectionChange: (count: number) => {
      wsConnections = count;
    },
  });

  const sweepIntervalMs = options.rooms?.sweepIntervalMs ?? 60_000;
  const swept: { timer: NodeJS.Timeout | null } = { timer: null };
  if (sweepIntervalMs > 0) {
    swept.timer = setInterval(() => {
      void (async () => {
        try {
          await roomsService.runExpirySweep();
          await roomsService.runInvitationExpirySweep();
          await eventsService.runReminderSweep();
        } catch (error) {
          app.log.warn({ err: error }, 'rooms/events sweeper tick failed');
        }
      })();
    }, sweepIntervalMs);
    swept.timer.unref?.();
  }
  app.addHook('onClose', async () => {
    if (swept.timer) clearInterval(swept.timer);
  });

  await app.ready();
  return { app, io, ctx, services: { rooms: roomsService, events: eventsService } };
}
