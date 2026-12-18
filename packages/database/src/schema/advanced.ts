import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  circleInvitationStatusEnum,
  circleJoinPolicyEnum,
  circleJoinRequestStatusEnum,
  circleMemberRoleEnum,
  circleStatusEnum,
  communityActivityKindEnum,
  promptDepthEnum,
  reputationEventKindEnum,
} from './enums.js';
import { users } from './identity.js';
import { matches } from './matching.js';

/** Small member-created groups with bounded size, join rules and privacy controls (Phase 9). */
export const circles = pgTable(
  'circles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    joinPolicy: circleJoinPolicyEnum('join_policy').notNull().default('request'),
    maxMembers: smallint('max_members').notNull().default(12),
    discoverable: boolean('discoverable').notNull().default(true),
    status: circleStatusEnum('status').notNull().default('active'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [
    index('circles_owner_idx').on(t.ownerId),
    index('circles_discovery_idx').on(t.discoverable, t.status, t.createdAt),
    check('circles_name_length', sql`char_length(${t.name}) between 2 and 60`),
    check('circles_description_length', sql`char_length(${t.description}) <= 500`),
    check('circles_max_members_range', sql`${t.maxMembers} between 3 and 25`),
  ],
);

export const circleMembers = pgTable(
  'circle_members',
  {
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: circleMemberRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.circleId, t.userId] }),
    index('circle_members_user_idx').on(t.userId),
  ],
);

export const circleJoinRequests = pgTable(
  'circle_join_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message'),
    status: circleJoinRequestStatusEnum('status').notNull().default('pending'),
    respondedById: uuid('responded_by_id').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('circle_join_requests_pending_unique')
      .on(t.circleId, t.userId)
      .where(sql`${t.status} = 'pending'`),
    index('circle_join_requests_circle_status_idx').on(t.circleId, t.status),
    index('circle_join_requests_user_status_idx').on(t.userId, t.status),
    check(
      'circle_join_requests_message_length',
      sql`${t.message} is null or char_length(${t.message}) <= 300`,
    ),
  ],
);

export const circleInvitations = pgTable(
  'circle_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    inviterId: uuid('inviter_id').references(() => users.id, { onDelete: 'set null' }),
    inviteeId: uuid('invitee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: circleInvitationStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('circle_invitations_pending_unique')
      .on(t.circleId, t.inviteeId)
      .where(sql`${t.status} = 'pending'`),
    index('circle_invitations_invitee_status_idx').on(t.inviteeId, t.status),
    index('circle_invitations_circle_idx').on(t.circleId),
  ],
);

export const circlePosts = pgTable(
  'circle_posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('circle_posts_circle_created_idx').on(t.circleId, t.createdAt),
    index('circle_posts_author_idx').on(t.authorId),
    check('circle_posts_body_length', sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

export const circlePostReplies = pgTable(
  'circle_post_replies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => circlePosts.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    index('circle_post_replies_post_created_idx').on(t.postId, t.createdAt),
    index('circle_post_replies_author_idx').on(t.authorId),
    check('circle_post_replies_body_length', sql`char_length(${t.body}) between 1 and 1000`),
  ],
);

/**
 * Positive-only reputation ledger. Points are always > 0; there is no deduction
 * path. Every row is idempotent per (user, kind, source) and visible to the member.
 */
export const reputationEvents = pgTable(
  'reputation_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: reputationEventKindEnum('kind').notNull(),
    points: smallint('points').notNull(),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reputation_events_source_unique').on(t.userId, t.kind, t.sourceType, t.sourceId),
    index('reputation_events_user_created_idx').on(t.userId, t.createdAt),
    check('reputation_events_points_positive', sql`${t.points} between 1 and 10`),
    check(
      'reputation_events_source_length',
      sql`char_length(${t.sourceType}) between 1 and 40 and char_length(${t.sourceId}) between 1 and 120`,
    ),
  ],
);

/** Opt-in positive post-call feedback. One row per rater and match. */
export const conversationFeedback = pgTable(
  'conversation_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchId: uuid('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    raterId: uuid('rater_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rateeId: uuid('ratee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    helpful: boolean('helpful').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('conversation_feedback_match_rater_unique').on(t.matchId, t.raterId),
    index('conversation_feedback_ratee_idx').on(t.rateeId),
    check('conversation_feedback_no_self', sql`${t.raterId} <> ${t.rateeId}`),
  ],
);

/** Positive participation badges derived only from positive reputation events. */
export const memberBadges = pgTable(
  'member_badges',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    badgeKey: text('badge_key').notNull(),
    earnedAt: timestamp('earned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.badgeKey] }),
    check('member_badges_key_format', sql`${t.badgeKey} ~ '^[a-z][a-z0-9_]{1,39}$'`),
  ],
);

export const promptDecks = pgTable(
  'prompt_decks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('prompt_decks_slug_unique').on(t.slug),
    check('prompt_decks_slug_format', sql`${t.slug} ~ '^[a-z][a-z0-9-]{1,39}$'`),
  ],
);

export const prompts = pgTable(
  'prompts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deckId: uuid('deck_id')
      .notNull()
      .references(() => promptDecks.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    depth: promptDepthEnum('depth').notNull().default('medium'),
    position: smallint('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('prompts_deck_position_unique').on(t.deckId, t.position),
    check('prompts_text_length', sql`char_length(${t.text}) between 10 and 400`),
  ],
);

export const conversationPreferences = pgTable(
  'conversation_preferences',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    topics: text('topics')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    depth: promptDepthEnum('depth').notNull().default('medium'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('conversation_preferences_topics_max', sql`cardinality(${t.topics}) <= 8`)],
);

export const communityActivities = pgTable(
  'community_activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    kind: communityActivityKindEnum('kind').notNull().default('group_activity'),
    interestSlug: text('interest_slug'),
    languageCode: text('language_code'),
    ctaPath: text('cta_path').notNull().default('/'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('community_activities_slug_unique').on(t.slug),
    index('community_activities_kind_idx').on(t.kind, t.isActive),
    check('community_activities_slug_format', sql`${t.slug} ~ '^[a-z][a-z0-9-]{1,59}$'`),
    check('community_activities_title_length', sql`char_length(${t.title}) between 2 and 100`),
  ],
);

export const activityFavorites = pgTable(
  'activity_favorites',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => communityActivities.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.activityId] }),
    index('activity_favorites_activity_idx').on(t.activityId),
  ],
);

export const languageExchangePreferences = pgTable(
  'language_exchange_preferences',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    nativeLanguage: text('native_language').notNull(),
    learningLanguage: text('learning_language'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'language_exchange_native_format',
      sql`${t.nativeLanguage} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$'`,
    ),
    check(
      'language_exchange_learning_format',
      sql`${t.learningLanguage} is null or ${t.learningLanguage} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$'`,
    ),
    check(
      'language_exchange_not_same',
      sql`${t.learningLanguage} is null or ${t.learningLanguage} <> ${t.nativeLanguage}`,
    ),
  ],
);
