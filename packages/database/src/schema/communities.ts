import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  communityMemberRoleEnum,
  communityVisibilityEnum,
  eventStatusEnum,
  eventVisibilityEnum,
  invitationStatusEnum,
  roomJoinPolicyEnum,
  roomJoinRequestStatusEnum,
  roomKindEnum,
  roomMemberRoleEnum,
  roomMemberStatusEnum,
  roomStatusEnum,
  roomVisibilityEnum,
  rsvpStatusEnum,
} from './enums.js';
import { circles } from './advanced.js';
import { users } from './identity.js';

export const communities = pgTable(
  'communities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    visibility: communityVisibilityEnum('visibility').notNull().default('public'),
    category: text('category'),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    avatarUrl: text('avatar_url'),
    bannerUrl: text('banner_url'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('communities_slug_unique').on(t.slug),
    index('communities_owner_idx').on(t.ownerId),
    index('communities_visibility_idx').on(t.visibility),
    check('communities_slug_format', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{1,59}$'`),
    check('communities_name_length', sql`char_length(${t.name}) between 2 and 60`),
    check('communities_description_length', sql`char_length(${t.description}) <= 500`),
  ],
);

export const communityMembers = pgTable(
  'community_members',
  {
    communityId: uuid('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: communityMemberRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.communityId, t.userId] }),
    index('community_members_user_idx').on(t.userId),
  ],
);

export const rooms = pgTable(
  'rooms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    communityId: uuid('community_id').references(() => communities.id, { onDelete: 'set null' }),
    /** Linked circle (Phase 9). Rooms and events can belong to one small circle. */
    circleId: uuid('circle_id').references(() => circles.id, { onDelete: 'set null' }),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    hostId: uuid('host_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    category: text('category'),
    language: text('language'),
    interests: text('interests')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    visibility: roomVisibilityEnum('visibility').notNull().default('public'),
    kind: roomKindEnum('kind').notNull().default('open'),
    status: roomStatusEnum('status').notNull().default('draft'),
    joinPolicy: roomJoinPolicyEnum('join_policy').notNull().default('open'),
    isLocked: boolean('is_locked').notNull().default(false),
    capacity: smallint('capacity').notNull().default(12),
    isTemporary: boolean('is_temporary').notNull().default(false),
    scheduledStartAt: timestamp('scheduled_start_at', { withTimezone: true }),
    scheduledEndAt: timestamp('scheduled_end_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    coverUrl: text('cover_url'),
    /** Room name on the SFU (LiveKit, Phase 6). Null until the room goes live. */
    sfuRoomName: text('sfu_room_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('rooms_slug_unique').on(t.slug),
    uniqueIndex('rooms_sfu_room_name_unique').on(t.sfuRoomName),
    index('rooms_visibility_status_idx').on(t.visibility, t.status),
    index('rooms_scheduled_idx').on(t.status, t.scheduledStartAt),
    index('rooms_community_idx').on(t.communityId),
    index('rooms_circle_idx').on(t.circleId),
    index('rooms_expiry_idx').on(t.expiresAt),
    index('rooms_discovery_idx').on(t.visibility, t.status, t.category),
    check('rooms_slug_format', sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{1,79}$'`),
    check('rooms_name_length', sql`char_length(${t.name}) between 1 and 60`),
    check('rooms_description_length', sql`char_length(${t.description}) <= 500`),
    check('rooms_capacity_range', sql`${t.capacity} between 2 and 500`),
    check(
      'rooms_schedule_window',
      sql`${t.scheduledEndAt} is null or ${t.scheduledStartAt} is null or ${t.scheduledEndAt} > ${t.scheduledStartAt}`,
    ),
  ],
);

export const roomMemberships = pgTable(
  'room_memberships',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: roomMemberRoleEnum('role').notNull().default('participant'),
    status: roomMemberStatusEnum('status').notNull().default('joined'),
    invitedById: uuid('invited_by_id').references(() => users.id, { onDelete: 'set null' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }),
    leftAt: timestamp('left_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.roomId, t.userId] }),
    index('room_memberships_user_status_idx').on(t.userId, t.status),
    check(
      'room_memberships_left_after_join',
      sql`${t.leftAt} is null or ${t.joinedAt} is null or ${t.leftAt} >= ${t.joinedAt}`,
    ),
  ],
);

export const roomJoinRequests = pgTable(
  'room_join_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message'),
    status: roomJoinRequestStatusEnum('status').notNull().default('pending'),
    respondedById: uuid('responded_by_id').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('room_join_requests_pending_unique')
      .on(t.roomId, t.userId)
      .where(sql`${t.status} = 'pending'`),
    index('room_join_requests_room_status_idx').on(t.roomId, t.status),
    index('room_join_requests_user_status_idx').on(t.userId, t.status),
  ],
);

export const roomInvitations = pgTable(
  'room_invitations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    inviterId: uuid('inviter_id').references(() => users.id, { onDelete: 'set null' }),
    /** Null for link-based invitations (token_hash is set instead). */
    inviteeId: uuid('invitee_id').references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash'),
    status: invitationStatusEnum('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    maxUses: integer('max_uses'),
    useCount: integer('use_count').notNull().default(0),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedById: uuid('revoked_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('room_invitations_token_hash_unique').on(t.tokenHash),
    uniqueIndex('room_invitations_pending_user_unique')
      .on(t.roomId, t.inviteeId)
      .where(sql`${t.status} = 'pending' and ${t.inviteeId} is not null`),
    index('room_invitations_invitee_status_idx').on(t.inviteeId, t.status),
    index('room_invitations_room_idx').on(t.roomId),
    index('room_invitations_expires_idx').on(t.expiresAt),
    check(
      'room_invitations_uses_check',
      sql`${t.useCount} >= 0 and (${t.maxUses} is null or (${t.maxUses} between 1 and 1000 and ${t.useCount} <= ${t.maxUses}))`,
    ),
    check(
      'room_invitations_target_or_token',
      sql`${t.inviteeId} is not null or ${t.tokenHash} is not null`,
    ),
  ],
);

export const roomBans = pgTable(
  'room_bans',
  {
    roomId: uuid('room_id')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bannedById: uuid('banned_by_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.userId] }), index('room_bans_user_idx').on(t.userId)],
);

export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    communityId: uuid('community_id').references(() => communities.id, { onDelete: 'set null' }),
    circleId: uuid('circle_id').references(() => circles.id, { onDelete: 'set null' }),
    roomId: uuid('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    timezone: text('timezone').notNull().default('UTC'),
    visibility: eventVisibilityEnum('visibility').notNull().default('public'),
    status: eventStatusEnum('status').notNull().default('scheduled'),
    capacity: integer('capacity'),
    coverUrl: text('cover_url'),
    reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledById: uuid('cancelled_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('events_starts_status_idx').on(t.startsAt, t.status),
    index('events_community_idx').on(t.communityId),
    index('events_circle_idx').on(t.circleId),
    index('events_room_idx').on(t.roomId),
    index('events_reminder_idx')
      .on(t.startsAt)
      .where(sql`${t.reminderSentAt} is null`),
    check('events_title_length', sql`char_length(${t.title}) between 1 and 100`),
    check('events_description_length', sql`char_length(${t.description}) <= 2000`),
    check('events_time_window', sql`${t.endsAt} > ${t.startsAt}`),
    check('events_capacity_range', sql`${t.capacity} is null or ${t.capacity} between 2 and 5000`),
  ],
);

export const eventRsvps = pgTable(
  'event_rsvps',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: rsvpStatusEnum('status').notNull().default('going'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    index('event_rsvps_user_idx').on(t.userId),
  ],
);
