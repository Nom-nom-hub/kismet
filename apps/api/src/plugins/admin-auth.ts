import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from '@kismet/config';
import { ERROR_CODES, hasAdminPermission, type AdminPermission } from '@kismet/shared';
import { AppError } from '../errors.js';
import type { AdminAuthContext, AdminAuthService } from '../services/admin-auth-service.js';

export const ADMIN_SESSION_COOKIE = 'kismet_admin_session';
export const ADMIN_CSRF_COOKIE = 'kismet_admin_csrf';
export const ADMIN_CSRF_HEADER = 'x-csrf-token';

declare module 'fastify' {
  interface FastifyRequest {
    adminAuth: AdminAuthContext | null;
  }
}

function adminCookieOptions(config: ServerConfig, httpOnly: boolean, maxAgeSeconds: number) {
  return {
    httpOnly,
    secure: config.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    path: '/',
    domain: config.COOKIE_DOMAIN,
    maxAge: maxAgeSeconds,
  };
}

export function setAdminCookies(
  reply: FastifyReply,
  config: ServerConfig,
  token: string,
  csrfToken: string,
  expiresAt: Date,
): void {
  const maxAge = Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  reply.setCookie(ADMIN_SESSION_COOKIE, token, adminCookieOptions(config, true, maxAge));
  reply.setCookie(ADMIN_CSRF_COOKIE, csrfToken, adminCookieOptions(config, false, maxAge));
}

export function clearAdminCookies(reply: FastifyReply, config: ServerConfig): void {
  reply.clearCookie(ADMIN_SESSION_COOKIE, {
    ...adminCookieOptions(config, true, 0),
    maxAge: undefined,
  });
  reply.clearCookie(ADMIN_CSRF_COOKIE, {
    ...adminCookieOptions(config, false, 0),
    maxAge: undefined,
  });
}

export async function requireAdmin(request: FastifyRequest): Promise<void> {
  if (!request.adminAuth) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Sign in to the admin console to continue.');
  }
}

export function requirePermission(permission: AdminPermission) {
  return async (request: FastifyRequest): Promise<void> => {
    await requireAdmin(request);
    const user = request.adminAuth?.user;
    if (!user || !hasAdminPermission(user.role, permission)) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Your admin role does not include permission for this action.',
      );
    }
  };
}

export async function requireAdminCsrf(request: FastifyRequest): Promise<void> {
  if (!request.adminAuth) {
    throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Sign in to the admin console to continue.');
  }
  const cookie = request.cookies[ADMIN_CSRF_COOKIE];
  const header = request.headers[ADMIN_CSRF_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  if (
    !cookie ||
    !value ||
    cookie.length !== value.length ||
    !timingSafeEqual(Buffer.from(cookie, 'utf8'), Buffer.from(value, 'utf8'))
  ) {
    throw new AppError(
      ERROR_CODES.CSRF_FAILED,
      'Your admin security token is missing or invalid. Refresh the page and try again.',
    );
  }
  const hash = createHash('sha256').update(value).digest('hex');
  const expected = request.adminAuth.session.csrfTokenHash;
  const a = Buffer.from(hash, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError(
      ERROR_CODES.CSRF_FAILED,
      'Your admin security token is missing or invalid. Refresh the page and try again.',
    );
  }
}

export interface AdminAuthPluginDeps {
  config: ServerConfig;
  adminAuthService: AdminAuthService;
}

/**
 * Resolves the separate admin session cookie into request.adminAuth. Member
 * cookies are never read here and admin cookies are never read by member routes.
 */
export async function registerAdminAuthPlugin(
  app: FastifyInstance,
  deps: AdminAuthPluginDeps,
): Promise<void> {
  const { adminAuthService } = deps;
  app.decorateRequest('adminAuth', null);
  app.addHook('onRequest', async (request) => {
    const token = request.cookies[ADMIN_SESSION_COOKIE];
    if (token) {
      request.adminAuth = await adminAuthService.resolveSession(token);
    }
  });
}
