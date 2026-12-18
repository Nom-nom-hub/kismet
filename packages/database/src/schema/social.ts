import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { calls } from './calls.js';
import { friendshipStatusEnum } from './enums.js';
import { users } from './identity.js';
import { matches } from './matching.js';

export const interests = pgTable(
  'interests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('interests_slug_unique').on(t.slug),
    index('interests_category_idx').on(t.category),
    check('interests_slug_format', sql`${t.slug} ~ '^[a-z][a-z0-9_-]{1,39}$'`),
    check('interests_name_length', sql`char_length(${t.name}) between 1 and 60`),
  ],
);

export const userInterests = pgTable(
  'user_interests',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    interestId: uuid('interest_id')
      .notNull()
      .references(() => interests.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.interestId] }),
    index('user_interests_interest_idx').on(t.interestId),
  ],
);

export const friendships = pgTable(
  'friendships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: uuid('addressee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: friendshipStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one pending/accepted friendship per unordered pair, in either direction.
    // Declined/cancelled rows stay as history and do not block a later request.
    uniqueIndex('friendships_canonical_pair_unique')
      .on(
        sql`least(${t.requesterId}, ${t.addresseeId})`,
        sql`greatest(${t.requesterId}, ${t.addresseeId})`,
      )
      .where(sql`${t.status} in ('pending', 'accepted')`),
    index('friendships_addressee_status_idx').on(t.addresseeId, t.status),
    index('friendships_requester_status_idx').on(t.requesterId, t.status),
    index('friendships_pair_idx').on(
      sql`least(${t.requesterId}, ${t.addresseeId})`,
      sql`greatest(${t.requesterId}, ${t.addresseeId})`,
    ),
    check('friendships_no_self_request', sql`${t.requesterId} <> ${t.addresseeId}`),
  ],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.blockerId, t.blockedId] }),
    index('blocks_blocked_idx').on(t.blockedId),
    check('blocks_no_self_block', sql`${t.blockerId} <> ${t.blockedId}`),
    check('blocks_reason_length', sql`${t.reason} is null or char_length(${t.reason}) <= 280`),
  ],
);

/** One row per member and matchmaking call that connected, for the "recently met" list. */
export const recentlyMet = pgTable(
  'recently_met',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    otherUserId: uuid('other_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    matchId: uuid('match_id').references(() => matches.id, { onDelete: 'set null' }),
    callId: uuid('call_id').references(() => calls.id, { onDelete: 'set null' }),
    metAt: timestamp('met_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('recently_met_user_match_unique').on(t.userId, t.matchId),
    index('recently_met_user_met_idx').on(t.userId, t.metAt),
    check('recently_met_no_self', sql`${t.userId} <> ${t.otherUserId}`),
  ],
);
