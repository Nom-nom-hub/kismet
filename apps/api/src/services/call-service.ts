import { and, desc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '@kismet/database';
import { accountRestrictions, calls, profiles, users } from '@kismet/database';
import type { CallEndReason, CallPeerSummary } from '@kismet/realtime';

export type CallRow = typeof calls.$inferSelect;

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

  /** Returns the peer when the user can receive a call: active, not deleted, not restricted. */
  async function findCallablePeer(userId: string): Promise<CallPeerSummary | null> {
    const peer = await peerFor(userId);
    if (!peer) return null;
    const [user] = await db
      .select({ status: users.status, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user || user.status !== 'active' || user.deletedAt) return null;
    const now = new Date();
    const restrictions = await db
      .select({ id: accountRestrictions.id })
      .from(accountRestrictions)
      .where(
        and(
          eq(accountRestrictions.userId, userId),
          isNull(accountRestrictions.liftedAt),
          lte(accountRestrictions.startsAt, now),
          or(isNull(accountRestrictions.expiresAt), gt(accountRestrictions.expiresAt, now)),
        ),
      )
      .limit(1);
    return restrictions.length > 0 ? null : peer;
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

    /** Inserts a ringing call. Throws `CALL_BUSY` when a unique active-call index blocks it. */
    async createCall(callerId: string, calleeId: string): Promise<CallRow> {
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
      const active = await findActiveForUser(userId);
      const ended: CallRow[] = [];
      for (const call of active) {
        const row = await db
          .update(calls)
          .set({ status: 'ended', endedAt: new Date(), endedReason: reason })
          .where(and(eq(calls.id, call.id), ACTIVE))
          .returning()
          .then((rows) => rows[0] ?? null);
        if (row) ended.push(row);
      }
      return ended;
    },

    async endActiveCallsForUsers(userIds: string[], reason: CallEndReason): Promise<CallRow[]> {
      const ended: CallRow[] = [];
      for (const userId of userIds) {
        ended.push(...(await this.endActiveCallsForUser(userId, reason)));
      }
      return ended;
    },
  };
}

export type CallService = ReturnType<typeof createCallService>;
