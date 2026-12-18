import { createHash, timingSafeEqual } from 'node:crypto';
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import {
  generateCsrfToken,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '@kismet/auth';
import {
  ERROR_CODES,
  isStaffRole,
  permissionsForRole,
  type AdminSessionUser,
  type AdminPermission,
} from '@kismet/shared';
import { accountRestrictions, adminSessions, users } from '@kismet/database';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';

type AdminUserRow = typeof users.$inferSelect;
type AdminSessionRow = typeof adminSessions.$inferSelect;

export interface AdminAuthContext {
  session: AdminSessionRow;
  user: AdminUserRow;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createAdminAuthService(ctx: AppContext) {
  const { db, config } = ctx;
  const idleTimeoutMs = config.ADMIN_SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;

  let dummyHashPromise: Promise<string> | null = null;
  const dummyHash = (): Promise<string> => {
    dummyHashPromise ??= hashPassword('kismet-admin-timing-equalisation-placeholder');
    return dummyHashPromise;
  };

  async function activeSuspensionOrBan(userId: string): Promise<'ban' | 'suspension' | null> {
    const now = new Date();
    const rows = await db
      .select({ type: accountRestrictions.type })
      .from(accountRestrictions)
      .where(
        and(
          eq(accountRestrictions.userId, userId),
          isNull(accountRestrictions.liftedAt),
          lte(accountRestrictions.startsAt, now),
          or(isNull(accountRestrictions.expiresAt), gt(accountRestrictions.expiresAt, now)),
          or(eq(accountRestrictions.type, 'ban'), eq(accountRestrictions.type, 'suspension')),
        ),
      );
    if (rows.some((row) => row.type === 'ban')) return 'ban';
    if (rows.some((row) => row.type === 'suspension')) return 'suspension';
    return null;
  }

  async function hasStaffAccess(user: AdminUserRow): Promise<boolean> {
    if (!isStaffRole(user.role) || user.status !== 'active' || user.deletedAt) return false;
    return (await activeSuspensionOrBan(user.id)) === null;
  }

  function toAdminSessionUser(user: AdminUserRow): AdminSessionUser {
    if (!isStaffRole(user.role)) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'This account does not have admin access.');
    }
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      permissions: permissionsForRole(user.role),
      lastActiveAt: user.lastActiveAt?.toISOString() ?? null,
    };
  }

  return {
    async login(
      email: string,
      password: string,
      meta: RequestMeta,
    ): Promise<{
      user: AdminSessionUser;
      token: string;
      csrfToken: string;
      expiresAt: Date;
      sessionId: string;
    }> {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      const storedHash = user?.passwordHash ?? (await dummyHash());
      const passwordOk = await verifyPassword(storedHash, password);
      if (!user || !user.passwordHash || !passwordOk) {
        await writeAudit(db, {
          actorId: user?.id ?? null,
          actorRole: user?.role ?? null,
          action: 'admin.login_failed',
          entityType: 'admin_session',
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { reason: 'invalid_credentials' },
        });
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Email or password is incorrect.');
      }
      if (!(await hasStaffAccess(user))) {
        await writeAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'admin.login_denied',
          entityType: 'user',
          entityId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: {
            reason: !isStaffRole(user.role) ? 'not_staff' : 'account_not_active',
          },
        });
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'This account does not have admin console access.',
        );
      }

      const now = new Date();
      const { token, tokenHash } = generateSessionToken();
      const csrfToken = generateCsrfToken();
      const expiresAt = new Date(now.getTime() + config.ADMIN_SESSION_TTL_HOURS * 3600_000);
      const [session] = await db
        .insert(adminSessions)
        .values({
          userId: user.id,
          tokenHash,
          csrfTokenHash: sha256(csrfToken),
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          expiresAt,
        })
        .returning();
      if (!session) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Could not create session.');
      await db.update(users).set({ lastActiveAt: now }).where(eq(users.id, user.id));
      await writeAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'admin.login',
        entityType: 'admin_session',
        entityId: session.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
      return {
        user: toAdminSessionUser(user),
        token,
        csrfToken,
        expiresAt,
        sessionId: session.id,
      };
    },

    async resolveSession(token: string): Promise<AdminAuthContext | null> {
      const tokenHash = hashSessionToken(token);
      const [row] = await db
        .select({ session: adminSessions, user: users })
        .from(adminSessions)
        .innerJoin(users, eq(adminSessions.userId, users.id))
        .where(eq(adminSessions.tokenHash, tokenHash))
        .limit(1);
      if (!row) return null;
      const { session, user } = row;
      const now = new Date();
      const revoke = async (reason: string): Promise<null> => {
        await db
          .update(adminSessions)
          .set({ revokedAt: now, revokeReason: reason })
          .where(and(eq(adminSessions.id, session.id), isNull(adminSessions.revokedAt)));
        return null;
      };
      if (session.revokedAt) return null;
      if (session.expiresAt.getTime() <= now.getTime()) return null;
      if (session.lastSeenAt.getTime() + idleTimeoutMs <= now.getTime()) {
        return revoke('idle_timeout');
      }
      if (!(await hasStaffAccess(user))) return revoke('role_or_status');
      if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
        await db
          .update(adminSessions)
          .set({ lastSeenAt: now })
          .where(eq(adminSessions.id, session.id));
        await db.update(users).set({ lastActiveAt: now }).where(eq(users.id, user.id));
      }
      return { session, user };
    },

    async logout(auth: AdminAuthContext, meta: RequestMeta): Promise<void> {
      const now = new Date();
      await db
        .update(adminSessions)
        .set({ revokedAt: now, revokeReason: 'logout' })
        .where(and(eq(adminSessions.id, auth.session.id), isNull(adminSessions.revokedAt)));
      await writeAudit(db, {
        actorId: auth.user.id,
        actorRole: auth.user.role,
        action: 'admin.logout',
        entityType: 'admin_session',
        entityId: auth.session.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
    },

    verifyCsrf(auth: AdminAuthContext, headerValue: string | undefined): boolean {
      if (!headerValue) return false;
      return safeEqualHex(sha256(headerValue), auth.session.csrfTokenHash);
    },

    toSessionUser: toAdminSessionUser,

    hasPermission(role: string | null | undefined, permission: AdminPermission): boolean {
      return permissionsForRole(role).includes(permission);
    },
  };
}

export type AdminAuthService = ReturnType<typeof createAdminAuthService>;
