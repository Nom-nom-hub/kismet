import { and, eq, or, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  type BlockedUser,
  type DiscoveryMetaResponse,
  type DiscoveryPeopleResponse,
  type DiscoveryPerson,
  type FriendListResponse,
  type FriendRequestItem,
  type FriendStatus,
  type FriendSuggestion,
  type InterestCategory,
  type NotificationType,
  type OnlineStatus,
  type PersonSummary,
  type RecentlyMetListResponse,
  type TrendingInterest,
} from '@kismet/shared';
import { blocks, friendships, matches, profiles, recentlyMet } from '@kismet/database';
import type { CallRow } from './call-service.js';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { writeAudit } from './audit.js';
import type { NotificationService } from './notification-service.js';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

function statusFrom(lastActiveAt: string | Date | null, showOnline: boolean): OnlineStatus {
  if (!showOnline) return null;
  const last = lastActiveAt ? new Date(lastActiveAt).getTime() : 0;
  return Date.now() - last <= ONLINE_WINDOW_MS ? 'online' : 'offline';
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const candidate = current as { code?: string; cause?: unknown };
    if (candidate.code === '23505') return true;
    current = candidate.cause;
  }
  return false;
}

interface PersonRow {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  showOnline: boolean;
  lastActiveAt: string | null;
}

function mapPerson(row: PersonRow): PersonSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    onlineStatus: statusFrom(row.lastActiveAt, row.showOnline),
  };
}

export interface SocialServiceDeps {
  ctx: AppContext;
  notifications: NotificationService;
}

export function createSocialService(deps: SocialServiceDeps) {
  const { db } = deps.ctx;
  const { notifications } = deps;

  async function audit(
    actorId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown> = {},
    meta?: RequestMeta,
  ): Promise<void> {
    await writeAudit(db, {
      actorId,
      action,
      entityType,
      entityId,
      metadata,
      ipHash: meta?.ipHash ?? null,
      userAgent: meta?.userAgent ?? null,
    });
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

  async function areFriends(a: string, b: string): Promise<boolean> {
    const rows = await db
      .select({ id: friendships.id })
      .from(friendships)
      .where(
        and(
          eq(friendships.status, 'accepted'),
          or(
            and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
            and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
          ),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async function friendshipBetween(a: string, b: string) {
    const [row] = await db
      .select()
      .from(friendships)
      .where(
        or(
          and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
          and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async function isRestricted(userId: string, scope: string): Promise<boolean> {
    const rows = rowsOf<{ one: number }>(
      await db.execute(sql`
        select 1 as one from account_restrictions
        where user_id = ${userId}::uuid
          and lifted_at is null and starts_at <= now()
          and (expires_at is null or expires_at > now())
          and type <> 'warning'
          and (
            type in ('suspension', 'ban')
            or (type = 'feature_restriction' and (cardinality(scopes) = 0 or ${scope} = any(scopes)))
          )
        limit 1
      `),
    );
    return rows.length > 0;
  }

  async function loadPerson(userId: string): Promise<PersonSummary & { status: string }> {
    const rows = rowsOf<PersonRow & { status: string }>(
      await db.execute(sql`
        select u.id, u.username, u.status, p.display_name as "displayName",
               p.avatar_url as "avatarUrl", p.show_online_status as "showOnline",
               u.last_active_at as "lastActiveAt"
        from users u join profiles p on p.user_id = u.id
        where u.id = ${userId}::uuid limit 1
      `),
    );
    const row = rows[0];
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
    return { ...mapPerson(row), status: row.status };
  }

  async function loadPersonByUsername(username: string) {
    const rows = rowsOf<
      PersonRow & {
        status: string;
        deletedAt: string | null;
        dmPolicy: string;
        friendRequestPolicy: string;
        visibility: string;
        showRecentlyMet: boolean;
      }
    >(
      await db.execute(sql`
        select u.id, u.username, u.status, u.deleted_at as "deletedAt", p.display_name as "displayName",
               p.avatar_url as "avatarUrl", p.show_online_status as "showOnline",
               u.last_active_at as "lastActiveAt", up.dm_policy as "dmPolicy",
               up.friend_request_policy as "friendRequestPolicy", p.visibility,
               p.show_recently_met as "showRecentlyMet"
        from users u
        join profiles p on p.user_id = u.id
        join user_preferences up on up.user_id = u.id
        where u.username = ${username} limit 1
      `),
    );
    return rows[0] ?? null;
  }

  async function mutualFriendIds(viewerId: string, targetId: string): Promise<string[]> {
    const rows = rowsOf<{ id: string }>(
      await db.execute(sql`
        select distinct friend_id as id from (
          select case when f2.requester_id = ${targetId}::uuid then f2.addressee_id else f2.requester_id end as friend_id
          from friendships f2
          where f2.status = 'accepted'
            and (f2.requester_id = ${targetId}::uuid or f2.addressee_id = ${targetId}::uuid)
        ) t
        where friend_id in (
          select case when f1.requester_id = ${viewerId}::uuid then f1.addressee_id else f1.requester_id end
          from friendships f1
          where f1.status = 'accepted'
            and (f1.requester_id = ${viewerId}::uuid or f1.addressee_id = ${viewerId}::uuid)
        )
        and friend_id <> ${viewerId}::uuid
        and not exists (
          select 1 from blocks b
          where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = friend_id)
             or (b.blocker_id = friend_id and b.blocked_id = ${viewerId}::uuid)
        )
        and exists (
          select 1 from users u join profiles p on p.user_id = u.id
          where u.id = friend_id and u.status = 'active' and u.deleted_at is null
            and p.visibility in ('public', 'members', 'friends')
        )
      `),
    );
    return rows.map((row) => row.id);
  }

  async function mutualCounts(viewerId: string, targetIds: string[]): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (const targetId of targetIds) {
      result.set(targetId, (await mutualFriendIds(viewerId, targetId)).length);
    }
    return result;
  }

  async function friendStatusMap(
    viewerId: string,
    targetIds: string[],
  ): Promise<Map<string, FriendStatus>> {
    const map = new Map<string, FriendStatus>();
    if (targetIds.length === 0) return map;
    const rows = rowsOf<{ requesterId: string; addresseeId: string; status: string }>(
      await db.execute(sql`
        select requester_id as "requesterId", addressee_id as "addresseeId", status::text as status
        from friendships
        where status in ('pending', 'accepted')
          and (
            (requester_id = ${viewerId}::uuid and addressee_id in (${sql.join(
              targetIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )}))
            or (addressee_id = ${viewerId}::uuid and requester_id in (${sql.join(
              targetIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )}))
          )
      `),
    );
    for (const row of rows) {
      const other = row.requesterId === viewerId ? row.addresseeId : row.requesterId;
      if (row.status === 'accepted') map.set(other, 'friends');
      else map.set(other, row.requesterId === viewerId ? 'pending_out' : 'pending_in');
    }
    return map;
  }

  return {
    isBlockedEitherWay,
    areFriends,
    friendshipBetween,
    isRestricted,
    loadPerson,
    statusFrom,
    escapeLike,
    mutualFriendIds,

    async getFriendList(userId: string): Promise<FriendListResponse> {
      const friendRows = rowsOf<PersonRow & { friendsSince: string; otherId: string }>(
        await db.execute(sql`
          select u.id, u.username, u.id as "otherId", p.display_name as "displayName",
                 p.avatar_url as "avatarUrl", p.show_online_status as "showOnline",
                 u.last_active_at as "lastActiveAt",
                 coalesce(f.responded_at, f.updated_at) as "friendsSince"
          from friendships f
          join users u on u.id = case when f.requester_id = ${userId}::uuid then f.addressee_id else f.requester_id end
          join profiles p on p.user_id = u.id
          where f.status = 'accepted'
            and (f.requester_id = ${userId}::uuid or f.addressee_id = ${userId}::uuid)
            and u.status = 'active' and u.deleted_at is null
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${userId}::uuid and b.blocked_id = u.id)
                 or (b.blocker_id = u.id and b.blocked_id = ${userId}::uuid)
            )
          order by coalesce(f.responded_at, f.updated_at) desc
        `),
      );
      const incomingRows = rowsOf<PersonRow & { requestId: string; createdAt: string }>(
        await db.execute(sql`
          select f.id as "requestId", f.created_at as "createdAt", u.id, u.username,
                 p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
          from friendships f
          join users u on u.id = f.requester_id
          join profiles p on p.user_id = u.id
          where f.addressee_id = ${userId}::uuid and f.status = 'pending'
            and u.status = 'active' and u.deleted_at is null
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${userId}::uuid and b.blocked_id = u.id)
                 or (b.blocker_id = u.id and b.blocked_id = ${userId}::uuid)
            )
          order by f.created_at desc
        `),
      );
      const outgoingRows = rowsOf<PersonRow & { requestId: string; createdAt: string }>(
        await db.execute(sql`
          select f.id as "requestId", f.created_at as "createdAt", u.id, u.username,
                 p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
          from friendships f
          join users u on u.id = f.addressee_id
          join profiles p on p.user_id = u.id
          where f.requester_id = ${userId}::uuid and f.status = 'pending'
            and u.status = 'active' and u.deleted_at is null
          order by f.created_at desc
        `),
      );

      // Shared interest names for friend cards.
      const sharedRows = rowsOf<{ userId: string; name: string }>(
        await db.execute(sql`
          select distinct other_id as "userId", i.name
          from (
            select case when f.requester_id = ${userId}::uuid then f.addressee_id else f.requester_id end as other_id
            from friendships f
            where f.status = 'accepted' and (f.requester_id = ${userId}::uuid or f.addressee_id = ${userId}::uuid)
          ) friends
          join user_interests mine on mine.user_id = ${userId}::uuid
          join user_interests theirs on theirs.user_id = friends.other_id and theirs.interest_id = mine.interest_id
          join interests i on i.id = mine.interest_id
        `),
      );
      const sharedByUser = new Map<string, string[]>();
      for (const row of sharedRows) {
        const list = sharedByUser.get(row.userId) ?? [];
        list.push(row.name);
        sharedByUser.set(row.userId, list);
      }
      const friends = friendRows.map((row) => ({
        ...mapPerson(row),
        friendsSince: new Date(row.friendsSince).toISOString(),
        sharedInterests: sharedByUser.get(row.id) ?? [],
      }));
      const incoming: FriendRequestItem[] = incomingRows.map((row) => ({
        id: row.requestId,
        user: mapPerson(row),
        createdAt: new Date(row.createdAt).toISOString(),
      }));
      const outgoing: FriendRequestItem[] = outgoingRows.map((row) => ({
        id: row.requestId,
        user: mapPerson(row),
        createdAt: new Date(row.createdAt).toISOString(),
      }));
      return {
        friends,
        incoming,
        outgoing,
        onlineCount: friends.filter((friend) => friend.onlineStatus === 'online').length,
      };
    },

    async sendFriendRequest(
      meId: string,
      username: string,
      meta?: RequestMeta,
    ): Promise<FriendRequestItem> {
      const target = await loadPersonByUsername(username);
      if (!target || target.status !== 'active' || target.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (target.id === meId) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'You cannot send a friend request to yourself.',
        );
      }
      if (await isBlockedEitherWay(meId, target.id)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (await isRestricted(meId, 'messaging')) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Your account cannot send friend requests right now.',
        );
      }
      const existing = await friendshipBetween(meId, target.id);
      if (existing && existing.status === 'accepted') {
        throw new AppError(ERROR_CODES.CONFLICT, 'You are already friends.');
      }
      if (existing && existing.status === 'pending') {
        if (existing.requesterId === meId) {
          throw new AppError(ERROR_CODES.CONFLICT, 'You already sent a friend request.');
        }
        throw new AppError(ERROR_CODES.CONFLICT, 'This member already sent you a friend request.');
      }
      if (target.friendRequestPolicy === 'nobody') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This member is not accepting friend requests.');
      }
      if (target.friendRequestPolicy === 'mutual_friends') {
        const mutual = await mutualFriendIds(meId, target.id);
        if (mutual.length === 0) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'This member only accepts requests from friends of friends.',
          );
        }
      }
      let row;
      try {
        [row] = await db
          .insert(friendships)
          .values({ requesterId: meId, addresseeId: target.id, status: 'pending' })
          .returning();
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError(ERROR_CODES.CONFLICT, 'A friend request between you already exists.');
        }
        throw error;
      }
      if (!row) throw new Error('Friend request insert returned no row');
      const me = await loadPerson(meId);
      await notifications.create({
        userId: target.id,
        type: 'friend_request' as NotificationType,
        actorId: meId,
        entityType: 'friendship',
        entityId: row.id,
        data: { requestId: row.id, username: me.username },
      });
      await audit(meId, 'friend.request', 'friendship', row.id, { targetId: target.id }, meta);
      return {
        id: row.id,
        user: me,
        createdAt: row.createdAt.toISOString(),
      };
    },

    async acceptFriendRequest(meId: string, requestId: string, meta?: RequestMeta) {
      const [row] = await db
        .select()
        .from(friendships)
        .where(eq(friendships.id, requestId))
        .limit(1);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Friend request not found.');
      if (row.addresseeId !== meId || row.status !== 'pending') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot accept this friend request.');
      }
      if (await isBlockedEitherWay(meId, row.requesterId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Friend request not found.');
      }
      const now = new Date();
      const [updated] = await db
        .update(friendships)
        .set({ status: 'accepted', respondedAt: now, updatedAt: now })
        .where(and(eq(friendships.id, requestId), eq(friendships.status, 'pending')))
        .returning();
      if (!updated) throw new AppError(ERROR_CODES.CONFLICT, 'This request is no longer pending.');
      const me = await loadPerson(meId);
      await notifications.create({
        userId: row.requesterId,
        type: 'friend_accepted',
        actorId: meId,
        entityType: 'friendship',
        entityId: row.id,
        data: { username: me.username, userId: meId },
      });
      await audit(
        meId,
        'friend.accept',
        'friendship',
        row.id,
        { requesterId: row.requesterId },
        meta,
      );
      return { id: row.id, status: 'accepted' as const };
    },

    async declineFriendRequest(meId: string, requestId: string, meta?: RequestMeta) {
      const [row] = await db
        .select()
        .from(friendships)
        .where(eq(friendships.id, requestId))
        .limit(1);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Friend request not found.');
      if (row.addresseeId !== meId || row.status !== 'pending') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot decline this friend request.');
      }
      const now = new Date();
      await db
        .update(friendships)
        .set({ status: 'declined', respondedAt: now, updatedAt: now })
        .where(eq(friendships.id, requestId));
      await audit(meId, 'friend.decline', 'friendship', row.id, {}, meta);
      return { id: row.id, status: 'declined' as const };
    },

    async cancelFriendRequest(meId: string, requestId: string, meta?: RequestMeta) {
      const [row] = await db
        .select()
        .from(friendships)
        .where(eq(friendships.id, requestId))
        .limit(1);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Friend request not found.');
      if (row.requesterId !== meId || row.status !== 'pending') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot cancel this friend request.');
      }
      const now = new Date();
      await db
        .update(friendships)
        .set({ status: 'cancelled', respondedAt: now, updatedAt: now })
        .where(eq(friendships.id, requestId));
      await audit(meId, 'friend.cancel', 'friendship', row.id, {}, meta);
      return { id: row.id, status: 'cancelled' as const };
    },

    async removeFriend(meId: string, otherId: string, meta?: RequestMeta) {
      if (meId === otherId) throw new AppError(ERROR_CODES.BAD_REQUEST, 'Invalid friend.');
      const deleted = await db
        .delete(friendships)
        .where(
          and(
            eq(friendships.status, 'accepted'),
            or(
              and(eq(friendships.requesterId, meId), eq(friendships.addresseeId, otherId)),
              and(eq(friendships.requesterId, otherId), eq(friendships.addresseeId, meId)),
            ),
          ),
        )
        .returning({ id: friendships.id });
      if (deleted.length === 0) throw new AppError(ERROR_CODES.NOT_FOUND, 'Friendship not found.');
      await audit(meId, 'friend.remove', 'friendship', otherId, {}, meta);
      return { removed: true };
    },

    async blockUser(
      meId: string,
      targetId: string,
      reason: string | undefined,
      meta?: RequestMeta,
    ): Promise<{ blocked: true }> {
      if (meId === targetId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'You cannot block yourself.');
      }
      const target = await loadPerson(targetId).catch(() => null);
      if (!target) throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      await db
        .insert(blocks)
        .values({ blockerId: meId, blockedId: targetId, reason: reason ?? null })
        .onConflictDoNothing();
      await db
        .delete(friendships)
        .where(
          or(
            and(eq(friendships.requesterId, meId), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, meId)),
          ),
        );
      await audit(meId, 'block.create', 'user', targetId, { hasReason: Boolean(reason) }, meta);
      return { blocked: true };
    },

    async unblockUser(meId: string, targetId: string, meta?: RequestMeta) {
      await db
        .delete(blocks)
        .where(and(eq(blocks.blockerId, meId), eq(blocks.blockedId, targetId)));
      await audit(meId, 'block.remove', 'user', targetId, {}, meta);
      return { unblocked: true };
    },

    async listBlocks(meId: string): Promise<BlockedUser[]> {
      const rows = rowsOf<PersonRow & { reason: string | null; createdAt: string }>(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt",
                 b.reason, b.created_at as "createdAt"
          from blocks b
          join users u on u.id = b.blocked_id
          join profiles p on p.user_id = u.id
          where b.blocker_id = ${meId}::uuid
          order by b.created_at desc
        `),
      );
      return rows.map((row) => ({
        user: mapPerson(row),
        reason: row.reason,
        createdAt: new Date(row.createdAt).toISOString(),
      }));
    },

    async getFriendStatus(meId: string, targetId: string) {
      const blocked = await isBlockedEitherWay(meId, targetId);
      const friendship = await friendshipBetween(meId, targetId);
      let status: FriendStatus = 'none';
      if (friendship?.status === 'accepted') status = 'friends';
      else if (friendship?.status === 'pending') {
        status = friendship.requesterId === meId ? 'pending_out' : 'pending_in';
      }
      return {
        status,
        blocked,
        isFriend: status === 'friends',
        pendingRequestId: friendship?.status === 'pending' ? friendship.id : null,
      };
    },

    async listMutualFriends(meId: string, targetId: string): Promise<PersonSummary[]> {
      if (await isBlockedEitherWay(meId, targetId)) return [];
      const ids = await mutualFriendIds(meId, targetId);
      if (ids.length === 0) return [];
      const rows = rowsOf<PersonRow>(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
          from users u join profiles p on p.user_id = u.id
          where u.id in (${sql.join(
            ids.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
            and u.status = 'active' and u.deleted_at is null
            and p.visibility in ('public', 'members', 'friends')
          order by p.display_name asc
        `),
      );
      return rows.map(mapPerson);
    },

    async getSuggestions(meId: string): Promise<FriendSuggestion[]> {
      if (await isRestricted(meId, 'discovery')) return [];
      const candidateRows = rowsOf<
        PersonRow & { countryCode: string | null; timezone: string | null; visibility: string }
      >(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt",
                 p.country_code as "countryCode", p.timezone, p.visibility
          from users u
          join profiles p on p.user_id = u.id
          join user_preferences up on up.user_id = u.id
          where u.status = 'active' and u.deleted_at is null
            and u.id <> ${meId}::uuid
            and p.discoverable = true and up.allow_discovery = true
            and p.visibility in ('public', 'members')
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${meId}::uuid and b.blocked_id = u.id)
                 or (b.blocker_id = u.id and b.blocked_id = ${meId}::uuid)
            )
            and not exists (
              select 1 from friendships f
              where f.status in ('pending', 'accepted')
                and ((f.requester_id = ${meId}::uuid and f.addressee_id = u.id)
                  or (f.requester_id = u.id and f.addressee_id = ${meId}::uuid))
            )
            and not exists (
              select 1 from account_restrictions r
              where r.user_id = u.id and r.lifted_at is null and r.starts_at <= now()
                and (r.expires_at is null or r.expires_at > now())
                and r.type <> 'warning'
                and (r.type in ('suspension', 'ban')
                  or (r.type = 'feature_restriction' and (cardinality(r.scopes) = 0 or 'discovery' = any(r.scopes))))
            )
          order by u.last_active_at desc nulls last
          limit 150
        `),
      );
      if (candidateRows.length === 0) return [];
      const candidateIds = candidateRows.map((row) => row.id);
      const idsSql = sql.join(
        candidateIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      );

      const myProfileRows = rowsOf<{ countryCode: string | null; timezone: string | null }>(
        await db.execute(
          sql`select country_code as "countryCode", timezone from profiles where user_id = ${meId}::uuid`,
        ),
      );
      const myProfile = myProfileRows[0];
      const myInterests = rowsOf<{ userId: string; name: string }>(
        await db.execute(sql`
          select i.name from user_interests ui join interests i on i.id = ui.interest_id
          where ui.user_id = ${meId}::uuid
        `),
      ).map((row) => row.name);
      const myLanguages = rowsOf<{ code: string }>(
        await db.execute(
          sql`select language_code as code from user_languages where user_id = ${meId}::uuid`,
        ),
      ).map((row) => row.code);
      const recentRows = rowsOf<{ otherUserId: string }>(
        await db.execute(
          sql`select other_user_id as "otherUserId" from recently_met where user_id = ${meId}::uuid`,
        ),
      );
      const recentlyMetIds = new Set(recentRows.map((row) => row.otherUserId));

      const interestRows = rowsOf<{ userId: string; name: string }>(
        await db.execute(sql`
          select ui.user_id as "userId", i.name
          from user_interests ui join interests i on i.id = ui.interest_id
          where ui.user_id in (${idsSql})
        `),
      );
      const languageRows = rowsOf<{ userId: string; code: string }>(
        await db.execute(
          sql`select user_id as "userId", language_code as code from user_languages where user_id in (${idsSql})`,
        ),
      );
      const interestsBy = new Map<string, string[]>();
      for (const row of interestRows) {
        const list = interestsBy.get(row.userId) ?? [];
        list.push(row.name);
        interestsBy.set(row.userId, list);
      }
      const languagesBy = new Map<string, string[]>();
      for (const row of languageRows) {
        const list = languagesBy.get(row.userId) ?? [];
        list.push(row.code);
        languagesBy.set(row.userId, list);
      }

      const scored = candidateRows
        .map((row) => {
          const sharedInterests = (interestsBy.get(row.id) ?? []).filter((name) =>
            myInterests.includes(name),
          );
          const sharedLanguages = (languagesBy.get(row.id) ?? []).filter((code) =>
            myLanguages.includes(code),
          );
          const sameRegion =
            Boolean(myProfile?.countryCode && row.countryCode) &&
            myProfile?.countryCode === row.countryCode;
          const sameTimezone =
            Boolean(myProfile?.timezone && row.timezone) && myProfile?.timezone === row.timezone;
          const met = recentlyMetIds.has(row.id);
          const reasons: string[] = [];
          if (sharedInterests.length > 0) {
            reasons.push(`Shares ${sharedInterests.slice(0, 2).join(', ')}`);
          }
          if (sharedLanguages.length > 0) {
            reasons.push(`Speaks ${sharedLanguages[0]!.toUpperCase()}`);
          }
          if (sameRegion) reasons.push('Same country');
          else if (sameTimezone) reasons.push('Same timezone');
          if (met) reasons.push('You met in a call');
          const score =
            sharedInterests.length * 3 +
            sharedLanguages.length * 2 +
            (sameRegion ? 2 : 0) +
            (sameTimezone ? 1 : 0) +
            (met ? 1 : 0);
          return { row, reasons, sharedInterests, score };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || a.row.username.localeCompare(b.row.username))
        .slice(0, 12);

      const result: FriendSuggestion[] = [];
      for (const item of scored) {
        const mutual = await mutualFriendIds(meId, item.row.id);
        result.push({
          user: mapPerson(item.row),
          reasons: item.reasons,
          sharedInterests: item.sharedInterests,
          mutualFriends: mutual.length,
        });
      }
      return result;
    },

    async discoverPeople(
      meId: string,
      query: {
        q?: string;
        interest?: string;
        language?: string;
        country?: string;
        timezone?: string;
        online?: string;
        limit: number;
        cursor?: string;
      },
    ): Promise<DiscoveryPeopleResponse> {
      if (await isRestricted(meId, 'discovery')) return { people: [], nextCursor: null };
      const conditions = [
        sql`u.status = 'active' and u.deleted_at is null`,
        sql`u.id <> ${meId}::uuid`,
        sql`p.discoverable = true and up.allow_discovery = true`,
        sql`(p.visibility in ('public', 'members') or (p.visibility = 'friends' and exists (
          select 1 from friendships f where f.status = 'accepted'
            and ((f.requester_id = ${meId}::uuid and f.addressee_id = u.id)
              or (f.requester_id = u.id and f.addressee_id = ${meId}::uuid))
        )))`,
        sql`not exists (
          select 1 from blocks b
          where (b.blocker_id = ${meId}::uuid and b.blocked_id = u.id)
             or (b.blocker_id = u.id and b.blocked_id = ${meId}::uuid)
        )`,
        sql`not exists (
          select 1 from account_restrictions r
          where r.user_id = u.id and r.lifted_at is null and r.starts_at <= now()
            and (r.expires_at is null or r.expires_at > now())
            and r.type <> 'warning'
            and (r.type in ('suspension', 'ban')
              or (r.type = 'feature_restriction' and (cardinality(r.scopes) = 0 or 'discovery' = any(r.scopes))))
        )`,
      ];
      if (query.q) {
        const pattern = `%${escapeLike(query.q.toLowerCase())}%`;
        conditions.push(
          sql`(u.username ilike ${pattern} escape '\\' or lower(p.display_name) like ${pattern} escape '\\')`,
        );
      }
      if (query.interest) {
        conditions.push(sql`exists (
          select 1 from user_interests ui join interests i on i.id = ui.interest_id
          where ui.user_id = u.id and i.slug = ${query.interest} and i.is_active = true
        )`);
      }
      if (query.language) {
        conditions.push(sql`exists (
          select 1 from user_languages ul where ul.user_id = u.id and ul.language_code = ${query.language}
        )`);
      }
      if (query.country) conditions.push(sql`p.country_code = ${query.country}`);
      if (query.timezone) conditions.push(sql`p.timezone = ${query.timezone}`);
      if (query.online === 'true') {
        conditions.push(
          sql`p.show_online_status = true and u.last_active_at > now() - interval '5 minutes'`,
        );
      }
      if (query.cursor) conditions.push(sql`u.username > ${query.cursor}`);
      const where = sql.join(conditions, sql` and `);
      const rows = rowsOf<
        PersonRow & { bio: string; countryCode: string | null; timezone: string | null }
      >(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt",
                 p.bio, p.country_code as "countryCode", p.timezone
          from users u
          join profiles p on p.user_id = u.id
          join user_preferences up on up.user_id = u.id
          where ${where}
          order by u.username asc
          limit ${query.limit + 1}
        `),
      );
      const page = rows.slice(0, query.limit);
      if (page.length === 0) return { people: [], nextCursor: null };
      const ids = page.map((row) => row.id);
      const idsSql = sql.join(
        ids.map((id) => sql`${id}::uuid`),
        sql`, `,
      );
      const languagesBy = new Map<string, string[]>();
      for (const row of rowsOf<{ userId: string; code: string }>(
        await db.execute(
          sql`select user_id as "userId", language_code as code from user_languages where user_id in (${idsSql}) order by is_primary desc, language_code asc`,
        ),
      )) {
        const list = languagesBy.get(row.userId) ?? [];
        list.push(row.code);
        languagesBy.set(row.userId, list);
      }
      const interestsBy = new Map<
        string,
        Array<{ id: string; slug: string; name: string; category: string }>
      >();
      for (const row of rowsOf<{
        userId: string;
        id: string;
        slug: string;
        name: string;
        category: string;
      }>(
        await db.execute(sql`
          select ui.user_id as "userId", i.id, i.slug, i.name, i.category
          from user_interests ui join interests i on i.id = ui.interest_id
          where ui.user_id in (${idsSql}) order by i.name asc
        `),
      )) {
        const list = interestsBy.get(row.userId) ?? [];
        list.push({ id: row.id, slug: row.slug, name: row.name, category: row.category });
        interestsBy.set(row.userId, list);
      }
      const statuses = await friendStatusMap(meId, ids);
      const mutual = await mutualCounts(meId, ids);
      const people: DiscoveryPerson[] = page.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.displayName,
        avatarUrl: row.avatarUrl,
        bio: row.bio,
        countryCode: row.countryCode,
        timezone: row.timezone,
        languages: languagesBy.get(row.id) ?? [],
        interests: interestsBy.get(row.id) ?? [],
        onlineStatus: statusFrom(row.lastActiveAt, row.showOnline),
        friendStatus: statuses.get(row.id) ?? 'none',
        mutualFriends: mutual.get(row.id) ?? 0,
      }));
      return {
        people,
        nextCursor:
          rows.length > query.limit && page.length > 0 ? page[page.length - 1]!.username : null,
      };
    },

    async discoveryMeta(): Promise<DiscoveryMetaResponse> {
      const interestRows = rowsOf<{ id: string; slug: string; name: string; category: string }>(
        await db.execute(sql`
          select id, slug, name, category from interests where is_active = true order by category asc, name asc
        `),
      );
      const categoriesMap = new Map<string, InterestCategory>();
      for (const row of interestRows) {
        const entry = categoriesMap.get(row.category) ?? { category: row.category, interests: [] };
        entry.interests.push(row);
        categoriesMap.set(row.category, entry);
      }
      const trending = rowsOf<TrendingInterest>(
        await db.execute(sql`
          select i.id, i.slug, i.name, i.category, count(distinct ui.user_id)::int as "memberCount"
          from interests i
          join user_interests ui on ui.interest_id = i.id
          join users u on u.id = ui.user_id
          join profiles p on p.user_id = u.id
          join user_preferences up on up.user_id = u.id
          where i.is_active = true and u.status = 'active' and u.deleted_at is null
            and p.discoverable = true and up.allow_discovery = true
            and p.visibility in ('public', 'members')
          group by i.id
          order by "memberCount" desc, i.name asc
          limit 8
        `),
      );
      const statRows = rowsOf<{ members: number; online: number }>(
        await db.execute(sql`
          select count(*)::int as members,
                 count(*) filter (where p.show_online_status = true and u.last_active_at > now() - interval '5 minutes')::int as online
          from users u
          join profiles p on p.user_id = u.id
          join user_preferences up on up.user_id = u.id
          where u.status = 'active' and u.deleted_at is null
            and p.discoverable = true and up.allow_discovery = true
            and p.visibility in ('public', 'members')
        `),
      );
      return {
        categories: [...categoriesMap.values()],
        trending: trending.map((row) => ({ ...row, memberCount: Number(row.memberCount) })),
        stats: {
          members: Number(statRows[0]?.members ?? 0),
          online: Number(statRows[0]?.online ?? 0),
        },
      };
    },

    async recordCallConnected(call: CallRow): Promise<void> {
      const [match] = await db.select().from(matches).where(eq(matches.callId, call.id)).limit(1);
      if (!match) return;
      if (call.callerId === call.calleeId) return;
      const pairs: Array<[string, string]> = [
        [call.callerId, call.calleeId],
        [call.calleeId, call.callerId],
      ];
      for (const [userId, otherUserId] of pairs) {
        await db.execute(sql`
          insert into recently_met (user_id, other_user_id, match_id, call_id, met_at)
          values (${userId}::uuid, ${otherUserId}::uuid, ${match.id}::uuid, ${call.id}::uuid, coalesce(${call.acceptedAt?.toISOString() ?? null}::timestamptz, now()))
          on conflict (user_id, match_id) do nothing
        `);
      }
    },

    async listRecentlyMet(meId: string): Promise<RecentlyMetListResponse> {
      const [myProfile] = await db
        .select({ showRecentlyMet: profiles.showRecentlyMet })
        .from(profiles)
        .where(eq(profiles.userId, meId))
        .limit(1);
      const rows = rowsOf<
        PersonRow & { matchId: string | null; metAt: string; otherUserId: string }
      >(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt",
                 rm.match_id as "matchId", rm.met_at as "metAt", rm.other_user_id as "otherUserId"
          from recently_met rm
          join users u on u.id = rm.other_user_id
          join profiles p on p.user_id = u.id
          where rm.user_id = ${meId}::uuid
            and u.status = 'active' and u.deleted_at is null
            and p.show_recently_met = true
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${meId}::uuid and b.blocked_id = u.id)
                 or (b.blocker_id = u.id and b.blocked_id = ${meId}::uuid)
            )
          order by rm.met_at desc
          limit 50
        `),
      );
      const statuses = await friendStatusMap(
        meId,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) => ({
          user: mapPerson(row),
          matchId: row.matchId ?? '',
          metAt: new Date(row.metAt).toISOString(),
          friendStatus: statuses.get(row.id) ?? 'none',
        })),
        showRecentlyMet: myProfile?.showRecentlyMet ?? true,
      };
    },

    async clearRecentlyMet(meId: string): Promise<{ cleared: number }> {
      const deleted = await db
        .delete(recentlyMet)
        .where(eq(recentlyMet.userId, meId))
        .returning({ id: recentlyMet.id });
      return { cleared: deleted.length };
    },

    async removeRecentlyMet(meId: string, otherId: string): Promise<{ removed: true }> {
      const deleted = await db
        .delete(recentlyMet)
        .where(and(eq(recentlyMet.userId, meId), eq(recentlyMet.otherUserId, otherId)))
        .returning({ id: recentlyMet.id });
      if (deleted.length === 0) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Recently met entry not found.');
      }
      return { removed: true };
    },

    async sendReconnectInvite(
      meId: string,
      otherId: string,
      meta?: RequestMeta,
    ): Promise<{ invited: boolean }> {
      if (meId === otherId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Invalid member.');
      }
      const target = await loadPerson(otherId).catch(() => null);
      if (!target || target.status !== 'active') {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (await isBlockedEitherWay(meId, otherId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      const recent = rowsOf<{ id: string }>(
        await db.execute(sql`
          select n.id from notifications n
          where n.user_id = ${otherId}::uuid and n.actor_id = ${meId}::uuid
            and n.type = 'matchmaking_reconnect' and n.read_at is null
            and n.created_at > now() - interval '24 hours'
          limit 1
        `),
      );
      if (recent.length > 0) return { invited: true };
      const me = await loadPerson(meId);
      const created = await notifications.create({
        userId: otherId,
        type: 'matchmaking_reconnect',
        actorId: meId,
        entityType: 'profile',
        entityId: meId,
        data: { username: me.username },
      });
      await audit(
        meId,
        'recently_met.invite',
        'user',
        otherId,
        { delivered: Boolean(created) },
        meta,
      );
      return { invited: Boolean(created) };
    },
  };
}

export type SocialService = ReturnType<typeof createSocialService>;
