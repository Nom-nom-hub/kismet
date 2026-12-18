import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { matchKindEnum, matchStatusEnum } from './enums.js';
import { users } from './identity.js';

/**
 * Match history for 1:1 video encounters. Live queue state is ephemeral and
 * lives in Redis (Phase 4); this table is the durable record for recently-met,
 * safety evidence and matchmaking analytics.
 */
export const matches = pgTable(
  'matches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userAId: uuid('user_a_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userBId: uuid('user_b_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: matchKindEnum('kind').notNull().default('random'),
    status: matchStatusEnum('status').notNull().default('active'),
    /** User who ended or skipped the match, when known. */
    initiatorId: uuid('initiator_id').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    endedReason: text('ended_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('matches_user_a_started_idx').on(t.userAId, t.startedAt),
    index('matches_user_b_started_idx').on(t.userBId, t.startedAt),
    index('matches_status_idx').on(t.status),
    check('matches_distinct_users', sql`${t.userAId} <> ${t.userBId}`),
    check(
      'matches_ended_after_started',
      sql`${t.endedAt} is null or ${t.endedAt} >= ${t.startedAt}`,
    ),
  ],
);
