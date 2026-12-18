import { createHash } from 'node:crypto';
import { and, desc, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import {
  EMAIL_VERIFICATION_TTL_HOURS,
  PASSWORD_RESET_TTL_MINUTES,
  expiryFromNow,
  generateCsrfToken,
  generateOpaqueToken,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  passwordNeedsRehash,
  sessionExpiry,
  validatePasswordPolicy,
  verifyPassword,
} from '@kismet/auth';
import {
  AGE_POLICY_VERSION,
  ERROR_CODES,
  TERMS_VERSION,
  type AuthResponse,
  type RegisterResponse,
  type SessionSummary,
  type SessionUser,
} from '@kismet/shared';
import {
  accountRestrictions,
  emailVerificationTokens,
  loginAttempts,
  matchmakingPreferences,
  passwordResetTokens,
  profiles,
  sessions,
  userPreferences,
  users,
  type Database,
} from '@kismet/database';
import type { ChangePasswordInput, LoginInput, RegisterInput } from '@kismet/validation';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import type { SessionHooks } from './session-hooks.js';
import type { NotificationService } from './notification-service.js';

type UserRow = typeof users.$inferSelect;
type SessionRow = typeof sessions.$inferSelect;

export interface AuthContext {
  session: SessionRow;
  user: UserRow;
}

export function toSessionUser(user: UserRow): SessionUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerifiedAt !== null,
    dateOfBirth: user.dateOfBirth,
    ageAssuranceStatus: user.ageAssuranceStatus,
    createdAt: user.createdAt.toISOString(),
    termsVersion: user.termsVersion,
    agePolicyVersion: user.agePolicyVersion,
  };
}

/** Human-readable device label derived from the User-Agent header. */
export function describeUserAgent(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent;
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Safari\//.test(ua)
            ? 'Safari'
            : /curl\//i.test(ua)
              ? 'curl'
              : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad|iOS/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : null;
  return os ? `${browser} on ${os}` : browser;
}

function policyError(
  password: string,
  context: { email?: string; username?: string; displayName?: string },
) {
  const result = validatePasswordPolicy(password, context);
  if (result.ok) return;
  const messages: Record<string, string> = {
    TOO_SHORT: 'Password is too short.',
    TOO_LONG: 'Password is too long.',
    COMMON_PASSWORD: 'Choose a less common password.',
    CONTAINS_IDENTIFIER: 'Do not use your name, username or email in your password.',
  };
  throw new AppError(
    ERROR_CODES.VALIDATION_ERROR,
    'The request contains invalid input.',
    result.failures.map((failure) => ({
      path: 'password',
      code: failure,
      message: messages[failure] ?? 'Password does not meet the policy.',
    })),
  );
}

export function createAuthService(
  ctx: AppContext,
  hooks?: SessionHooks,
  notifier?: Pick<NotificationService, 'create'>,
) {
  const { db, config, email } = ctx;
  const notifySecurity = async (userId: string, event: string): Promise<void> => {
    try {
      await notifier?.create({ userId, type: 'security', entityType: 'security', data: { event } });
    } catch {
      // A notification failure must never block a security action.
    }
  };
  const notifyRevoked = (sessionIds: string[], reason: string) => {
    if (sessionIds.length === 0) return;
    try {
      hooks?.onSessionsRevoked(sessionIds, reason);
    } catch {
      // Session revocation must succeed even if a hook fails.
    }
  };
  const devMode = config.NODE_ENV !== 'production' && email.transport === 'console';
  const idleTimeoutMs = config.SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;

  let dummyHashPromise: Promise<string> | null = null;
  const dummyHash = (): Promise<string> => {
    dummyHashPromise ??= hashPassword('kismet-timing-equalisation-placeholder');
    return dummyHashPromise;
  };

  const appLink = (path: string): string => `${config.APP_PUBLIC_URL.replace(/\/+$/, '')}${path}`;

  async function activeRestriction(userId: string): Promise<'ban' | 'suspension' | null> {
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

  async function issueVerification(userId: string, to: string): Promise<string> {
    const { token, tokenHash } = generateOpaqueToken();
    await db.insert(emailVerificationTokens).values({
      userId,
      tokenHash,
      expiresAt: expiryFromNow(EMAIL_VERIFICATION_TTL_HOURS * 60),
    });
    const link = appLink(`/verify-email?token=${encodeURIComponent(token)}`);
    await email.send({
      to,
      subject: 'Verify your Kismet email address',
      text: [
        'Welcome to Kismet.',
        '',
        'Confirm your email address to finish creating your account:',
        link,
        '',
        `This link expires in ${EMAIL_VERIFICATION_TTL_HOURS} hours.`,
        'If you did not create a Kismet account, you can ignore this message.',
      ].join('\n'),
    });
    return link;
  }

  return {
    async register(input: RegisterInput, meta: RequestMeta): Promise<RegisterResponse> {
      policyError(input.password, {
        email: input.email,
        username: input.username,
        displayName: input.displayName,
      });

      const existingByEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      if (existingByEmail.length > 0) {
        // Do not reveal whether the address is registered. Tell the owner instead.
        await email.send({
          to: input.email,
          subject: 'Someone tried to register with your Kismet email',
          text: [
            'An account already exists for this email address.',
            'If this was you, sign in or reset your password:',
            appLink('/login'),
            appLink('/forgot-password'),
          ].join('\n'),
        });
        return { status: 'verification_sent', email: input.email };
      }

      const existingByUsername = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, input.username))
        .limit(1);
      if (existingByUsername.length > 0) {
        throw new AppError(ERROR_CODES.CONFLICT, 'That username is already taken.', [
          { path: 'username', message: 'That username is already taken' },
        ]);
      }

      const passwordHash = await hashPassword(input.password);
      const now = new Date();
      const userId = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(users)
          .values({
            email: input.email,
            username: input.username,
            passwordHash,
            dateOfBirth: input.dateOfBirth,
            termsAcceptedAt: now,
            termsVersion: TERMS_VERSION,
            agePolicyAcceptedAt: now,
            agePolicyVersion: AGE_POLICY_VERSION,
          })
          .returning({ id: users.id });
        if (!created) throw new Error('User insert returned no row');
        await tx.insert(profiles).values({ userId: created.id, displayName: input.displayName });
        await tx.insert(userPreferences).values({ userId: created.id });
        await tx.insert(matchmakingPreferences).values({ userId: created.id });
        return created.id;
      });

      const link = await issueVerification(userId, input.email);
      await writeAudit(db, {
        actorId: userId,
        actorRole: 'member',
        action: 'auth.register',
        entityType: 'user',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          termsVersion: TERMS_VERSION,
          agePolicyVersion: AGE_POLICY_VERSION,
          ageAssuranceStatus: 'self_declared',
        },
      });
      return {
        status: 'verification_sent',
        email: input.email,
        ...(devMode ? { devLink: link } : {}),
      };
    },

    async verifyEmail(
      token: string,
      meta: RequestMeta,
    ): Promise<{ verified: true; username: string }> {
      const tokenHash = hashSessionToken(token);
      const [row] = await db
        .select()
        .from(emailVerificationTokens)
        .where(eq(emailVerificationTokens.tokenHash, tokenHash))
        .limit(1);
      if (!row || row.usedAt) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This verification link is not valid.');
      }
      if (row.expiresAt.getTime() <= Date.now()) {
        throw new AppError(
          ERROR_CODES.TOKEN_EXPIRED,
          'This verification link has expired. Request a new one.',
        );
      }
      const [user] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
      if (!user || user.status !== 'active') {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This verification link is not valid.');
      }
      const now = new Date();
      await db.transaction(async (tx) => {
        await tx
          .update(emailVerificationTokens)
          .set({ usedAt: now })
          .where(eq(emailVerificationTokens.id, row.id));
        if (!user.emailVerifiedAt) {
          await tx
            .update(users)
            .set({ emailVerifiedAt: now, updatedAt: now })
            .where(eq(users.id, user.id));
        }
      });
      await writeAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'auth.email_verified',
        entityType: 'user',
        entityId: user.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
      return { verified: true, username: user.username };
    },

    async resendVerification(emailAddress: string, meta: RequestMeta): Promise<RegisterResponse> {
      const [user] = await db.select().from(users).where(eq(users.email, emailAddress)).limit(1);
      let devLink: string | undefined;
      if (user && user.status === 'active' && !user.emailVerifiedAt) {
        devLink = await issueVerification(user.id, user.email);
        await writeAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.verification_resent',
          entityType: 'user',
          entityId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
        });
      }
      return {
        status: 'verification_sent',
        email: emailAddress,
        ...(devMode && devLink ? { devLink } : {}),
      };
    },

    async login(
      input: LoginInput,
      meta: RequestMeta,
    ): Promise<AuthResponse & { token: string; sessionId: string; expiresAt: Date }> {
      // Per-account backoff: keyed by a hash of the email so no raw address is stored.
      const backoffKey = createHash('sha256')
        .update(input.email.trim().toLowerCase())
        .digest('hex');
      const [attempt] = await db
        .select()
        .from(loginAttempts)
        .where(eq(loginAttempts.keyHash, backoffKey))
        .limit(1);
      const nowMs = Date.now();
      if (attempt?.lockedUntil && attempt.lockedUntil.getTime() > nowMs) {
        const retryAfterSeconds = Math.ceil((attempt.lockedUntil.getTime() - nowMs) / 1000);
        await writeAudit(db, {
          actorId: null,
          actorRole: null,
          action: 'auth.login_blocked',
          entityType: 'user',
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { reason: 'backoff' },
        });
        throw new AppError(
          ERROR_CODES.RATE_LIMITED,
          'Too many sign-in attempts. Try again later.',
          {
            retryAfterSeconds,
          },
        );
      }

      const [user] = await db.select().from(users).where(eq(users.email, input.email)).limit(1);
      const storedHash = user?.passwordHash ?? (await dummyHash());
      const passwordOk = await verifyPassword(storedHash, input.password);

      if (!user || !user.passwordHash || !passwordOk) {
        const failedAt = new Date();
        const [updated] = await db
          .insert(loginAttempts)
          .values({ keyHash: backoffKey, failedCount: 1, updatedAt: failedAt })
          .onConflictDoUpdate({
            target: loginAttempts.keyHash,
            set: { failedCount: sql`${loginAttempts.failedCount} + 1`, updatedAt: failedAt },
          })
          .returning({ failedCount: loginAttempts.failedCount });
        const failedCount = updated?.failedCount ?? 1;
        if (failedCount >= config.LOGIN_MAX_ATTEMPTS) {
          const exponent = failedCount - config.LOGIN_MAX_ATTEMPTS;
          const delaySeconds = Math.min(
            config.LOGIN_BACKOFF_MAX_SECONDS,
            config.LOGIN_BACKOFF_BASE_SECONDS * 2 ** Math.min(exponent, 20),
          );
          await db
            .update(loginAttempts)
            .set({ lockedUntil: new Date(failedAt.getTime() + delaySeconds * 1000) })
            .where(eq(loginAttempts.keyHash, backoffKey));
        }
        await writeAudit(db, {
          actorId: user?.id ?? null,
          actorRole: user?.role ?? null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: user?.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { reason: 'invalid_credentials', failedCount },
        });
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Email or password is incorrect.');
      }

      if (
        user.status === 'deactivated' ||
        user.status === 'deleted' ||
        user.status === 'pending_deletion'
      ) {
        await writeAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.login_blocked',
          entityType: 'user',
          entityId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { reason: user.status },
        });
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Email or password is incorrect.');
      }
      if (user.deletedAt) {
        throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Email or password is incorrect.');
      }

      // Restricted, suspended and banned members may still sign in so they can see their
      // restriction notice and submit an appeal. Feature paths enforce the restriction.
      const restriction = await activeRestriction(user.id);
      if (restriction || user.status === 'suspended') {
        await writeAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.login_restricted',
          entityType: 'user',
          entityId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
          metadata: { restriction: restriction ?? 'suspended', status: user.status },
        });
      }

      if (!user.emailVerifiedAt) {
        throw new AppError(
          ERROR_CODES.EMAIL_NOT_VERIFIED,
          'Verify your email address before signing in.',
        );
      }

      const now = new Date();
      let passwordHash = user.passwordHash;
      if (passwordNeedsRehash(user.passwordHash)) {
        passwordHash = await hashPassword(input.password);
      }
      const { token, tokenHash } = generateSessionToken();
      const expiresAt = sessionExpiry(now, config.SESSION_TTL_DAYS);
      const [session] = await db
        .insert(sessions)
        .values({
          userId: user.id,
          tokenHash,
          userAgent: meta.userAgent,
          ipHash: meta.ipHash,
          expiresAt,
        })
        .returning();
      if (!session) throw new Error('Session insert returned no row');
      await db
        .update(users)
        .set({ lastActiveAt: now, ...(passwordHash !== user.passwordHash ? { passwordHash } : {}) })
        .where(eq(users.id, user.id));
      await db.delete(loginAttempts).where(eq(loginAttempts.keyHash, backoffKey));

      await writeAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'auth.login',
        entityType: 'session',
        entityId: session.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });

      return {
        user: toSessionUser(user),
        csrfToken: generateCsrfToken(),
        token,
        sessionId: session.id,
        expiresAt,
      };
    },

    async logout(auth: AuthContext, meta: RequestMeta): Promise<void> {
      await db
        .update(sessions)
        .set({ revokedAt: new Date(), revokeReason: 'logout' })
        .where(and(eq(sessions.id, auth.session.id), isNull(sessions.revokedAt)));
      notifyRevoked([auth.session.id], 'logout');
      await writeAudit(db, {
        actorId: auth.user.id,
        actorRole: auth.user.role,
        action: 'auth.logout',
        entityType: 'session',
        entityId: auth.session.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
    },

    async changePassword(
      auth: AuthContext,
      input: ChangePasswordInput,
      meta: RequestMeta,
    ): Promise<void> {
      const ok = await verifyPassword(auth.user.passwordHash ?? '', input.currentPassword);
      if (!ok) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
          { path: 'currentPassword', message: 'Current password is incorrect' },
        ]);
      }
      policyError(input.newPassword, {
        email: auth.user.email,
        username: auth.user.username,
      });
      if (input.currentPassword === input.newPassword) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
          { path: 'newPassword', message: 'Choose a password you have not just used' },
        ]);
      }
      const passwordHash = await hashPassword(input.newPassword);
      const now = new Date();
      const revokedIds = await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({ passwordHash, passwordChangedAt: now, updatedAt: now })
          .where(eq(users.id, auth.user.id));
        const revoked = await tx
          .update(sessions)
          .set({ revokedAt: now, revokeReason: 'password_changed' })
          .where(
            and(
              eq(sessions.userId, auth.user.id),
              ne(sessions.id, auth.session.id),
              isNull(sessions.revokedAt),
            ),
          )
          .returning({ id: sessions.id });
        return revoked.map((row) => row.id);
      });
      notifyRevoked(revokedIds, 'password_changed');
      await notifySecurity(auth.user.id, 'password_changed');
      await writeAudit(db, {
        actorId: auth.user.id,
        actorRole: auth.user.role,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: auth.user.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
    },

    async forgotPassword(emailAddress: string, meta: RequestMeta): Promise<RegisterResponse> {
      const [user] = await db.select().from(users).where(eq(users.email, emailAddress)).limit(1);
      let devLink: string | undefined;
      if (user && user.status === 'active' && !user.deletedAt) {
        const { token, tokenHash } = generateOpaqueToken();
        const now = new Date();
        await db.transaction(async (tx) => {
          await tx
            .update(passwordResetTokens)
            .set({ usedAt: now })
            .where(
              and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)),
            );
          await tx.insert(passwordResetTokens).values({
            userId: user.id,
            tokenHash,
            requestedIpHash: meta.ipHash,
            expiresAt: expiryFromNow(PASSWORD_RESET_TTL_MINUTES),
          });
        });
        const link = appLink(`/reset-password?token=${encodeURIComponent(token)}`);
        await email.send({
          to: user.email,
          subject: 'Reset your Kismet password',
          text: [
            'We received a request to reset your Kismet password.',
            '',
            link,
            '',
            `This link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes and can be used once.`,
            'If you did not ask for this, you can ignore this message.',
          ].join('\n'),
        });
        devLink = link;
        await writeAudit(db, {
          actorId: user.id,
          actorRole: user.role,
          action: 'auth.password_reset_requested',
          entityType: 'user',
          entityId: user.id,
          ipHash: meta.ipHash,
          userAgent: meta.userAgent,
        });
      }
      return {
        status: 'verification_sent',
        email: emailAddress,
        ...(devMode && devLink ? { devLink } : {}),
      };
    },

    async resetPassword(token: string, newPassword: string, meta: RequestMeta): Promise<void> {
      const tokenHash = hashSessionToken(token);
      const [row] = await db
        .select()
        .from(passwordResetTokens)
        .where(eq(passwordResetTokens.tokenHash, tokenHash))
        .limit(1);
      if (!row || row.usedAt) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This reset link is not valid.');
      }
      if (row.expiresAt.getTime() <= Date.now()) {
        throw new AppError(
          ERROR_CODES.TOKEN_EXPIRED,
          'This reset link has expired. Request a new one.',
        );
      }
      const [user] = await db.select().from(users).where(eq(users.id, row.userId)).limit(1);
      if (!user || user.status !== 'active' || user.deletedAt) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This reset link is not valid.');
      }
      policyError(newPassword, { email: user.email, username: user.username });
      const passwordHash = await hashPassword(newPassword);
      const now = new Date();
      const revokedIds = await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({
            passwordHash,
            passwordChangedAt: now,
            emailVerifiedAt: user.emailVerifiedAt ?? now,
            updatedAt: now,
          })
          .where(eq(users.id, user.id));
        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(eq(passwordResetTokens.id, row.id));
        const revoked = await tx
          .update(sessions)
          .set({ revokedAt: now, revokeReason: 'password_reset' })
          .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)))
          .returning({ id: sessions.id });
        return revoked.map((row) => row.id);
      });
      notifyRevoked(revokedIds, 'password_reset');
      await notifySecurity(user.id, 'password_reset');
      await writeAudit(db, {
        actorId: user.id,
        actorRole: user.role,
        action: 'auth.password_reset',
        entityType: 'user',
        entityId: user.id,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
    },

    /** Resolves a raw session cookie value. Returns null for any invalid or revoked session. */
    async resolveSession(token: string): Promise<AuthContext | null> {
      const tokenHash = hashSessionToken(token);
      const [row] = await db
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      if (!row) return null;
      const { session, user } = row;
      const now = new Date();
      if (session.revokedAt) return null;
      if (session.expiresAt.getTime() <= now.getTime()) return null;
      if (session.lastSeenAt.getTime() + idleTimeoutMs <= now.getTime()) {
        await db
          .update(sessions)
          .set({ revokedAt: now, revokeReason: 'idle_timeout' })
          .where(and(eq(sessions.id, session.id), isNull(sessions.revokedAt)));
        return null;
      }
      if (
        user.deletedAt ||
        user.status === 'deactivated' ||
        user.status === 'deleted' ||
        user.status === 'pending_deletion'
      ) {
        await db
          .update(sessions)
          .set({ revokedAt: now, revokeReason: 'account_status' })
          .where(and(eq(sessions.id, session.id), isNull(sessions.revokedAt)));
        return null;
      }
      // Suspended, banned and restricted members keep a session so they can open the
      // safety centre and appeal. Every feature path checks restrictions separately.
      if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
        await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, session.id));
        await db.update(users).set({ lastActiveAt: now }).where(eq(users.id, user.id));
      }
      return { session, user };
    },

    /**
     * Read-only check used by the realtime gateway: is this session id still usable?
     * Mirrors the checks in resolveSession without updating lastSeenAt.
     */
    async isSessionActive(sessionId: string): Promise<boolean> {
      const [row] = await db
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.id, sessionId))
        .limit(1);
      if (!row) return false;
      const { session, user } = row;
      const now = Date.now();
      if (session.revokedAt) return false;
      if (session.expiresAt.getTime() <= now) return false;
      if (session.lastSeenAt.getTime() + idleTimeoutMs <= now) return false;
      if (
        user.deletedAt ||
        user.status === 'deactivated' ||
        user.status === 'deleted' ||
        user.status === 'pending_deletion'
      ) {
        return false;
      }
      // Realtime sessions are closed while a suspension or ban is active; the member
      // can still sign in over HTTP to read the notice and appeal.
      const restriction = await activeRestriction(user.id);
      return restriction === null;
    },

    async listSessions(userId: string, currentSessionId: string): Promise<SessionSummary[]> {
      const rows = await db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, new Date()),
          ),
        )
        .orderBy(desc(sessions.lastSeenAt));
      return rows.map((row) => ({
        id: row.id,
        current: row.id === currentSessionId,
        userAgent: row.userAgent,
        deviceLabel: describeUserAgent(row.userAgent),
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
      }));
    },

    async revokeSession(
      userId: string,
      sessionId: string,
      meta: RequestMeta,
    ): Promise<{ revoked: true }> {
      const updated = await db
        .update(sessions)
        .set({ revokedAt: new Date(), revokeReason: 'user_revoked' })
        .where(
          and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)),
        )
        .returning({ id: sessions.id });
      if (updated.length === 0) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Session not found.');
      }
      notifyRevoked([sessionId], 'user_revoked');
      await writeAudit(db, {
        actorId: userId,
        action: 'auth.session_revoked',
        entityType: 'session',
        entityId: sessionId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
      return { revoked: true };
    },

    async revokeAllSessions(
      userId: string,
      keepSessionId: string | null,
      meta: RequestMeta,
    ): Promise<{ revoked: number }> {
      const conditions = [eq(sessions.userId, userId), isNull(sessions.revokedAt)];
      if (keepSessionId) conditions.push(ne(sessions.id, keepSessionId));
      const updated = await db
        .update(sessions)
        .set({ revokedAt: new Date(), revokeReason: 'revoked_all' })
        .where(and(...conditions))
        .returning({ id: sessions.id });
      notifyRevoked(
        updated.map((row) => row.id),
        'revoked_all',
      );
      if (updated.length > 0) await notifySecurity(userId, 'sessions_revoked_all');
      await writeAudit(db, {
        actorId: userId,
        action: 'auth.sessions_revoked_all',
        entityType: 'user',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { revoked: updated.length },
      });
      return { revoked: updated.length };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
export type { Database };
