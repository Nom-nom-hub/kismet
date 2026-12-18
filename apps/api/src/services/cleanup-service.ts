import type { DatabasePool } from '@kismet/database';

export interface CleanupResult {
  sessions: number;
  adminSessions: number;
  emailVerificationTokens: number;
  passwordResetTokens: number;
  notifications: number;
  loginAttempts: number;
  roomInvitations: number;
  total: number;
}

export interface CleanupOptions {
  /** Reference time (tests only); defaults to now. */
  now?: Date;
  /** How long to keep revoked rows after revocation (default 30 days). */
  revokedRetentionDays?: number;
}

async function run(pool: DatabasePool, sqlText: string, params: unknown[]): Promise<number> {
  const result = await pool.query(sqlText, params);
  return result.rowCount ?? 0;
}

/**
 * Retention cleanup (Phase 10). Deletes expired/revoked rows that are only needed for
 * recent history. Safe to run on a schedule; each statement is idempotent and bounded
 * by time, and nothing here touches active members or live content.
 */
export async function runCleanup(
  pool: DatabasePool,
  options: CleanupOptions = {},
): Promise<CleanupResult> {
  const now = options.now ?? new Date();
  const retentionMs = (options.revokedRetentionDays ?? 30) * 24 * 60 * 60 * 1000;
  const cutoff = new Date(now.getTime() - retentionMs);

  // Sessions: expired, or revoked longer ago than the retention window.
  const sessions = await run(
    pool,
    `delete from sessions
      where expires_at < $1
         or (revoked_at is not null and revoked_at < $2)`,
    [now, cutoff],
  );
  const adminSessions = await run(
    pool,
    `delete from admin_sessions
      where expires_at < $1
         or (revoked_at is not null and revoked_at < $2)`,
    [now, cutoff],
  );
  const emailVerificationTokens = await run(
    pool,
    `delete from email_verification_tokens
      where expires_at < $1
         or (used_at is not null and used_at < $2)`,
    [now, cutoff],
  );
  const passwordResetTokens = await run(
    pool,
    `delete from password_reset_tokens
      where expires_at < $1
         or (used_at is not null and used_at < $2)`,
    [now, cutoff],
  );
  const notifications = await run(
    pool,
    `delete from notifications
      where expires_at is not null and expires_at < $1`,
    [now],
  );
  const loginAttempts = await run(
    pool,
    `delete from login_attempts
      where updated_at < $1
        and (locked_until is null or locked_until < $2)`,
    [cutoff, now],
  );
  const roomInvitations = await run(
    pool,
    `delete from room_invitations
      where expires_at < $1
        and status not in ('pending')`,
    [now],
  );

  const total =
    sessions +
    adminSessions +
    emailVerificationTokens +
    passwordResetTokens +
    notifications +
    loginAttempts +
    roomInvitations;
  return {
    sessions,
    adminSessions,
    emailVerificationTokens,
    passwordResetTokens,
    notifications,
    loginAttempts,
    roomInvitations,
    total,
  };
}
