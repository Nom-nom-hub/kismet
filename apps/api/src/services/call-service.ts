import { and, desc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '@kismet/database';
import { accountRestrictions, blocks, calls, profiles, users } from '@kismet/database';
import type { CallEndReason, CallPeerSummary } from '@kismet/realtime';
import { ERROR_CODES } from '@kismet/shared';

export type CallRow = typeof calls.$inferSelect;

export type CallPermission = { ok: true } | { ok: false; code: string; message: string };

/**
 * Persistence for 1:1 call records. No media, SDP or ICE candidates are stored here:
 * only who called whom, the call status and how it ended.
 */
export function createCallService(db: Database) {
  const ACTIVE = sql`${calls.status} in ('ringing', 'accepted')`;

  async function peerFor(userId: string): Promise<CallPeerSummary | null> {
    const [row] = await db
      .select({
        id: users.id,
        username: users.username,
        displayName: profiles.displayName,
        avatarUrl: profiles.avatarUrl,
      })
      .from(users)
      .innerJoin(profiles, eq(profiles.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    return row ?? null;
  }

  async function activeRow(
    userId: string,
  ): Promise<{ status: string; deletedAt: Date | null } | null> {
    const [user] = await db
      .select({ status: users.status, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return user ?? null;
  }

  async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    const rows = await db
      .select({ blockerId: blocks.blockerId })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
          and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Feature restriction for calls, suspension or ban. Warnings never block calls. */
  async function isCallRestricted(userId: string): Promise<boolean> {
    const now = new Date();
    const rows = await db
      .select({ id: accountRestrictions.id })
      .from(accountRestrictions)
      .where(
        and(
          eq(accountRestrictions.userId, userId),
          isNull(accountRestrictions.liftedAt),
          lte(accountRestrictions.startsAt, now),
          or(isNull(accountRestrictions.expiresAt), gt(accountRestrictions.expiresAt, now)),
          sql`${accountRestrictions.type}::text <> 'warning'`,
          sql`(${accountRestrictions.type}::text in ('suspension', 'ban') or (${accountRestrictions.type}::text = 'feature_restriction' and (cardinality(${accountRestrictions.scopes}) = 0 or 'calls' = any(${accountRestrictions.scopes}))))`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** Returns the peer when the user can receive a call: active, not deleted, not call-restricted. */
  async function findCallablePeer(userId: string): Promise<CallPeerSummary | null> {
    const [user] = await Promise.all([activeRow(userId)]).then(([row]) => [row]);
    if (!user || user.status !== 'active' || user.deletedAt) return null;
    if (await isCallRestricted(userId)) return null;
    return peerFor(userId);
  }

  async function canCall(callerId: string, calleeId: string): Promise<CallPermission> {
    if (callerId === calleeId) {
      return {
        ok: false,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'You cannot call yourself.',
      };
    }
    const [caller, callee] = await Promise.all([activeRow(callerId), activeRow(calleeId)]);
    if (!caller || caller.status !== 'active' || caller.deletedAt) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Your account cannot make calls right now.',
      };
    }
    if (!callee || callee.status !== 'active' || callee.deletedAt) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'That member cannot take calls right now.',
      };
    }
    if (await isBlockedEitherWay(callerId, calleeId)) {
      return {
        ok: false,
        code: ERROR_CODES.FORBIDDEN,
        message: 'You cannot call this member because one of you blocked the other.',
      };
    }
    if (await isCallRestricted(callerId)) {
      return {
        ok: false,
        code: ERROR_CODES.ACCOUNT_RESTRICTED,
        message: 'Your account has a restriction that blocks calls.',
      };
    }
    if (await isCallRestricted(calleeId)) {
      return {
        ok: false,
        code: ERROR_CODES.NOT_FOUND,
        message: 'That member cannot take calls right now.',
      };
    }
    return { ok: true };
  }

  async function findActiveForUser(userId: string): Promise<CallRow[]> {
    return db
      .select()
      .from(calls)
      .where(and(ACTIVE, or(eq(calls.callerId, userId), eq(calls.calleeId, userId))))
      .orderBy(desc(calls.createdAt));
  }

  return {
    peerFor,
    findCallablePeer,
    isBlockedEitherWay,
    isCallRestricted,
    canCall,
    findActiveForUser,

    async getCall(callId: string): Promise<CallRow | null> {
      const [row] = await db.select().from(calls).where(eq(calls.id, callId)).limit(1);
      return row ?? null;
    },

    async findUserByUsername(username: string): Promise<{ id: string; username: string } | null> {
      const [row] = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(eq(users.username, username))
        .limit(1);
      return row ?? null;
    },

    /** Inserts a ringing call. Enforces blocks and call restrictions before insert. */
    async createCall(callerId: string, calleeId: string): Promise<CallRow> {
      const permission = await canCall(callerId, calleeId);
      if (!permission.ok) {
        const forbidden = new Error(
          permission.code === ERROR_CODES.ACCOUNT_RESTRICTED
            ? 'CALL_RESTRICTED'
            : permission.message,
        );
        forbidden.name = 'CallForbiddenError';
        throw forbidden;
      }
      try {
        const [row] = await db
          .insert(calls)
          .values({ callerId, calleeId, status: 'ringing' })
          .returning();
        if (!row) throw new Error('Call insert returned no row');
        return row;
      } catch (error) {
        const code =
          (error as { code?: string; cause?: { code?: string } }).code ??
          (error as { cause?: { code?: string } }).cause?.code;
        if (code === '23505') {
          const conflict = new Error('CALL_BUSY');
          conflict.name = 'CallBusyError';
          throw conflict;
        }
        throw error;
      }
    },

    async acceptCall(callId: string, calleeId: string): Promise<CallRow | null> {
      const [row] = await db
        .update(calls)
        .set({ status: 'accepted', acceptedAt: new Date() })
        .where(and(eq(calls.id, callId), eq(calls.calleeId, calleeId), eq(calls.status, 'ringing')))
        .returning();
      return row ?? null;
    },

    /** Ends an active call. Returns the ended row, or null when it was already ended. */
    async endCall(callId: string, reason: CallEndReason): Promise<CallRow | null> {
      const [row] = await db
        .update(calls)
        .set({ status: 'ended', endedAt: new Date(), endedReason: reason })
        .where(and(eq(calls.id, callId), ACTIVE))
        .returning();
      return row ?? null;
    },

    async endActiveCallsForUser(userId: string, reason: CallEndReason): Promise<CallRow[]> {
      return db
        .update(calls)
        .set({ status: 'ended', endedAt: new Date(), endedReason: reason })
        .where(and(ACTIVE, or(eq(calls.callerId, userId), eq(calls.calleeId, userId))))
        .returning();
    },

    async endActiveCallsForUsers(userIds: string[], reason: CallEndReason): Promise<CallRow[]> {
      if (userIds.length === 0) return [];
      return db
        .update(calls)
        .set({ status: 'ended', endedAt: new Date(), endedReason: reason })
        .where(
          and(
            ACTIVE,
            or(
              ...userIds.map((userId) =>
                or(eq(calls.callerId, userId), eq(calls.calleeId, userId)),
              ),
            ),
          ),
        )
        .returning();
    },
  };
}

export type CallService = ReturnType<typeof createCallService>;
