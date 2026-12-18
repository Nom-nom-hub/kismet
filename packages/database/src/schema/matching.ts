import { sql } from 'drizzle-orm';
import {
  bigserial,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { calls } from './calls.js';
import { matchKindEnum, matchStatusEnum } from './enums.js';
import { users } from './identity.js';

/**
 * Durable match history for 1:1 video encounters: pair, mode and filters used,
 * timestamps, linked call and outcome. No video or audio content is stored.
 *
 * A member can have at most one active match: partial unique indexes guard both
 * sides. Queue state is ephemeral and lives in `matchmaking_queue` (and Redis
 * for cross-replica coordination when REDIS_URL is set).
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
    /** Linked call record (reused Phase 3 signaling; no media stored). */
    callId: uuid('call_id').references(() => calls.id, { onDelete: 'set null' }),
    /** Filters used by both sides when the pair was formed (interest slugs, language, topic, region). */
    filters: jsonb('filters')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    /** TTL for stale matches; the sweeper ends active matches past this time. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    /** Outcome: completed, skipped, expired or peer_left. */
    endedReason: text('ended_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('matches_user_a_started_idx').on(t.userAId, t.startedAt),
    index('matches_user_b_started_idx').on(t.userBId, t.startedAt),
    index('matches_status_idx').on(t.status),
    index('matches_call_idx').on(t.callId),
    // Pair-history lookups: least/greatest gives one canonical row per unordered pair.
    index('matches_pair_started_idx').on(
      sql`least(${t.userAId}, ${t.userBId})`,
      sql`greatest(${t.userAId}, ${t.userBId})`,
      t.startedAt,
    ),
    uniqueIndex('matches_one_active_user_a_idx')
      .on(t.userAId)
      .where(sql`${t.status} = 'active'`),
    uniqueIndex('matches_one_active_user_b_idx')
      .on(t.userBId)
      .where(sql`${t.status} = 'active'`),
    check('matches_distinct_users', sql`${t.userAId} <> ${t.userBId}`),
    check(
      'matches_ended_after_started',
      sql`${t.endedAt} is null or ${t.endedAt} >= ${t.startedAt}`,
    ),
    check(
      'matches_outcome_allowed',
      sql`${t.endedReason} is null or ${t.endedReason} in ('completed', 'skipped', 'expired', 'peer_left')`,
    ),
  ],
);

/**
 * Ephemeral waiting room. One row per waiting member (primary key prevents double
 * joins); rows are deleted when a pair forms, the member leaves or times out.
 * The queue backend uses PostgreSQL so local dev and tests need no Redis; Redis is
 * used only for cross-replica pairing coordination when REDIS_URL is set.
 */
export const matchmakingQueue = pgTable(
  'matchmaking_queue',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Filters chosen for this queue entry. */
    filters: jsonb('filters')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    joinedSeq: bigserial('joined_seq', { mode: 'number' }).notNull(),
    /** Set while the member has no connected socket; swept after the grace window. */
    disconnectedAt: timestamp('disconnected_at', { withTimezone: true }),
    /** When the member's filters were relaxed automatically, if ever. */
    widenedAt: timestamp('widened_at', { withTimezone: true }),
    /** When the honest "no match right now" notice was sent. */
    noMatchNotifiedAt: timestamp('no_match_notified_at', { withTimezone: true }),
  },
  (t) => [index('matchmaking_queue_joined_idx').on(t.joinedAt, t.joinedSeq)],
);

/** Per-day skip counter used to enforce the configurable skip limit. */
export const matchmakingSkips = pgTable(
  'matchmaking_skips',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** UTC day in YYYY-MM-DD form. */
    day: text('day').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.day] }),
    check('matchmaking_skips_day_format', sql`${t.day} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'`),
    check('matchmaking_skips_count_non_negative', sql`${t.count} >= 0`),
  ],
);
