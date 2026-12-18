import { and, desc, eq, isNull } from 'drizzle-orm';
import { verifyPassword } from '@kismet/auth';
import { ERROR_CODES, type AccountExport } from '@kismet/shared';
import {
  accountRestrictions,
  auditLogs,
  emailVerificationTokens,
  passwordResetTokens,
  profiles,
  sessions,
  userInterests,
  userLanguages,
  users,
  type Database,
} from '@kismet/database';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import { createProfileService } from './profile-service.js';

export function createAccountService(ctx: AppContext) {
  const { db, storage } = ctx;
  const profilesService = createProfileService(ctx);

  return {
    /** Full JSON export of the member's own data. Never includes password hashes or tokens. */
    async exportAccount(userId: string): Promise<AccountExport> {
      const me = await profilesService.getMe(userId);
      const [sessionRows, restrictionRows, auditRows] = await Promise.all([
        db
          .select()
          .from(sessions)
          .where(eq(sessions.userId, userId))
          .orderBy(desc(sessions.createdAt)),
        db
          .select()
          .from(accountRestrictions)
          .where(eq(accountRestrictions.userId, userId))
          .orderBy(desc(accountRestrictions.createdAt)),
        db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.actorId, userId))
          .orderBy(desc(auditLogs.createdAt))
          .limit(200),
      ]);
      return {
        exportedAt: new Date().toISOString(),
        user: me.user,
        profile: me.profile,
        preferences: me.preferences,
        sessions: sessionRows.map((row) => ({
          id: row.id,
          userAgent: row.userAgent,
          createdAt: row.createdAt.toISOString(),
          lastSeenAt: row.lastSeenAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          revokedAt: row.revokedAt?.toISOString() ?? null,
          revokeReason: row.revokeReason,
        })),
        restrictions: restrictionRows.map((row) => ({
          type: row.type,
          scopes: row.scopes,
          reason: row.reason,
          startsAt: row.startsAt.toISOString(),
          expiresAt: row.expiresAt?.toISOString() ?? null,
          liftedAt: row.liftedAt?.toISOString() ?? null,
        })),
        auditLog: auditRows.map((row) => ({
          action: row.action,
          entityType: row.entityType,
          entityId: row.entityId,
          createdAt: row.createdAt.toISOString(),
          metadata: row.metadata,
        })),
      };
    },

    /**
     * Soft-delete and anonymise the account. The row stays so foreign keys and
     * moderation history remain intact, but the email, username, password and
     * profile content are removed and every session is revoked.
     */
    async deleteAccount(
      userId: string,
      password: string,
      meta: RequestMeta,
    ): Promise<{ deleted: true }> {
      const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!user || user.status !== 'active') {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Account not found.');
      }
      const ok = await verifyPassword(user.passwordHash ?? '', password);
      if (!ok) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
          { path: 'password', message: 'Password is incorrect' },
        ]);
      }
      const [profile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const now = new Date();
      const anonymisedEmail = `deleted+${userId}@deleted.kismet.local`;
      const anonymisedUsername = `deleted_${userId.replace(/-/g, '').slice(0, 10)}`;

      await db.transaction(async (tx) => {
        await tx
          .update(users)
          .set({
            status: 'deleted',
            deletedAt: now,
            email: anonymisedEmail,
            username: anonymisedUsername,
            passwordHash: null,
            updatedAt: now,
          })
          .where(eq(users.id, userId));
        await tx
          .update(profiles)
          .set({
            displayName: 'Deleted member',
            bio: '',
            avatarUrl: null,
            bannerUrl: null,
            countryCode: null,
            city: null,
            timezone: null,
            socialLinks: [],
            visibility: 'private',
            discoverable: false,
            showOnlineStatus: false,
            updatedAt: now,
          })
          .where(eq(profiles.userId, userId));
        await tx.delete(userInterests).where(eq(userInterests.userId, userId));
        await tx.delete(userLanguages).where(eq(userLanguages.userId, userId));
        await tx
          .update(sessions)
          .set({ revokedAt: now, revokeReason: 'account_deleted' })
          .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
        await tx.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId));
        await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
      });

      if (profile?.avatarUrl) await storage.remove(profile.avatarUrl);
      await writeAudit(db, {
        actorId: userId,
        actorRole: user.role,
        action: 'account.deleted',
        entityType: 'user',
        entityId: userId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
      });
      return { deleted: true };
    },
  };
}

export type AccountService = ReturnType<typeof createAccountService>;
export type { Database };
