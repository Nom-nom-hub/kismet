import type { FastifyInstance, FastifyRequest } from 'fastify';
import { generateCsrfToken } from '@kismet/auth';
import type { ServerConfig } from '@kismet/config';
import { hashIp } from '@kismet/security';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '@kismet/validation';
import type { AppContext, RequestMeta } from '../context.js';
import { parseOrThrow } from '../errors.js';
import {
  CSRF_COOKIE,
  clearAuthCookies,
  csrfCookieOptions,
  requireAuth,
  requireCsrf,
  setAuthCookies,
} from '../plugins/auth.js';
import type { AuthService } from '../services/auth-service.js';

export interface AuthRouteDeps {
  ctx: AppContext;
  authService: AuthService;
}

export function requestMeta(request: FastifyRequest, config: ServerConfig): RequestMeta {
  const secret = config.IP_HASH_SECRET ?? 'kismet-development-ip-hash-secret';
  const userAgentHeader = request.headers['user-agent'];
  return {
    ipHash: hashIp(request.ip, secret),
    userAgent:
      typeof userAgentHeader === 'string' && userAgentHeader.length > 0
        ? userAgentHeader.slice(0, 300)
        : null,
  };
}

export function authRateLimit(config: ServerConfig) {
  return {
    rateLimit: {
      max: config.AUTH_RATE_LIMIT_MAX,
      timeWindow: config.AUTH_RATE_LIMIT_WINDOW,
    },
  };
}

export async function registerAuthRoutes(app: FastifyInstance, deps: AuthRouteDeps): Promise<void> {
  const { ctx, authService } = deps;
  const { config } = ctx;
  const prefix = `${API_PREFIX}/auth`;

  app.post(`${prefix}/register`, { config: authRateLimit(config) }, async (request, reply) => {
    const input = parseOrThrow(registerSchema, request.body);
    const result = await authService.register(input, requestMeta(request, config));
    return reply.code(201).send(successEnvelope(result));
  });

  app.post(`${prefix}/verify-email`, { config: authRateLimit(config) }, async (request) => {
    const input = parseOrThrow(verifyEmailSchema, request.body);
    const result = await authService.verifyEmail(input.token, requestMeta(request, config));
    return successEnvelope(result);
  });

  app.post(
    `${prefix}/resend-verification`,
    { config: authRateLimit(config) },
    async (request, reply) => {
      const input = parseOrThrow(emailOnlySchema, request.body);
      const result = await authService.resendVerification(
        input.email,
        requestMeta(request, config),
      );
      return reply.code(202).send(successEnvelope(result));
    },
  );

  app.post(`${prefix}/login`, { config: authRateLimit(config) }, async (request, reply) => {
    const input = parseOrThrow(loginSchema, request.body);
    const result = await authService.login(input, requestMeta(request, config));
    setAuthCookies(reply, config, result.token, result.csrfToken, result.expiresAt);
    return successEnvelope({ user: result.user, csrfToken: result.csrfToken });
  });

  app.post(
    `${prefix}/logout`,
    { preHandler: [requireAuth, requireCsrf] },
    async (request, reply) => {
      if (request.auth) {
        await authService.logout(request.auth, requestMeta(request, config));
      }
      clearAuthCookies(reply, config);
      return successEnvelope({ loggedOut: true });
    },
  );

  app.post(
    `${prefix}/forgot-password`,
    { config: authRateLimit(config) },
    async (request, reply) => {
      const input = parseOrThrow(emailOnlySchema, request.body);
      const result = await authService.forgotPassword(input.email, requestMeta(request, config));
      return reply.code(202).send(successEnvelope(result));
    },
  );

  app.post(`${prefix}/reset-password`, { config: authRateLimit(config) }, async (request) => {
    const input = parseOrThrow(resetPasswordSchema, request.body);
    await authService.resetPassword(input.token, input.password, requestMeta(request, config));
    return successEnvelope({ reset: true });
  });

  app.post(
    `${prefix}/change-password`,
    { preHandler: [requireAuth, requireCsrf] },
    async (request) => {
      const input = parseOrThrow(changePasswordSchema, request.body);
      if (request.auth) {
        await authService.changePassword(request.auth, input, requestMeta(request, config));
      }
      return successEnvelope({ changed: true });
    },
  );

  // Issues (or re-issues) the readable CSRF cookie for the current session.
  app.get(`${prefix}/csrf`, { preHandler: [requireAuth] }, async (request, reply) => {
    const existing = request.cookies[CSRF_COOKIE];
    const csrfToken = existing && existing.length >= 16 ? existing : generateCsrfToken();
    const expiresAt = request.auth?.session.expiresAt ?? new Date(Date.now() + 3600_000);
    const maxAge = Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
    reply.setCookie(CSRF_COOKIE, csrfToken, csrfCookieOptions(config, maxAge));
    return successEnvelope({ csrfToken });
  });
}
