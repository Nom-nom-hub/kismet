import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Per-account sign-in backoff (Phase 10). Keyed by SHA-256 of the normalised email
 * address, so raw emails are never stored here. Entries are removed on a successful
 * sign-in and pruned by the cleanup job after they are stale.
 */
export const loginAttempts = pgTable(
  'login_attempts',
  {
    keyHash: text('key_hash').primaryKey(),
    failedCount: integer('failed_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('login_attempts_locked_idx').on(t.lockedUntil),
    index('login_attempts_updated_idx').on(t.updatedAt),
    check('login_attempts_failed_count_check', sql`${t.failedCount} >= 0`),
  ],
);
