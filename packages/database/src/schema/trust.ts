import { sql } from 'drizzle-orm';
import {
  bigserial,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  caseStatusEnum,
  moderationActionTypeEnum,
  moderationContextTypeEnum,
  moderationPriorityEnum,
  reportCategoryEnum,
  reportStatusEnum,
  restrictionTypeEnum,
  userRoleEnum,
} from './enums.js';
import { users } from './identity.js';

export const moderationCases = pgTable(
  'moderation_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subjectUserId: uuid('subject_user_id').references(() => users.id, { onDelete: 'set null' }),
    assignedModeratorId: uuid('assigned_moderator_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: caseStatusEnum('status').notNull().default('open'),
    priority: moderationPriorityEnum('priority').notNull().default('medium'),
    summary: text('summary').notNull(),
    resolution: text('resolution'),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('moderation_cases_queue_idx').on(t.status, t.priority, t.openedAt),
    index('moderation_cases_assigned_idx').on(t.assignedModeratorId, t.status),
    index('moderation_cases_subject_idx').on(t.subjectUserId),
    check('moderation_cases_summary_length', sql`char_length(${t.summary}) between 1 and 4000`),
    check(
      'moderation_cases_closed_after_open',
      sql`${t.closedAt} is null or ${t.closedAt} >= ${t.openedAt}`,
    ),
  ],
);

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id').references(() => users.id, { onDelete: 'set null' }),
    reportedUserId: uuid('reported_user_id').references(() => users.id, { onDelete: 'set null' }),
    category: reportCategoryEnum('category').notNull(),
    description: text('description'),
    status: reportStatusEnum('status').notNull().default('open'),
    priority: moderationPriorityEnum('priority').notNull().default('medium'),
    contextType: moderationContextTypeEnum('context_type').notNull().default('other'),
    contextId: uuid('context_id'),
    /** Minimal evidence snapshot (ids, timestamps, excerpt). No video or audio is ever recorded. */
    contextSnapshot: jsonb('context_snapshot')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    caseId: uuid('case_id').references(() => moderationCases.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [
    index('reports_queue_idx').on(t.status, t.priority, t.createdAt),
    index('reports_reported_user_idx').on(t.reportedUserId, t.createdAt),
    index('reports_reporter_idx').on(t.reporterId, t.createdAt),
    index('reports_case_idx').on(t.caseId),
    check(
      'reports_description_length',
      sql`${t.description} is null or char_length(${t.description}) <= 2000`,
    ),
  ],
);

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    caseId: uuid('case_id').references(() => moderationCases.id, { onDelete: 'set null' }),
    moderatorId: uuid('moderator_id').references(() => users.id, { onDelete: 'set null' }),
    targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'set null' }),
    actionType: moderationActionTypeEnum('action_type').notNull(),
    reason: text('reason').notNull(),
    notes: text('notes'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('moderation_actions_case_idx').on(t.caseId, t.createdAt),
    index('moderation_actions_target_idx').on(t.targetUserId, t.createdAt),
    index('moderation_actions_moderator_idx').on(t.moderatorId, t.createdAt),
    check('moderation_actions_reason_length', sql`char_length(${t.reason}) between 1 and 1000`),
    check(
      'moderation_actions_notes_length',
      sql`${t.notes} is null or char_length(${t.notes}) <= 4000`,
    ),
  ],
);

export const accountRestrictions = pgTable(
  'account_restrictions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: restrictionTypeEnum('type').notNull(),
    /** For feature_restriction: matchmaking, messaging, rooms, discovery, events. */
    scopes: text('scopes')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    reason: text('reason').notNull(),
    issuedById: uuid('issued_by_id').references(() => users.id, { onDelete: 'set null' }),
    moderationActionId: uuid('moderation_action_id').references(() => moderationActions.id, {
      onDelete: 'set null',
    }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    /** Null means permanent until lifted. */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    liftedAt: timestamp('lifted_at', { withTimezone: true }),
    liftedById: uuid('lifted_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('account_restrictions_user_idx').on(t.userId, t.expiresAt),
    index('account_restrictions_type_idx').on(t.type),
    check('account_restrictions_reason_length', sql`char_length(${t.reason}) between 1 and 1000`),
    check(
      'account_restrictions_expiry_after_start',
      sql`${t.expiresAt} is null or ${t.expiresAt} > ${t.startsAt}`,
    ),
  ],
);

/**
 * Append-only audit trail for privileged and security-relevant actions.
 * Rows are written by the API/admin only; no update or delete path exists in app code.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: userRoleEnum('actor_role'),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_actor_idx').on(t.actorId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    index('audit_logs_action_idx').on(t.action, t.createdAt),
    index('audit_logs_created_idx').on(t.createdAt),
  ],
);
