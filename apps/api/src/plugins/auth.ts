import { timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from '@kismet/config';
import { isOriginAllowed } from '@kismet/security';
import { ERROR_CODES } from '@kismet/shared';
import { AppError } from '../errors.js';
import type { AuthContext, AuthService } from '../services/auth-service.js';

export const SESSION_COOKIE = 'kismet_session';
export const CSRF_COOKIE = 'kismet_csrf';
export const CSRF_HEADER = 'x-csrf-token';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}

export function sessionCookieOptions(config: ServerConfig, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    domain: config.COOKIE_DOMAIN,
    maxAge: maxAgeSeconds,
  };
}

export function csrfCookieOptions(config: ServerConfig, maxAgeSeconds: number) {
  return {
    httpOnly: false,
    secure: config.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    domain: config.COOKIE_DOMAIN,
    maxAge: maxAgeSeconds,
  };
}

export function setAuthCookies(
  reply: FastifyReply,
  config: ServerConfig,
  token: string,
  csrfToken: string,
  expiresAt: Date,
): void {
  const maxAge = Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  reply.setCookie(SESSION_COOKIE, token, sessionCookieOptions(config, maxAge));
  reply.setCookie(CSRF_COOKIE, csrfToken, csrfCookieOptions(config, maxAge));
}

export function clearAuthCookies(reply: FastifyReply, config: ServerConfig): void {
  reply.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(config, 0), maxAge: undefined });
  reply.clearCookie(CSRF_COOKIE, { ...csrfCookieOptions(config, 0), maxAge: undefined });
}

/** preHandler: rejects the request unless a valid session cookie was resolved. */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  if (!request.auth) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Sign in to continue.');
  }
}

/**
 * preHandler: double-submit CSRF check for cookie-authenticated state changes.
 * The `kismet_csrf` cookie value must equal the `x-csrf-token` header.
 */
export async function requireCsrf(request: FastifyRequest): Promise<void> {
  const cookie = request.cookies[CSRF_COOKIE];
  const header = request.headers[CSRF_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  if (
    !cookie ||
    !value ||
    cookie.length !== value.length ||
    !timingSafeEqual(Buffer.from(cookie, 'utf8'), Buffer.from(value, 'utf8'))
  ) {
    throw new AppError(
      ERROR_CODES.CSRF_FAILED,
      'Your security token is missing or invalid. Refresh the page and try again.',
    );
  }
}

export interface AuthPluginDeps {
  config: ServerConfig;
  authService: AuthService;
}

/**
 * Registers cookie parsing, strict Origin validation for state-changing API calls,
 * and session resolution from the HttpOnly session cookie.
 */
export async function registerAuthPlugin(
  app: FastifyInstance,
  deps: AuthPluginDeps,
): Promise<void> {
  const { config, authService } = deps;
  await app.register(fastifyCookie);
  app.decorateRequest('auth', null);

  app.addHook('onRequest', async (request) => {
    const method = request.method.toUpperCase();
    const path = request.url.split('?')[0] ?? '';
    const isMutating =
      method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    if (isMutating && path.startsWith('/api/v1/')) {
      const origin = request.headers.origin;
      if (!origin || !isOriginAllowed(origin, config.CORS_ORIGINS)) {
        throw new AppError(ERROR_CODES.ORIGIN_NOT_ALLOWED, 'This request origin is not allowed.');
      }
    }
    const token = request.cookies[SESSION_COOKIE];
    if (token) {
      request.auth = await authService.resolveSession(token);
    }
  });
}
