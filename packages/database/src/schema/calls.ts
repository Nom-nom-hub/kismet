import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';

export const callStatusEnum = pgEnum('call_status', ['ringing', 'accepted', 'ended']);

/**
 * Durable record of 1:1 calls: who invited whom, whether the call was accepted and how it
 * ended. No media, SDP or ICE candidates are stored: signaling payloads stay in memory and
 * are never persisted. At most one active (ringing or accepted) call may touch a user.
 */
export const calls = pgTable(
  'calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    callerId: uuid('caller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    calleeId: uuid('callee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: callStatusEnum('status').notNull().default('ringing'),
    endedReason: text('ended_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
  },
  (t) => [
    index('calls_caller_created_idx').on(t.callerId, t.createdAt),
    index('calls_callee_created_idx').on(t.calleeId, t.createdAt),
    index('calls_status_idx').on(t.status),
    uniqueIndex('calls_one_active_caller_idx')
      .on(t.callerId)
      .where(sql`${t.status} in ('ringing', 'accepted')`),
    uniqueIndex('calls_one_active_callee_idx')
      .on(t.calleeId)
      .where(sql`${t.status} in ('ringing', 'accepted')`),
    check('calls_distinct_users', sql`${t.callerId} <> ${t.calleeId}`),
    check('calls_ended_after_created', sql`${t.endedAt} is null or ${t.endedAt} >= ${t.createdAt}`),
    check(
      'calls_accepted_after_created',
      sql`${t.acceptedAt} is null or ${t.acceptedAt} >= ${t.createdAt}`,
    ),
  ],
);
