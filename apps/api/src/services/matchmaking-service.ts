import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { and, asc, eq, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import {
  blocks,
  calls,
  interests,
  matchmakingPreferences,
  matchmakingQueue,
  matchmakingSkips,
  matches,
  profiles,
  userInterests,
  userLanguages,
  users,
  type Database,
} from '@kismet/database';
import {
  ADVANCED_FIFO_WINDOW,
  DEFAULT_MATCH_PREFERENCES,
  MATCHMAKING_LOCK_KEY,
  areFiltersCompatible,
  avoidanceTier,
  callEndToMatchOutcome,
  effectiveFilters,
  estimateQueuePosition,
  hasRestrictiveFilters,
  isRelaxed,
  matchKindFromFilters,
  outcomeToMatchStatus,
  passesFiltersForSide,
  relaxFilters,
  reputationScore,
  scoreAdvancedCompatibility,
  scoreCompatibility,
  selectFifoMatch,
  sharedInterestScore,
  type MatchOutcome,
  type PreferenceProfile,
  type QueueCandidate,
} from '@kismet/matchmaking';
import type {
  MatchmakingFiltersPayload,
  MatchmakingMatchedPayload,
  MatchmakingStatusPayload,
} from '@kismet/realtime';
import type { CallRow } from './call-service.js';
import { awardCompletedMatchEvents, ensureReputationEvents } from './reputation-service.js';

export type MatchmakingErrorCode =
  | 'ALREADY_QUEUED'
  | 'ALREADY_MATCHED'
  | 'INELIGIBLE'
  | 'INVALID_FILTERS'
  | 'NOT_FOUND'
  | 'SKIP_LIMIT'
  | 'BUSY';

export class MatchmakingError extends Error {
  readonly code: MatchmakingErrorCode;

  constructor(code: MatchmakingErrorCode, message: string) {
    super(message);
    this.name = 'MatchmakingError';
    this.code = code;
  }
}

export interface MatchmakingOptions {
  queueTimeoutMs?: number;
  noMatchAfterMs?: number;
  widenAfterMs?: number;
  disconnectGraceMs?: number;
  matchTtlMs?: number;
  skipDailyLimit?: number;
  avoidWindowMs?: number;
  escalationWindowMs?: number;
  avgMatchSeconds?: number;
}

export interface ResolvedMatchmakingOptions {
  queueTimeoutMs: number;
  noMatchAfterMs: number;
  widenAfterMs: number;
  disconnectGraceMs: number;
  matchTtlMs: number;
  skipDailyLimit: number;
  avoidWindowMs: number;
  escalationWindowMs: number;
  avgMatchSeconds: number;
}

export const DEFAULT_MATCHMAKING_OPTIONS: ResolvedMatchmakingOptions = {
  queueTimeoutMs: 300_000,
  noMatchAfterMs: 20_000,
  widenAfterMs: 20_000,
  disconnectGraceMs: 15_000,
  matchTtlMs: 3_600_000,
  skipDailyLimit: 50,
  avoidWindowMs: 120 * 60 * 1000,
  escalationWindowMs: 7 * 24 * 60 * 60 * 1000,
  avgMatchSeconds: 15,
};

export interface InterestSummary {
  id: string;
  slug: string;
  name: string;
}

export interface MemberSnapshot {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  countryCode: string | null;
  timezone: string | null;
  languages: string[];
  interests: InterestSummary[];
}

export type MatchFilters = MatchmakingFiltersPayload;

export interface PairOutcome {
  matchId: string;
  callId: string;
  mode: string;
  expiresAt: Date;
  call: CallRow;
  payloads: Array<{ userId: string; payload: MatchmakingMatchedPayload }>;
}

export interface ActiveMatchInfo {
  matchId: string;
  callId: string | null;
  userAId: string;
  userBId: string;
  filters: Record<string, unknown>;
  expiresAt: Date | null;
}

type DbLike = Database;

interface QueueRow {
  userId: string;
  filters: MatchFilters;
  joinedAt: Date;
  joinedSeq: number;
  disconnectedAt: Date | null;
  widenedAt: Date | null;
  noMatchNotifiedAt: Date | null;
}

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

function toProfile(snapshot: MemberSnapshot): PreferenceProfile {
  return {
    languages: snapshot.languages,
    interestIds: snapshot.interests.map((interest) => interest.slug),
    countryCode: snapshot.countryCode,
    timezone: snapshot.timezone,
  };
}

function sanitizeFilters(raw: unknown): MatchFilters {
  const value = (raw ?? {}) as Partial<MatchFilters>;
  return {
    sharedInterests: value.sharedInterests === true,
    language: typeof value.language === 'string' && value.language ? value.language : null,
    topic: typeof value.topic === 'string' && value.topic ? value.topic : null,
    region:
      value.region === 'same_country' || value.region === 'same_timezone' ? value.region : 'any',
    widenIfWaiting: value.widenIfWaiting !== false,
  };
}

function emptyFilters(): MatchFilters {
  return {
    sharedInterests: false,
    language: null,
    topic: null,
    region: 'any',
    widenIfWaiting: true,
  };
}

function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function isPgUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === '23505') return true;
    current = candidate.cause;
  }
  return false;
}

export interface MatchmakingServiceDeps {
  db: Database;
  redis?: Redis | null;
  options?: MatchmakingOptions;
}

/**
 * Durable matchmaking engine.
 *
 * Queue rows live in PostgreSQL (`matchmaking_queue`) with a primary key per member, so
 * double joins are impossible without Redis. Pairing runs inside one database transaction
 * that holds a transaction-scoped advisory lock; when Redis is configured we also hold a
 * short distributed lock so multiple API replicas serialize pairing. Unique partial indexes
 * on `matches` (one active match per member) and `calls` are the final invariant: even if
 * two pairings raced, the database would reject the loser.
 *
 * The service is transport-agnostic: it returns payloads; the socket controller emits them.
 */
export function createMatchmakingService(deps: MatchmakingServiceDeps) {
  const { db, redis } = deps;
  const options: ResolvedMatchmakingOptions = {
    ...DEFAULT_MATCHMAKING_OPTIONS,
    ...(deps.options ?? {}),
  };

  // --- Redis distributed lock (optional; PostgreSQL advisory lock is always taken too) ---

  async function acquireRedisLock(): Promise<string | null> {
    if (!redis) return null;
    const token = randomUUID();
    try {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const result = await redis.set(MATCHMAKING_LOCK_KEY, token, 'PX', 5000, 'NX');
        if (result === 'OK') return token;
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    } catch {
      // Redis is ephemeral coordination only; pairing can proceed on the database lock.
    }
    return null;
  }

  async function releaseRedisLock(token: string | null): Promise<void> {
    if (!redis || !token) return;
    try {
      await redis.eval(
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        1,
        MATCHMAKING_LOCK_KEY,
        token,
      );
    } catch {
      // The lock expires on its own.
    }
  }

  // --- Snapshots and eligibility -------------------------------------------

  async function loadSnapshots(
    database: DbLike,
    userIds: string[],
  ): Promise<Map<string, MemberSnapshot>> {
    const map = new Map<string, MemberSnapshot>();
    if (userIds.length === 0) return map;
    const base = await database
      .select({
        id: users.id,
        username: users.username,
        displayName: profiles.displayName,
        avatarUrl: profiles.avatarUrl,
        countryCode: profiles.countryCode,
        timezone: profiles.timezone,
      })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(inArray(users.id, userIds));
    const languageRows = await database
      .select({ userId: userLanguages.userId, code: userLanguages.languageCode })
      .from(userLanguages)
      .where(inArray(userLanguages.userId, userIds));
    const interestRows = await database
      .select({
        userId: userInterests.userId,
        id: interests.id,
        slug: interests.slug,
        name: interests.name,
      })
      .from(userInterests)
      .innerJoin(interests, eq(interests.id, userInterests.interestId))
      .where(inArray(userInterests.userId, userIds))
      .orderBy(asc(interests.name));
    for (const row of base) {
      const languages = languageRows
        .filter((item) => item.userId === row.id)
        .map((item) => item.code.toLowerCase());
      const memberInterests = interestRows
        .filter((item) => item.userId === row.id)
        .map((item) => ({ id: item.id, slug: item.slug, name: item.name }));
      map.set(row.id, {
        userId: row.id,
        username: row.username,
        displayName: row.displayName,
        avatarUrl: row.avatarUrl,
        countryCode: row.countryCode,
        timezone: row.timezone,
        languages: [...new Set(languages)],
        interests: memberInterests,
      });
    }
    return map;
  }

  /** Member ids that are not allowed to queue: inactive, deleted or restricted. */
  async function ineligibleUserIds(database: DbLike, userIds: string[]): Promise<Set<string>> {
    const blocked = new Set<string>();
    if (userIds.length === 0) return blocked;
    const active = rowsOf<{ id: string }>(
      await database.execute(sql`
        select id from users
        where id in (${sql.join(
          userIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )}) and status = 'active' and deleted_at is null
      `),
    );
    const activeIds = new Set(active.map((row) => row.id));
    for (const id of userIds) if (!activeIds.has(id)) blocked.add(id);
    const restricted = rowsOf<{ user_id: string }>(
      await database.execute(sql`
        select distinct user_id from account_restrictions
        where user_id in (${sql.join(
          userIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
          and lifted_at is null
          and starts_at <= now()
          and (expires_at is null or expires_at > now())
          and type <> 'warning'
          and (
            type in ('suspension', 'ban')
            or (type = 'feature_restriction' and (cardinality(scopes) = 0 or 'matchmaking' = any(scopes)))
          )
      `),
    );
    for (const row of restricted) blocked.add(row.user_id);
    return blocked;
  }

  async function assertEligible(database: DbLike, userId: string): Promise<MemberSnapshot> {
    const blocked = await ineligibleUserIds(database, [userId]);
    if (blocked.has(userId)) {
      throw new MatchmakingError(
        'INELIGIBLE',
        'Your account cannot join matchmaking right now. Check your account status.',
      );
    }
    const snapshots = await loadSnapshots(database, [userId]);
    const snapshot = snapshots.get(userId);
    if (!snapshot) {
      throw new MatchmakingError('INELIGIBLE', 'Finish your profile before you start matching.');
    }
    return snapshot;
  }

  function validateFilters(filters: MatchFilters, snapshot: MemberSnapshot): MatchFilters {
    const slugs = snapshot.interests.map((interest) => interest.slug);
    if (filters.language && !snapshot.languages.includes(filters.language)) {
      throw new MatchmakingError('INVALID_FILTERS', 'Choose a language from your profile.');
    }
    if (filters.topic && !slugs.includes(filters.topic)) {
      throw new MatchmakingError('INVALID_FILTERS', 'Choose a topic from your profile interests.');
    }
    return {
      sharedInterests: filters.sharedInterests,
      language: filters.language,
      topic: filters.topic,
      region: filters.region,
      widenIfWaiting: filters.widenIfWaiting,
    };
  }

  // --- Queue and match reads -----------------------------------------------

  async function getQueueRow(database: DbLike, userId: string): Promise<QueueRow | null> {
    const [row] = await database
      .select()
      .from(matchmakingQueue)
      .where(eq(matchmakingQueue.userId, userId))
      .limit(1);
    if (!row) return null;
    return {
      userId: row.userId,
      filters: sanitizeFilters(row.filters),
      joinedAt: row.joinedAt,
      joinedSeq: Number(row.joinedSeq),
      disconnectedAt: row.disconnectedAt,
      widenedAt: row.widenedAt,
      noMatchNotifiedAt: row.noMatchNotifiedAt,
    };
  }

  async function activeMatchForUser(
    database: DbLike,
    userId: string,
  ): Promise<ActiveMatchInfo | null> {
    const [row] = await database
      .select()
      .from(matches)
      .where(
        and(
          eq(matches.status, 'active'),
          or(eq(matches.userAId, userId), eq(matches.userBId, userId)),
        ),
      )
      .orderBy(sql`${matches.startedAt} desc`)
      .limit(1);
    if (!row) return null;
    return {
      matchId: row.id,
      callId: row.callId,
      userAId: row.userAId,
      userBId: row.userBId,
      filters: (row.filters ?? {}) as Record<string, unknown>,
      expiresAt: row.expiresAt,
    };
  }

  async function activeCallForUser(database: DbLike, userId: string): Promise<CallRow | null> {
    const [row] = await database
      .select()
      .from(calls)
      .where(
        and(
          sql`${calls.status} in ('ringing', 'accepted')`,
          or(eq(calls.callerId, userId), eq(calls.calleeId, userId)),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function aheadCount(database: DbLike, row: QueueRow): Promise<number> {
    const result = rowsOf<{ count: string | number }>(
      await database.execute(sql`
        select count(*)::int as count from matchmaking_queue
        where (joined_at < ${row.joinedAt} or (joined_at = ${row.joinedAt} and joined_seq < ${row.joinedSeq}))
          and disconnected_at is null
      `),
    );
    return Number(result[0]?.count ?? 0);
  }

  async function statusFor(database: DbLike, userId: string): Promise<MatchmakingStatusPayload> {
    const active = await activeMatchForUser(database, userId);
    if (active) {
      return {
        state: 'matched',
        matchId: active.matchId,
        ...(active.callId ? { callId: active.callId } : {}),
      };
    }
    const row = await getQueueRow(database, userId);
    if (!row) return { state: 'idle' };
    const ahead = row.disconnectedAt ? 0 : await aheadCount(database, row);
    const estimate = estimateQueuePosition(ahead, options.avgMatchSeconds);
    const relaxed = isRelaxed(row.filters) || row.widenedAt !== null;
    return {
      state: 'queued',
      position: estimate.position,
      estimatedWaitSeconds: estimate.estimatedWaitSeconds,
      waitingSince: row.joinedAt.toISOString(),
      filters: row.filters,
      widenAvailable: row.filters.widenIfWaiting && !relaxed,
      widened: row.widenedAt !== null,
      noMatch: row.noMatchNotifiedAt !== null && hasRestrictiveFilters(row.filters) && !relaxed,
    };
  }

  // --- Pairing (inside a locked transaction) --------------------------------

  interface PairAttempt {
    meId: string;
    meSnapshot: MemberSnapshot;
    meFilters: MatchFilters;
  }

  async function tryPairInTransaction(
    tx: DbLike,
    attempt: PairAttempt,
    now: Date,
  ): Promise<PairOutcome | null> {
    const queueRows = await tx
      .select()
      .from(matchmakingQueue)
      .where(ne(matchmakingQueue.userId, attempt.meId))
      .orderBy(asc(matchmakingQueue.joinedAt), asc(matchmakingQueue.joinedSeq))
      .limit(200);
    if (queueRows.length === 0) return null;

    const candidateIds = queueRows.map((row) => row.userId);

    // 1. Blocks are enforced both ways.
    const blockedRows = await tx
      .select({ blockerId: blocks.blockerId, blockedId: blocks.blockedId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, attempt.meId), inArray(blocks.blockedId, candidateIds)),
          and(eq(blocks.blockedId, attempt.meId), inArray(blocks.blockerId, candidateIds)),
        ),
      );
    const blockedIds = new Set<string>();
    for (const row of blockedRows) {
      blockedIds.add(row.blockerId === attempt.meId ? row.blockedId : row.blockerId);
    }

    // 2. Availability: active, unrestricted, not already in a match or call.
    const ineligible = await ineligibleUserIds(tx, candidateIds);
    const activeMatches = await tx
      .select({ userAId: matches.userAId, userBId: matches.userBId })
      .from(matches)
      .where(
        and(
          eq(matches.status, 'active'),
          or(inArray(matches.userAId, candidateIds), inArray(matches.userBId, candidateIds)),
        ),
      );
    const busyMatch = new Set<string>();
    for (const row of activeMatches) {
      busyMatch.add(row.userAId);
      busyMatch.add(row.userBId);
    }
    const activeCalls = await tx
      .select({ callerId: calls.callerId, calleeId: calls.calleeId })
      .from(calls)
      .where(
        and(
          sql`${calls.status} in ('ringing', 'accepted')`,
          or(inArray(calls.callerId, candidateIds), inArray(calls.calleeId, candidateIds)),
        ),
      );
    const busyCall = new Set<string>();
    for (const row of activeCalls) {
      busyCall.add(row.callerId);
      busyCall.add(row.calleeId);
    }

    const eligibleQueue = queueRows.filter(
      (row) =>
        row.disconnectedAt === null &&
        !blockedIds.has(row.userId) &&
        !ineligible.has(row.userId) &&
        !busyMatch.has(row.userId) &&
        !busyCall.has(row.userId),
    );
    if (eligibleQueue.length === 0) return null;

    const eligibleIds = eligibleQueue.map((row) => row.userId);
    const snapshots = await loadSnapshots(tx, eligibleIds);

    // 3. Recently-met history for escalation avoidance.
    const historyRows = await tx
      .select({
        userAId: matches.userAId,
        userBId: matches.userBId,
        startedAt: matches.startedAt,
        endedAt: matches.endedAt,
      })
      .from(matches)
      .where(
        or(
          and(eq(matches.userAId, attempt.meId), inArray(matches.userBId, eligibleIds)),
          and(eq(matches.userBId, attempt.meId), inArray(matches.userAId, eligibleIds)),
        ),
      );
    const encounters = new Map<string, Array<{ metAt: Date; count: number }>>();
    for (const row of historyRows) {
      const other = row.userAId === attempt.meId ? row.userBId : row.userAId;
      const metAt = row.endedAt ?? row.startedAt;
      const list = encounters.get(other) ?? [];
      const existing = list.find((item) => item.metAt.getTime() === metAt.getTime());
      if (existing) existing.count += 1;
      else list.push({ metAt, count: 1 });
      encounters.set(other, list);
    }
    // Within the hard avoid window the pair is never rematched. This also removes
    // candidates that selectFifoMatch would skip anyway; keeping it explicit documents intent.
    for (const [otherId, list] of encounters) {
      if (avoidanceTier(list, now, options) === 'blocked') {
        const index = eligibleQueue.findIndex((row) => row.userId === otherId);
        if (index >= 0) eligibleQueue.splice(index, 1);
      }
    }
    if (eligibleQueue.length === 0) return null;

    const candidates: Array<QueueCandidate<MemberSnapshot>> = [];
    const candidateFilters = new Map<string, ReturnType<typeof effectiveFilters>>();
    for (const row of eligibleQueue) {
      const snapshot = snapshots.get(row.userId);
      if (!snapshot) continue;
      const filters = sanitizeFilters(row.filters);
      const effective = effectiveFilters(
        filters,
        now.getTime() - row.joinedAt.getTime(),
        options.widenAfterMs,
      );
      candidateFilters.set(row.userId, effective);
      candidates.push({
        profile: snapshot,
        filters,
        joinedAt: row.joinedAt,
        joinedSeq: Number(row.joinedSeq),
      });
    }

    // 4. Phase 9 opt-in advanced matching: only pairs where both members opted in are
    // reordered, and only within the oldest FIFO window. Reputation is positive-only.
    const advancedIds = [attempt.meId, ...eligibleQueue.map((row) => row.userId)];
    const prefRows = await tx
      .select({
        userId: matchmakingPreferences.userId,
        enabled: matchmakingPreferences.advancedMatchingEnabled,
      })
      .from(matchmakingPreferences)
      .where(inArray(matchmakingPreferences.userId, advancedIds));
    const advancedOptIn = new Set(prefRows.filter((row) => row.enabled).map((row) => row.userId));
    const myAdvanced = advancedOptIn.has(attempt.meId);
    const reputationByUser = new Map<string, number>();
    if (myAdvanced) {
      const optedInIds = [attempt.meId, ...eligibleQueue.map((row) => row.userId)].filter((id) =>
        advancedOptIn.has(id),
      );
      for (const id of optedInIds) await ensureReputationEvents(tx, id);
      const pointRows = rowsOf<{ userId: string; points: number }>(
        await tx.execute(sql`
          select user_id as "userId", coalesce(sum(points), 0)::int as points
          from reputation_events
          where user_id in (${sql.join(
            optedInIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
          group by user_id
        `),
      );
      for (const row of pointRows) reputationByUser.set(row.userId, Number(row.points));
    }
    const meProfile = toProfile(attempt.meSnapshot);
    const mySlugs = attempt.meSnapshot.interests.map((interest) => interest.slug);
    const myReputation = reputationScore(reputationByUser.get(attempt.meId) ?? 0);
    const rank = myAdvanced
      ? (profile: MemberSnapshot): number | null => {
          if (!advancedOptIn.has(profile.userId)) return null;
          const base = scoreCompatibility(
            meProfile,
            toProfile(profile),
            DEFAULT_MATCH_PREFERENCES,
            now,
          );
          const shared = sharedInterestScore(
            mySlugs,
            profile.interests.map((interest) => interest.slug),
          );
          const reputation =
            (myReputation + reputationScore(reputationByUser.get(profile.userId) ?? 0)) / 2;
          return scoreAdvancedCompatibility({
            compatibility: base.score,
            sharedInterests: shared,
            reputation,
          });
        }
      : undefined;

    const winner = selectFifoMatch(
      { profile: attempt.meSnapshot, filters: attempt.meFilters },
      candidates,
      (profile) => encounters.get(profile.userId) ?? [],
      now,
      {
        widenAfterMs: options.widenAfterMs,
        avoidance: {
          avoidWindowMs: options.avoidWindowMs,
          escalationWindowMs: options.escalationWindowMs,
        },
        isCompatible: (a, filtersA, b, filtersB) =>
          areFiltersCompatible(toProfile(a), filtersA, toProfile(b), filtersB, now),
        ...(rank ? { rank, rankWindow: ADVANCED_FIFO_WINDOW } : {}),
      },
    );
    if (!winner) return null;

    const other = winner.candidate;
    const otherEffective =
      candidateFilters.get(other.profile.userId)?.filters ?? relaxFilters(other.filters);
    const winnerIsCandidate = true; // the longer-waiting member is the caller
    const callerId = winnerIsCandidate ? other.profile.userId : attempt.meId;
    const calleeId = winnerIsCandidate ? attempt.meId : other.profile.userId;
    const callerFilters = otherEffective;
    const calleeFilters = attempt.meFilters;

    const matchId = randomUUID();
    const expiresAt = new Date(now.getTime() + options.matchTtlMs);

    let callRow: CallRow;
    try {
      const [insertedCall] = await tx
        .insert(calls)
        .values({ callerId, calleeId, status: 'ringing' })
        .returning();
      if (!insertedCall) throw new Error('Call insert returned no row');
      callRow = insertedCall;
      await tx.insert(matches).values({
        id: matchId,
        userAId: callerId,
        userBId: calleeId,
        kind: matchKindFromFilters(
          hasRestrictiveFilters(callerFilters) ? callerFilters : calleeFilters,
        ),
        status: 'active',
        callId: callRow.id,
        filters: {
          a: callerFilters,
          b: calleeFilters,
          widenedA: candidateFilters.get(other.profile.userId)?.widened ?? false,
          widenedB: false,
        },
        startedAt: now,
        expiresAt,
      });
    } catch (error) {
      if (isPgUniqueViolation(error)) {
        throw new MatchmakingError('BUSY', 'A match could not be formed. Try again.');
      }
      throw error;
    }
    await tx.delete(matchmakingQueue).where(inArray(matchmakingQueue.userId, [callerId, calleeId]));

    const callerSnapshot = callerId === attempt.meId ? attempt.meSnapshot : other.profile;
    const calleeSnapshot = calleeId === attempt.meId ? attempt.meSnapshot : other.profile;
    const sharedSlugs = callerSnapshot.interests
      .map((interest) => interest.slug)
      .filter((slug) => calleeSnapshot.interests.some((interest) => interest.slug === slug));
    const sharedInterests = callerSnapshot.interests
      .filter((interest) => sharedSlugs.includes(interest.slug))
      .map((interest) => interest.name);
    const commonLanguage =
      callerSnapshot.languages.find((language) => calleeSnapshot.languages.includes(language)) ??
      null;
    const mode = matchKindFromFilters(
      hasRestrictiveFilters(callerFilters) ? callerFilters : calleeFilters,
    );

    function peerFor(snapshot: MemberSnapshot) {
      return {
        id: snapshot.userId,
        username: snapshot.username,
        displayName: snapshot.displayName,
        avatarUrl: snapshot.avatarUrl,
      };
    }
    const base = {
      matchId,
      callId: callRow.id,
      mode,
      expiresAt: expiresAt.toISOString(),
      sharedInterests,
      commonLanguage,
    };
    return {
      matchId,
      callId: callRow.id,
      mode,
      expiresAt,
      call: callRow,
      payloads: [
        {
          userId: callerId,
          payload: {
            ...base,
            role: 'caller',
            peer: peerFor(calleeSnapshot),
            filters: callerFilters,
          },
        },
        {
          userId: calleeId,
          payload: {
            ...base,
            role: 'callee',
            peer: peerFor(callerSnapshot),
            filters: calleeFilters,
          },
        },
      ],
    };
  }

  // --- Public operations ----------------------------------------------------

  return {
    options,

    async getStatus(userId: string): Promise<MatchmakingStatusPayload> {
      return statusFor(db, userId);
    },

    async activeMatch(userId: string): Promise<ActiveMatchInfo | null> {
      return activeMatchForUser(db, userId);
    },

    async getCall(callId: string): Promise<CallRow | null> {
      const [row] = await db.select().from(calls).where(eq(calls.id, callId)).limit(1);
      return row ?? null;
    },

    async getMatchRow(matchId: string) {
      const [row] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      return row ?? null;
    },

    /**
     * Joins the queue with the member's filters and tries to pair immediately.
     * Returns the queue status, or the match outcome when a pair formed.
     */
    async join(
      userId: string,
      inputFilters: Partial<MatchFilters>,
    ): Promise<{
      status: MatchmakingStatusPayload;
      pair: PairOutcome | null;
      filters: MatchFilters;
    }> {
      const snapshot = await assertEligible(db, userId);
      const filters = validateFilters(
        {
          ...emptyFilters(),
          ...inputFilters,
          widenIfWaiting: inputFilters.widenIfWaiting !== false,
        },
        snapshot,
      );
      const redisToken = await acquireRedisLock();
      try {
        let pair: PairOutcome | null = null;
        let queued = false;
        try {
          await db.transaction(async (txn) => {
            const tx = txn as unknown as DbLike;
            await tx.execute(sql`select pg_advisory_xact_lock(hashtext('kismet_matchmaking'))`);
            const now = new Date();
            const existingQueue = await getQueueRow(tx, userId);
            if (existingQueue) {
              throw new MatchmakingError('ALREADY_QUEUED', 'You are already waiting for a match.');
            }
            if (await activeMatchForUser(tx, userId)) {
              throw new MatchmakingError('ALREADY_MATCHED', 'You are already in a match.');
            }
            if (await activeCallForUser(tx, userId)) {
              throw new MatchmakingError('ALREADY_MATCHED', 'You are already in a call.');
            }
            await tx.insert(matchmakingQueue).values({
              userId,
              filters: filters as unknown as Record<string, unknown>,
              joinedAt: now,
            });
            pair = await tryPairInTransaction(
              tx,
              { meId: userId, meSnapshot: snapshot, meFilters: filters },
              now,
            );
            if (!pair) queued = true;
          });
        } catch (error) {
          if (isPgUniqueViolation(error)) {
            throw new MatchmakingError('ALREADY_QUEUED', 'You are already waiting for a match.');
          }
          throw error;
        }
        if (pair) {
          return { status: await statusFor(db, userId), pair, filters };
        }
        void queued;
        return { status: await statusFor(db, userId), pair: null, filters };
      } finally {
        await releaseRedisLock(redisToken);
      }
    },

    async leave(userId: string): Promise<MatchmakingStatusPayload> {
      await db.delete(matchmakingQueue).where(eq(matchmakingQueue.userId, userId));
      return statusFor(db, userId);
    },

    /** Manual or automatic widening: relax the filters and try to pair again. */
    async widen(
      userId: string,
    ): Promise<{ status: MatchmakingStatusPayload; pair: PairOutcome | null }> {
      const redisToken = await acquireRedisLock();
      try {
        let pair: PairOutcome | null = null;
        await db.transaction(async (txn) => {
          const tx = txn as unknown as DbLike;
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext('kismet_matchmaking'))`);
          const now = new Date();
          const row = await getQueueRow(tx, userId);
          if (!row) {
            if (await activeMatchForUser(tx, userId)) {
              throw new MatchmakingError('ALREADY_MATCHED', 'You are already in a match.');
            }
            throw new MatchmakingError('NOT_FOUND', 'You are not waiting in the queue.');
          }
          const widenedFilters = relaxFilters(row.filters);
          await tx
            .update(matchmakingQueue)
            .set({
              filters: widenedFilters as unknown as Record<string, unknown>,
              widenedAt: row.widenedAt ?? now,
              noMatchNotifiedAt: null,
            })
            .where(eq(matchmakingQueue.userId, userId));
          const snapshot = await assertEligible(tx, userId);
          pair = await tryPairInTransaction(
            tx,
            { meId: userId, meSnapshot: snapshot, meFilters: widenedFilters },
            now,
          );
        });
        return { status: await statusFor(db, userId), pair };
      } finally {
        await releaseRedisLock(redisToken);
      }
    },

    /** Records a skip if the member is under the daily limit. */
    async consumeSkip(userId: string): Promise<{ allowed: boolean; count: number; limit: number }> {
      const limit = options.skipDailyLimit;
      const day = todayUtc();
      const result = rowsOf<{ count: number }>(
        await db.execute(sql`
          insert into matchmaking_skips (user_id, day, count)
          values (${userId}::uuid, ${day}, 1)
          on conflict (user_id, day)
          do update set count = matchmaking_skips.count + 1, updated_at = now()
          where matchmaking_skips.count < ${limit}
          returning count
        `),
      );
      if (result.length === 0 || result[0]!.count > limit) {
        const [existing] = await db
          .select({ count: matchmakingSkips.count })
          .from(matchmakingSkips)
          .where(and(eq(matchmakingSkips.userId, userId), eq(matchmakingSkips.day, day)))
          .limit(1);
        return { allowed: false, count: existing?.count ?? limit, limit };
      }
      return { allowed: true, count: Number(result[0]!.count), limit };
    },

    /** Filters the member used when their current match was formed. */
    filtersFromMatch(match: ActiveMatchInfo, userId: string): MatchFilters {
      const side = userId === match.userAId ? 'a' : 'b';
      return sanitizeFilters((match.filters ?? {})[side]);
    },

    async markMatchEnded(
      matchId: string,
      outcome: MatchOutcome,
      initiatorId?: string | null,
    ): Promise<{ row: typeof matches.$inferSelect; changed: boolean } | null> {
      const [row] = await db
        .update(matches)
        .set({
          status: outcomeToMatchStatus(outcome),
          endedAt: new Date(),
          endedReason: outcome,
          ...(initiatorId ? { initiatorId } : {}),
        })
        .where(and(eq(matches.id, matchId), eq(matches.status, 'active')))
        .returning();
      if (row) {
        if (outcome === 'completed') await awardCompletedMatchEvents(db, row);
        return { row, changed: true };
      }
      const existing = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      return existing[0] ? { row: existing[0], changed: false } : null;
    },

    async markMatchEndedByCall(callId: string, outcome: MatchOutcome, initiatorId?: string | null) {
      const [row] = await db
        .update(matches)
        .set({
          status: outcomeToMatchStatus(outcome),
          endedAt: new Date(),
          endedReason: outcome,
          ...(initiatorId ? { initiatorId } : {}),
        })
        .where(and(eq(matches.callId, callId), eq(matches.status, 'active')))
        .returning();
      if (row && outcome === 'completed') await awardCompletedMatchEvents(db, row);
      return row ?? null;
    },

    outcomeForCall(call: CallRow): MatchOutcome {
      return callEndToMatchOutcome(call.endedReason ?? 'peer_left', call.acceptedAt !== null);
    },

    async setQueueDisconnected(userId: string, disconnected: boolean): Promise<void> {
      await db
        .update(matchmakingQueue)
        .set({ disconnectedAt: disconnected ? new Date() : null })
        .where(eq(matchmakingQueue.userId, userId));
    },

    async recordMatchAudit(matchId: string, outcome: MatchOutcome, initiatorId?: string) {
      return { matchId, outcome, initiatorId };
    },

    // --- Sweeper operations (used by the controller's interval) -------------

    async sweepExpiredMatches(): Promise<
      Array<{ matchId: string; callId: string | null; userAId: string; userBId: string }>
    > {
      const expired = await db
        .select({
          matchId: matches.id,
          callId: matches.callId,
          userAId: matches.userAId,
          userBId: matches.userBId,
        })
        .from(matches)
        .where(and(eq(matches.status, 'active'), lt(matches.expiresAt, new Date())));
      return expired;
    },

    async expireMatch(matchId: string): Promise<boolean> {
      const [row] = await db
        .update(matches)
        .set({ status: 'expired', endedAt: new Date(), endedReason: 'expired' })
        .where(and(eq(matches.id, matchId), eq(matches.status, 'active')))
        .returning();
      return Boolean(row);
    },

    async sweepQueueTimeouts(): Promise<Array<{ userId: string; filters: MatchFilters }>> {
      const cutoff = new Date(Date.now() - options.queueTimeoutMs);
      const removed = await db
        .delete(matchmakingQueue)
        .where(and(lt(matchmakingQueue.joinedAt, cutoff), isNull(matchmakingQueue.disconnectedAt)))
        .returning();
      return removed.map((row) => ({ userId: row.userId, filters: sanitizeFilters(row.filters) }));
    },

    async sweepDisconnected(): Promise<string[]> {
      const cutoff = new Date(Date.now() - options.disconnectGraceMs);
      const removed = await db
        .delete(matchmakingQueue)
        .where(
          and(
            lt(matchmakingQueue.disconnectedAt, cutoff),
            sql`${matchmakingQueue.disconnectedAt} is not null`,
          ),
        )
        .returning({ userId: matchmakingQueue.userId });
      return removed.map((row) => row.userId);
    },

    /** Emits no-match reminders once for long-waiting members with restrictive filters. */
    async sweepNoMatchNotice(): Promise<Array<{ userId: string; since: string }>> {
      const cutoff = new Date(Date.now() - options.noMatchAfterMs);
      const rows = await db
        .select()
        .from(matchmakingQueue)
        .where(
          and(
            isNull(matchmakingQueue.noMatchNotifiedAt),
            isNull(matchmakingQueue.disconnectedAt),
            lt(matchmakingQueue.joinedAt, cutoff),
          ),
        );
      const notices: Array<{ userId: string; since: string }> = [];
      for (const row of rows) {
        const filters = sanitizeFilters(row.filters);
        if (row.widenedAt || isRelaxed(filters) || !hasRestrictiveFilters(filters)) continue;
        const updated = await db
          .update(matchmakingQueue)
          .set({ noMatchNotifiedAt: new Date() })
          .where(
            and(
              eq(matchmakingQueue.userId, row.userId),
              isNull(matchmakingQueue.noMatchNotifiedAt),
            ),
          )
          .returning({ userId: matchmakingQueue.userId });
        if (updated.length > 0)
          notices.push({ userId: row.userId, since: row.joinedAt.toISOString() });
      }
      return notices;
    },

    /**
     * Auto-widens members who waited past the widen delay and tries to pair them.
     * Returns pairs formed in this pass.
     */
    async sweepAutoWiden(): Promise<PairOutcome[]> {
      const cutoff = new Date(Date.now() - options.widenAfterMs);
      const rows = await db
        .select()
        .from(matchmakingQueue)
        .where(
          and(
            isNull(matchmakingQueue.widenedAt),
            isNull(matchmakingQueue.disconnectedAt),
            lte(matchmakingQueue.joinedAt, cutoff),
          ),
        )
        .orderBy(asc(matchmakingQueue.joinedAt), asc(matchmakingQueue.joinedSeq))
        .limit(50);
      const pairs: PairOutcome[] = [];
      for (const row of rows) {
        const filters = sanitizeFilters(row.filters);
        if (!filters.widenIfWaiting || isRelaxed(filters)) continue;
        const redisToken = await acquireRedisLock();
        try {
          let formed: PairOutcome | null = null;
          await db.transaction(async (txn) => {
            const tx = txn as unknown as DbLike;
            await tx.execute(sql`select pg_advisory_xact_lock(hashtext('kismet_matchmaking'))`);
            const now = new Date();
            const current = await getQueueRow(tx, row.userId);
            if (!current || current.widenedAt || current.disconnectedAt) return;
            const relaxed = relaxFilters(current.filters);
            await tx
              .update(matchmakingQueue)
              .set({
                filters: relaxed as unknown as Record<string, unknown>,
                widenedAt: now,
                noMatchNotifiedAt: null,
              })
              .where(eq(matchmakingQueue.userId, row.userId));
            const snapshot = await assertEligible(tx, row.userId);
            formed = await tryPairInTransaction(
              tx,
              { meId: row.userId, meSnapshot: snapshot, meFilters: relaxed },
              now,
            );
          });
          if (formed) pairs.push(formed);
        } catch {
          // A member may have left or become ineligible mid-pass; try again next sweep.
        } finally {
          await releaseRedisLock(redisToken);
        }
      }
      return pairs;
    },

    /** Queued member ids with connected sockets, for status pushes. */
    async queuedUserIds(): Promise<string[]> {
      const rows = await db
        .select({ userId: matchmakingQueue.userId })
        .from(matchmakingQueue)
        .where(isNull(matchmakingQueue.disconnectedAt));
      return rows.map((row) => row.userId);
    },

    /** Pair history between a member and recent partners, for tests and diagnostics. */
    async recentPartners(userId: string, since: Date): Promise<string[]> {
      const rows = await db
        .select({ userAId: matches.userAId, userBId: matches.userBId })
        .from(matches)
        .where(
          and(
            gt(matches.startedAt, since),
            or(eq(matches.userAId, userId), eq(matches.userBId, userId)),
          ),
        );
      return rows.map((row) => (row.userAId === userId ? row.userBId : row.userAId));
    },

    /** Score helper exposed for tests without duplicating the rules. */
    score(a: MemberSnapshot, b: MemberSnapshot) {
      return scoreCompatibility(toProfile(a), toProfile(b));
    },

    passesOneSide(a: MemberSnapshot, filters: MatchFilters, b: MemberSnapshot) {
      return passesFiltersForSide(toProfile(a), toProfile(b), filters);
    },
  };
}

export type MatchmakingService = ReturnType<typeof createMatchmakingService>;
