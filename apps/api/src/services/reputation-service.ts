import { and, desc, eq, or, sql } from 'drizzle-orm';
import {
  BADGE_CATALOG,
  ERROR_CODES,
  GOOD_CONVERSATION_MIN_SECONDS,
  REPUTATION_RULES,
  type MemberBadge,
  type RateableMatchesResponse,
  type ReputationBreakdownItem,
  type ReputationKind,
  type ReputationRule,
  type ReputationSummary,
} from '@kismet/shared';
import {
  conversationFeedback,
  memberBadges,
  matches,
  profiles,
  reputationEvents,
  users,
  type Database,
} from '@kismet/database';
import type { ConversationFeedbackInput } from '@kismet/validation';
import { AppError } from '../errors.js';

type Executor = Pick<Database, 'select' | 'insert' | 'execute'>;

interface MatchRowLike {
  id: string;
  userAId: string;
  userBId: string;
  startedAt: Date;
  endedAt: Date | null;
}

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

const RULES: ReputationRule[] = [
  REPUTATION_RULES.conversationCompleted,
  REPUTATION_RULES.positiveFeedback,
  REPUTATION_RULES.goodStanding,
  REPUTATION_RULES.helpfulReport,
].map((rule) => ({
  kind: rule.kind,
  label: rule.label,
  description: rule.description,
  points: rule.points,
}));

const POINTS: Record<ReputationKind, number> = {
  conversation_completed: REPUTATION_RULES.conversationCompleted.points,
  positive_feedback: REPUTATION_RULES.positiveFeedback.points,
  good_standing: REPUTATION_RULES.goodStanding.points,
  helpful_report: REPUTATION_RULES.helpfulReport.points,
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Inserts one positive reputation event. Duplicate sources are ignored. */
export async function awardReputationEvent(
  db: Executor,
  userId: string,
  kind: ReputationKind,
  sourceType: string,
  sourceId: string,
): Promise<void> {
  if (!userId) return;
  await db
    .insert(reputationEvents)
    .values({
      userId,
      kind,
      points: POINTS[kind],
      sourceType,
      sourceId: sourceId.slice(0, 120),
    })
    .onConflictDoNothing();
}

/** Awards both participants when a completed conversation lasted long enough. */
export async function awardCompletedMatchEvents(db: Executor, match: MatchRowLike): Promise<void> {
  if (!match.endedAt) return;
  const durationMs = match.endedAt.getTime() - match.startedAt.getTime();
  if (durationMs < GOOD_CONVERSATION_MIN_SECONDS * 1000) return;
  await awardReputationEvent(db, match.userAId, 'conversation_completed', 'match', match.id);
  await awardReputationEvent(db, match.userBId, 'conversation_completed', 'match', match.id);
}

/**
 * Awards the time-based and moderation-based events that cannot be emitted at the
 * moment they happen (good standing periods and reports that led to action), plus a
 * safety net for completed matches and positive feedback. Every insert is idempotent.
 */
export async function ensureReputationEvents(db: Executor, userId: string): Promise<void> {
  const [user] = await db
    .select({
      id: users.id,
      status: users.status,
      createdAt: users.createdAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.deletedAt) return;

  // 1. Completed good conversations.
  const completedRows = await db
    .select({
      id: matches.id,
      userAId: matches.userAId,
      userBId: matches.userBId,
      startedAt: matches.startedAt,
      endedAt: matches.endedAt,
    })
    .from(matches)
    .where(
      and(
        eq(matches.status, 'ended'),
        eq(matches.endedReason, 'completed'),
        or(eq(matches.userAId, userId), eq(matches.userBId, userId)),
      ),
    );
  for (const row of completedRows) await awardCompletedMatchEvents(db, row);

  // 2. Positive post-call feedback received.
  const feedbackRows = await db
    .select({ matchId: conversationFeedback.matchId })
    .from(conversationFeedback)
    .where(and(eq(conversationFeedback.rateeId, userId), eq(conversationFeedback.helpful, true)));
  for (const row of feedbackRows) {
    await awardReputationEvent(db, userId, 'positive_feedback', 'match', row.matchId);
  }

  // 3. Good standing over time: full 30-day periods with no active restriction.
  if (user.status === 'active') {
    const restrictionRows = rowsOf<{ one: number }>(
      await db.execute(sql`
        select 1 as one from account_restrictions
        where user_id = ${userId}::uuid and lifted_at is null and starts_at <= now()
          and (expires_at is null or expires_at > now()) and type <> 'warning'
        limit 1
      `),
    );
    if (restrictionRows.length === 0) {
      const elapsedDays = Math.floor((Date.now() - user.createdAt.getTime()) / DAY_MS);
      const periods = Math.min(
        REPUTATION_RULES.goodStanding.maxPeriods,
        Math.floor(elapsedDays / REPUTATION_RULES.goodStanding.periodDays),
      );
      for (let period = 1; period <= periods; period += 1) {
        await awardReputationEvent(db, userId, 'good_standing', 'standing', `period:${period}`);
      }
    }
  }

  // 4. Helpful reports: reports by this member that led to a moderation action.
  const helpfulReports = rowsOf<{ id: string }>(
    await db.execute(sql`
      select distinct r.id
      from reports r
      join moderation_actions ma on ma.case_id = r.case_id
      where r.reporter_id = ${userId}::uuid
        and ma.action_type in ('warn', 'content_remove', 'restrict', 'suspend', 'ban')
    `),
  );
  for (const row of helpfulReports) {
    await awardReputationEvent(db, userId, 'helpful_report', 'report', row.id);
  }

  // 5. Badges derived only from positive events.
  const counts = await db
    .select({ kind: reputationEvents.kind, total: sql<number>`count(*)::int` })
    .from(reputationEvents)
    .where(eq(reputationEvents.userId, userId))
    .groupBy(reputationEvents.kind);
  const countByKind = new Map(counts.map((row) => [row.kind, Number(row.total)]));
  for (const badge of BADGE_CATALOG) {
    if ((countByKind.get(badge.kind) ?? 0) >= badge.threshold) {
      await db.insert(memberBadges).values({ userId, badgeKey: badge.key }).onConflictDoNothing();
    }
  }
}

export function createReputationService(ctx: { db: Database }) {
  const { db } = ctx;

  return {
    async getSummary(userId: string): Promise<ReputationSummary> {
      await ensureReputationEvents(db, userId);
      const rows = await db
        .select({ kind: reputationEvents.kind, points: reputationEvents.points })
        .from(reputationEvents)
        .where(eq(reputationEvents.userId, userId));
      const countByKind = new Map<ReputationKind, number>();
      const earnedByKind = new Map<ReputationKind, number>();
      let totalPoints = 0;
      for (const row of rows) {
        countByKind.set(row.kind, (countByKind.get(row.kind) ?? 0) + 1);
        earnedByKind.set(row.kind, (earnedByKind.get(row.kind) ?? 0) + row.points);
        totalPoints += row.points;
      }
      const breakdown: ReputationBreakdownItem[] = RULES.map((rule) => ({
        ...rule,
        count: countByKind.get(rule.kind) ?? 0,
        earned: earnedByKind.get(rule.kind) ?? 0,
      }));

      const badgeRows = await db
        .select({ badgeKey: memberBadges.badgeKey, earnedAt: memberBadges.earnedAt })
        .from(memberBadges)
        .where(eq(memberBadges.userId, userId));
      const badges: MemberBadge[] = [];
      for (const definition of BADGE_CATALOG) {
        const row = badgeRows.find((item) => item.badgeKey === definition.key);
        if (row) {
          badges.push({ ...definition, earnedAt: row.earnedAt.toISOString() });
        }
      }

      return {
        totalPoints,
        breakdown,
        badges,
        rules: RULES,
        note: 'Reputation only adds points for helpful participation. Nothing here subtracts points, ranks you against other members, or counts followers and likes. Reports are never required.',
      };
    },

    async listRateableMatches(userId: string): Promise<RateableMatchesResponse> {
      const matchRows = await db
        .select({
          id: matches.id,
          userAId: matches.userAId,
          userBId: matches.userBId,
          startedAt: matches.startedAt,
          endedAt: matches.endedAt,
        })
        .from(matches)
        .where(
          and(
            or(eq(matches.userAId, userId), eq(matches.userBId, userId)),
            eq(matches.endedReason, 'completed'),
          ),
        )
        .orderBy(desc(matches.endedAt))
        .limit(20);
      if (matchRows.length === 0) return { matches: [] };

      const ratings = await db
        .select({
          matchId: conversationFeedback.matchId,
          helpful: conversationFeedback.helpful,
        })
        .from(conversationFeedback)
        .where(eq(conversationFeedback.raterId, userId));
      const ratingByMatch = new Map(ratings.map((row) => [row.matchId, row.helpful]));

      const items = [];
      for (const row of matchRows) {
        if (!row.endedAt) continue;
        const peerId = row.userAId === userId ? row.userBId : row.userAId;
        const [peer] = await db
          .select({
            id: users.id,
            username: users.username,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
          })
          .from(users)
          .innerJoin(profiles, eq(profiles.userId, users.id))
          .where(eq(users.id, peerId))
          .limit(1);
        if (!peer) continue;
        const rated = ratingByMatch.has(row.id);
        items.push({
          matchId: row.id,
          peer: {
            id: peer.id,
            username: peer.username,
            displayName: peer.displayName,
            avatarUrl: peer.avatarUrl,
            onlineStatus: null,
          },
          endedAt: row.endedAt.toISOString(),
          durationSeconds: Math.max(
            0,
            Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000),
          ),
          rated,
          helpful: rated ? (ratingByMatch.get(row.id) ?? null) : null,
        });
      }
      return { matches: items };
    },

    async submitFeedback(
      raterId: string,
      input: ConversationFeedbackInput,
    ): Promise<{ recorded: true; helpful: boolean }> {
      const [match] = await db.select().from(matches).where(eq(matches.id, input.matchId)).limit(1);
      if (!match || (match.userAId !== raterId && match.userBId !== raterId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Conversation not found.');
      }
      if (match.status === 'active') {
        throw new AppError(ERROR_CODES.CONFLICT, 'Wait until the call ends before rating it.');
      }
      const rateeId = match.userAId === raterId ? match.userBId : match.userAId;
      const existing = await db
        .select({ id: conversationFeedback.id })
        .from(conversationFeedback)
        .where(
          and(
            eq(conversationFeedback.matchId, match.id),
            eq(conversationFeedback.raterId, raterId),
          ),
        )
        .limit(1);
      if (existing.length > 0) {
        throw new AppError(ERROR_CODES.CONFLICT, 'You already rated this conversation.');
      }
      await db.insert(conversationFeedback).values({
        matchId: match.id,
        raterId,
        rateeId,
        helpful: input.helpful,
      });
      if (input.helpful) {
        await awardReputationEvent(db, rateeId, 'positive_feedback', 'match', match.id);
      }
      await ensureReputationEvents(db, rateeId);
      // A neutral rating is never punitive: it records the answer and awards nothing.
      return { recorded: true, helpful: input.helpful };
    },

    async pointsFor(userIds: string[]): Promise<Map<string, number>> {
      const map = new Map<string, number>();
      if (userIds.length === 0) return map;
      const rows = rowsOf<{ userId: string; points: number }>(
        await db.execute(sql`
          select user_id as "userId", coalesce(sum(points), 0)::int as points
          from reputation_events
          where user_id in (${sql.join(
            userIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
          group by user_id
        `),
      );
      for (const row of rows) map.set(row.userId, Number(row.points));
      return map;
    },

    async ensureForUsers(executor: Executor, userIds: string[]): Promise<void> {
      for (const id of userIds) await ensureReputationEvents(executor, id);
    },
  };
}

export type ReputationService = ReturnType<typeof createReputationService>;
