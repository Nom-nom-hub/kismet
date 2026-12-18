import { and, eq, sql } from 'drizzle-orm';
import {
  ADVANCED_FIFO_WINDOW,
  ADVANCED_MATCH_WEIGHTS,
  REPUTATION_SCORE_CAP,
} from '@kismet/matchmaking';
import {
  ERROR_CODES,
  REPUTATION_RULES,
  type AdvancedMatchingPreferenceDto,
  type CircleDetail,
  type CircleInvitationDto,
  type CircleJoinPolicy,
  type CircleJoinRequestDto,
  type CircleLinkedEvent,
  type CircleLinkedRoom,
  type CircleListResponse,
  type CircleMemberDto,
  type CirclePostDto,
  type CirclePostsResponse,
  type CircleRole,
  type CircleSummary,
  type CommunityActivityDto,
  type CommunityActivityListResponse,
  type ConversationPreferencesDto,
  type DailyActivityResponse,
  type DailyPromptResponse,
  type InterestDetailResponse,
  type InterestDiscoveryItem,
  type InterestDiscoveryResponse,
  type InterestPerson,
  type InterestRoom,
  type InterestSuggestionsResponse,
  type LanguageExchangePreferenceDto,
  type MyCirclesResponse,
  type PersonSummary,
  type PromptDeckDto,
  type PromptDecksResponse,
  type PromptDepth,
  type PromptDto,
} from '@kismet/shared';
import {
  activityFavorites,
  circleInvitations,
  circleJoinRequests,
  circleMembers,
  circlePostReplies,
  circlePosts,
  circles,
  communityActivities,
  conversationPreferences,
  events,
  interests,
  languageExchangePreferences,
  matchmakingPreferences,
  profiles,
  promptDecks,
  prompts,
  rooms,
  userInterests,
  users,
} from '@kismet/database';
import type {
  AdvancedMatchingPreferenceInput,
  CircleInviteInput,
  CircleJoinRequestInput,
  CircleLinkInput,
  CircleListQuery,
  CirclePostInput,
  CircleReplyInput,
  CircleRoleInput,
  ConversationPreferencesInput,
  CreateCircleInput,
  LanguageExchangePreferenceInput,
  PromptDecksQuery,
  UpdateCircleInput,
} from '@kismet/validation';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import type { SocialService } from './social-service.js';

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

function toIso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

const DAY_MS = 24 * 60 * 60 * 1000;
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

interface PersonRow {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  showOnline: boolean | null;
  lastActiveAt: Date | string | null;
}

function toPerson(row: PersonRow): PersonSummary {
  let onlineStatus: PersonSummary['onlineStatus'] = null;
  if (row.showOnline) {
    const last = row.lastActiveAt ? new Date(row.lastActiveAt).getTime() : 0;
    onlineStatus = Date.now() - last <= ONLINE_WINDOW_MS ? 'online' : 'offline';
  }
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    onlineStatus,
  };
}

interface CircleRow {
  id: string;
  name: string;
  description: string;
  joinPolicy: CircleJoinPolicy;
  maxMembers: number;
  discoverable: boolean;
  status: 'active' | 'closed';
  tags: string[];
  createdAt: Date | string;
  ownerId: string;
  ownerUsername: string;
  ownerDisplayName: string;
  ownerAvatarUrl: string | null;
  ownerShowOnline: boolean;
  ownerLastActiveAt: Date | string | null;
  memberCount: number;
  isMember: boolean;
  myRole: CircleRole | null;
  hasPendingRequest: boolean;
}

function circleSelect(viewerId: string) {
  return sql`
    select c.id, c.name, c.description, c.join_policy as "joinPolicy",
           c.max_members as "maxMembers", c.discoverable, c.status::text as status, c.tags,
           c.created_at as "createdAt", c.owner_id as "ownerId",
           ou.username as "ownerUsername", op.display_name as "ownerDisplayName",
           op.avatar_url as "ownerAvatarUrl", op.show_online_status as "ownerShowOnline",
           ou.last_active_at as "ownerLastActiveAt",
           (select count(*)::int from circle_members cm where cm.circle_id = c.id) as "memberCount",
           exists(select 1 from circle_members cm where cm.circle_id = c.id and cm.user_id = ${viewerId}::uuid) as "isMember",
           (select cm.role::text from circle_members cm where cm.circle_id = c.id and cm.user_id = ${viewerId}::uuid limit 1) as "myRole",
           exists(select 1 from circle_join_requests r where r.circle_id = c.id and r.user_id = ${viewerId}::uuid and r.status = 'pending') as "hasPendingRequest"
    from circles c
    join users ou on ou.id = c.owner_id
    join profiles op on op.user_id = c.owner_id
  `;
}

function mapCircle(row: CircleRow): CircleSummary {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    joinPolicy: row.joinPolicy,
    maxMembers: Number(row.maxMembers),
    discoverable: row.discoverable,
    status: row.status,
    tags: row.tags ?? [],
    owner: toPerson({
      id: row.ownerId,
      username: row.ownerUsername,
      displayName: row.ownerDisplayName,
      avatarUrl: row.ownerAvatarUrl,
      showOnline: row.ownerShowOnline,
      lastActiveAt: row.ownerLastActiveAt,
    }),
    memberCount: Number(row.memberCount),
    isMember: Boolean(row.isMember),
    myRole: row.myRole,
    hasPendingRequest: Boolean(row.hasPendingRequest),
    createdAt: toIso(row.createdAt),
  };
}

function blockedOwnerClause(viewerId: string, ownerColumn = 'c.owner_id') {
  const column = sql.raw(ownerColumn);
  return sql`not exists (
    select 1 from blocks b
    where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = ${column})
       or (b.blocked_id = ${viewerId}::uuid and b.blocker_id = ${column})
  )`;
}

function blockedUserClause(viewerId: string, userColumn: string) {
  return sql`(${sql.raw(userColumn)} = ${viewerId}::uuid or not exists (
    select 1 from blocks b
    where (b.blocker_id = ${viewerId}::uuid and b.blocked_id = ${sql.raw(userColumn)})
       or (b.blocked_id = ${viewerId}::uuid and b.blocker_id = ${sql.raw(userColumn)})
  ))`;
}

const DEPTH_ORDER: Record<PromptDepth, number> = { light: 0, medium: 1, deep: 2 };

export function createAdvancedService(deps: { ctx: AppContext; social: SocialService }) {
  const { db } = deps.ctx;
  const { social } = deps;

  // -------------------------------------------------------------------------
  // Circles
  // -------------------------------------------------------------------------

  async function loadCircleRow(viewerId: string, circleId: string): Promise<CircleRow | null> {
    const rows = rowsOf<CircleRow>(
      await db.execute(sql`${circleSelect(viewerId)} where c.id = ${circleId}::uuid limit 1`),
    );
    return rows[0] ?? null;
  }

  async function requireCircleRow(viewerId: string, circleId: string): Promise<CircleRow> {
    const row = await loadCircleRow(viewerId, circleId);
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
    if (row.status === 'closed' && !row.isMember && row.ownerId !== viewerId) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
    }
    if (!row.discoverable && !row.isMember && row.ownerId !== viewerId) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
    }
    if (!row.isMember && row.ownerId !== viewerId) {
      const blocked = await social.isBlockedEitherWay(viewerId, row.ownerId);
      if (blocked) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
    }
    return row;
  }

  async function roleInCircle(circleId: string, userId: string): Promise<CircleRole | null> {
    const rows = await db
      .select({ role: circleMembers.role })
      .from(circleMembers)
      .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, userId)))
      .limit(1);
    return rows[0]?.role ?? null;
  }

  async function memberCount(circleId: string): Promise<number> {
    const rows = rowsOf<{ count: number }>(
      await db.execute(
        sql`select count(*)::int as count from circle_members where circle_id = ${circleId}::uuid`,
      ),
    );
    return Number(rows[0]?.count ?? 0);
  }

  async function requireManager(circleId: string, userId: string): Promise<CircleRole> {
    const role = await roleInCircle(circleId, userId);
    if (role !== 'owner' && role !== 'moderator') {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Only the circle owner or a moderator can do that.',
      );
    }
    return role;
  }

  async function buildCircleDetail(viewerId: string, circleId: string): Promise<CircleDetail> {
    const row = await requireCircleRow(viewerId, circleId);
    const summary = mapCircle(row);
    const canManage = Boolean(
      summary.isMember && (summary.myRole === 'owner' || summary.myRole === 'moderator'),
    );

    const memberRows = rowsOf<PersonRow & { role: CircleRole; joinedAt: Date | string }>(
      await db.execute(sql`
        select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
               p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt",
               cm.role::text as role, cm.joined_at as "joinedAt"
        from circle_members cm
        join users u on u.id = cm.user_id
        join profiles p on p.user_id = u.id
        where cm.circle_id = ${circleId}::uuid
          and u.status = 'active' and u.deleted_at is null
          and ${blockedUserClause(viewerId, 'cm.user_id')}
        order by case cm.role when 'owner' then 0 when 'moderator' then 1 else 2 end, cm.joined_at asc
      `),
    );
    const members: CircleMemberDto[] = memberRows.map((member) => ({
      user: toPerson(member),
      role: member.role,
      joinedAt: toIso(member.joinedAt),
    }));

    let pendingRequests: CircleJoinRequestDto[] = [];
    if (canManage) {
      const requestRows = rowsOf<
        PersonRow & { requestId: string; message: string | null; createdAt: Date | string }
      >(
        await db.execute(sql`
          select r.id as "requestId", r.message, r.created_at as "createdAt",
                 u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
          from circle_join_requests r
          join users u on u.id = r.user_id
          join profiles p on p.user_id = u.id
          where r.circle_id = ${circleId}::uuid and r.status = 'pending'
            and ${blockedUserClause(viewerId, 'r.user_id')}
          order by r.created_at asc
        `),
      );
      pendingRequests = requestRows.map((item) => ({
        id: item.requestId,
        user: toPerson(item),
        message: item.message,
        createdAt: toIso(item.createdAt),
      }));
    }

    const linkedRoomRows = rowsOf<{
      id: string;
      name: string;
      description: string;
      visibility: string;
      status: string;
    }>(
      await db.execute(sql`
        select id, name, description, visibility::text as visibility, status::text as status
        from rooms where circle_id = ${circleId}::uuid
          and status not in ('archived', 'cancelled')
        order by created_at desc limit 20
      `),
    );
    const linkedRooms: CircleLinkedRoom[] = linkedRoomRows;

    const linkedEventRows = rowsOf<{
      id: string;
      title: string;
      startsAt: Date | string;
      endsAt: Date | string;
      status: string;
    }>(
      await db.execute(sql`
        select id, title, starts_at as "startsAt", ends_at as "endsAt", status::text as status
        from events where circle_id = ${circleId}::uuid and status <> 'cancelled'
        order by starts_at asc limit 20
      `),
    );
    const linkedEvents: CircleLinkedEvent[] = linkedEventRows.map((event) => ({
      id: event.id,
      title: event.title,
      startsAt: toIso(event.startsAt),
      endsAt: toIso(event.endsAt),
      status: event.status,
    }));

    return {
      ...summary,
      members,
      pendingRequests,
      linkedRooms,
      linkedEvents,
      canManage,
    };
  }

  const service = {
    // --- Circles -----------------------------------------------------------

    async listCircles(meId: string, query: CircleListQuery): Promise<CircleListResponse> {
      if (await social.isRestricted(meId, 'discovery')) return { circles: [], nextCursor: null };
      const conditions = [blockedOwnerClause(meId)];
      if (query.mine === 'true') {
        conditions.push(
          sql`exists (select 1 from circle_members cm where cm.circle_id = c.id and cm.user_id = ${meId}::uuid)`,
        );
      } else {
        conditions.push(
          sql`c.status = 'active' and (c.discoverable = true or exists (
            select 1 from circle_members cm where cm.circle_id = c.id and cm.user_id = ${meId}::uuid
          ))`,
        );
      }
      if (query.q) {
        const pattern = `%${meId ? social.escapeLike(query.q.toLowerCase()) : ''}%`;
        conditions.push(
          sql`(lower(c.name) like ${pattern} escape '\\' or lower(c.description) like ${pattern} escape '\\')`,
        );
      }
      if (query.interest) {
        conditions.push(sql`${query.interest} = any(c.tags)`);
      }
      const where = sql.join(conditions, sql` and `);
      const rows = rowsOf<CircleRow>(
        await db.execute(sql`
          ${circleSelect(meId)}
          where ${where}
          order by c.created_at desc, c.id asc
          limit ${query.limit}
        `),
      );
      return { circles: rows.map(mapCircle), nextCursor: null };
    },

    async getMyCircles(meId: string): Promise<MyCirclesResponse> {
      const circleRows = rowsOf<CircleRow>(
        await db.execute(sql`
          ${circleSelect(meId)}
          where exists (
            select 1 from circle_members cm where cm.circle_id = c.id and cm.user_id = ${meId}::uuid
          )
          order by c.created_at desc limit 50
        `),
      );
      const inviteRows = rowsOf<{
        id: string;
        circleId: string;
        circleName: string;
        circleDescription: string;
        joinPolicy: CircleJoinPolicy;
        createdAt: Date | string;
        inviterId: string | null;
        inviterUsername: string | null;
        inviterDisplayName: string | null;
        inviterAvatarUrl: string | null;
        inviterShowOnline: boolean | null;
        inviterLastActiveAt: Date | string | null;
      }>(
        await db.execute(sql`
          select ci.id, ci.created_at as "createdAt",
                 c.id as "circleId", c.name as "circleName", c.description as "circleDescription",
                 c.join_policy as "joinPolicy",
                 iu.id as "inviterId", iu.username as "inviterUsername",
                 ip.display_name as "inviterDisplayName", ip.avatar_url as "inviterAvatarUrl",
                 ip.show_online_status as "inviterShowOnline", iu.last_active_at as "inviterLastActiveAt"
          from circle_invitations ci
          join circles c on c.id = ci.circle_id
          left join users iu on iu.id = ci.inviter_id
          left join profiles ip on ip.user_id = ci.inviter_id
          where ci.invitee_id = ${meId}::uuid and ci.status = 'pending' and c.status = 'active'
            and ${blockedOwnerClause(meId)}
          order by ci.created_at desc
        `),
      );
      const invitations: CircleInvitationDto[] = inviteRows.map((row) => ({
        id: row.id,
        circle: {
          id: row.circleId,
          name: row.circleName,
          description: row.circleDescription,
          joinPolicy: row.joinPolicy,
        },
        inviter:
          row.inviterId && row.inviterUsername
            ? toPerson({
                id: row.inviterId,
                username: row.inviterUsername,
                displayName: row.inviterDisplayName ?? row.inviterUsername,
                avatarUrl: row.inviterAvatarUrl,
                showOnline: row.inviterShowOnline,
                lastActiveAt: row.inviterLastActiveAt,
              })
            : null,
        createdAt: toIso(row.createdAt),
      }));
      return { circles: circleRows.map(mapCircle), invitations };
    },

    async getCircle(meId: string, circleId: string): Promise<CircleDetail> {
      return buildCircleDetail(meId, circleId);
    },

    async createCircle(meId: string, input: CreateCircleInput): Promise<CircleDetail> {
      const circleId = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(circles)
          .values({
            ownerId: meId,
            name: input.name,
            description: input.description,
            joinPolicy: input.joinPolicy,
            maxMembers: input.maxMembers,
            discoverable: input.discoverable,
            tags: input.tags,
          })
          .returning({ id: circles.id });
        if (!created)
          throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Circle could not be created.');
        await tx
          .insert(circleMembers)
          .values({ circleId: created.id, userId: meId, role: 'owner' });
        return created.id;
      });
      return buildCircleDetail(meId, circleId);
    },

    async updateCircle(
      meId: string,
      circleId: string,
      input: UpdateCircleInput,
    ): Promise<CircleDetail> {
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      await requireManager(circleId, meId);
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      if (input.maxMembers !== undefined) {
        const current = await memberCount(circleId);
        if (input.maxMembers < current) {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'The circle size cannot be smaller than the current member count.',
          );
        }
      }
      await db
        .update(circles)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.joinPolicy !== undefined ? { joinPolicy: input.joinPolicy } : {}),
          ...(input.maxMembers !== undefined ? { maxMembers: input.maxMembers } : {}),
          ...(input.discoverable !== undefined ? { discoverable: input.discoverable } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          updatedAt: new Date(),
        })
        .where(eq(circles.id, circleId));
      return buildCircleDetail(meId, circleId);
    },

    async closeCircle(meId: string, circleId: string): Promise<CircleDetail> {
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      if (row.ownerId !== meId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the circle owner can close it.');
      }
      if (row.status === 'active') {
        await db
          .update(circles)
          .set({ status: 'closed', closedAt: new Date(), updatedAt: new Date() })
          .where(eq(circles.id, circleId));
      }
      return buildCircleDetail(meId, circleId);
    },

    async joinCircle(
      meId: string,
      circleId: string,
      input: CircleJoinRequestInput,
    ): Promise<{ status: 'joined' | 'requested'; circle: CircleDetail }> {
      const row = await requireCircleRow(meId, circleId);
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      if (row.isMember)
        return { status: 'joined', circle: await buildCircleDetail(meId, circleId) };
      if (await social.isBlockedEitherWay(meId, row.ownerId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      }
      if (row.memberCount >= row.maxMembers) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is full.');
      }
      if (row.joinPolicy === 'invite') {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'This circle is invite-only. Ask a member to invite you.',
        );
      }
      if (row.joinPolicy === 'open') {
        await db
          .insert(circleMembers)
          .values({ circleId, userId: meId, role: 'member' })
          .onConflictDoNothing();
        return { status: 'joined', circle: await buildCircleDetail(meId, circleId) };
      }
      try {
        await db.insert(circleJoinRequests).values({
          circleId,
          userId: meId,
          message: input.message ?? null,
          status: 'pending',
        });
      } catch (error) {
        const code =
          (error as { code?: string; cause?: { code?: string } }).code ??
          (error as { cause?: { code?: string } }).cause?.code;
        if (code === '23505') {
          throw new AppError(ERROR_CODES.CONFLICT, 'You already asked to join this circle.');
        }
        throw error;
      }
      return { status: 'requested', circle: await buildCircleDetail(meId, circleId) };
    },

    async cancelJoinRequest(meId: string, circleId: string): Promise<CircleDetail> {
      const updated = await db
        .update(circleJoinRequests)
        .set({ status: 'cancelled', respondedAt: new Date() })
        .where(
          and(
            eq(circleJoinRequests.circleId, circleId),
            eq(circleJoinRequests.userId, meId),
            eq(circleJoinRequests.status, 'pending'),
          ),
        )
        .returning({ id: circleJoinRequests.id });
      if (updated.length === 0) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'No pending join request found.');
      }
      return buildCircleDetail(meId, circleId);
    },

    async respondJoinRequest(
      meId: string,
      circleId: string,
      requestId: string,
      approve: boolean,
    ): Promise<CircleDetail> {
      await requireManager(circleId, meId);
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      const [request] = await db
        .select()
        .from(circleJoinRequests)
        .where(and(eq(circleJoinRequests.id, requestId), eq(circleJoinRequests.circleId, circleId)))
        .limit(1);
      if (!request) throw new AppError(ERROR_CODES.NOT_FOUND, 'Join request not found.');
      if (request.status !== 'pending') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This request is no longer pending.');
      }
      if (approve) {
        if (row.status === 'closed') {
          throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
        }
        if ((await memberCount(circleId)) >= row.maxMembers) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This circle is full.');
        }
        await db.transaction(async (tx) => {
          await tx
            .insert(circleMembers)
            .values({ circleId, userId: request.userId, role: 'member' })
            .onConflictDoNothing();
          await tx
            .update(circleJoinRequests)
            .set({
              status: 'approved',
              respondedById: meId,
              respondedAt: new Date(),
            })
            .where(eq(circleJoinRequests.id, requestId));
        });
      } else {
        await db
          .update(circleJoinRequests)
          .set({ status: 'rejected', respondedById: meId, respondedAt: new Date() })
          .where(eq(circleJoinRequests.id, requestId));
      }
      return buildCircleDetail(meId, circleId);
    },

    async inviteToCircle(
      meId: string,
      circleId: string,
      input: CircleInviteInput,
    ): Promise<{ invited: true }> {
      await requireManager(circleId, meId);
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      const targetRows = rowsOf<{ id: string; status: string; deletedAt: Date | null }>(
        await db.execute(sql`
          select id, status::text as status, deleted_at as "deletedAt"
          from users where username = ${input.username} limit 1
        `),
      );
      const target = targetRows[0];
      if (!target || target.status !== 'active' || target.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (target.id === meId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'You are already in this circle.');
      }
      if (await social.isBlockedEitherWay(meId, target.id)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (await roleInCircle(circleId, target.id)) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This member is already in the circle.');
      }
      try {
        await db.insert(circleInvitations).values({
          circleId,
          inviterId: meId,
          inviteeId: target.id,
          status: 'pending',
        });
      } catch (error) {
        const code =
          (error as { code?: string }).code ?? (error as { cause?: { code?: string } }).cause?.code;
        if (code === '23505') {
          throw new AppError(ERROR_CODES.CONFLICT, 'This member already has a pending invitation.');
        }
        throw error;
      }
      return { invited: true };
    },

    async respondInvitation(
      meId: string,
      invitationId: string,
      accept: boolean,
    ): Promise<{ status: 'accepted' | 'declined'; circle: CircleDetail | null }> {
      const [invitation] = await db
        .select()
        .from(circleInvitations)
        .where(eq(circleInvitations.id, invitationId))
        .limit(1);
      if (!invitation || invitation.inviteeId !== meId) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Invitation not found.');
      }
      if (invitation.status !== 'pending') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This invitation is no longer pending.');
      }
      if (!accept) {
        await db
          .update(circleInvitations)
          .set({ status: 'declined', respondedAt: new Date() })
          .where(eq(circleInvitations.id, invitationId));
        return { status: 'declined', circle: null };
      }
      const row = await loadCircleRow(meId, invitation.circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      if (await social.isBlockedEitherWay(meId, row.ownerId)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      }
      if (!row.isMember && row.memberCount >= row.maxMembers) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is full.');
      }
      await db.transaction(async (tx) => {
        await tx
          .insert(circleMembers)
          .values({ circleId: invitation.circleId, userId: meId, role: 'member' })
          .onConflictDoNothing();
        await tx
          .update(circleInvitations)
          .set({ status: 'accepted', respondedAt: new Date() })
          .where(eq(circleInvitations.id, invitationId));
      });
      return { status: 'accepted', circle: await buildCircleDetail(meId, invitation.circleId) };
    },

    async leaveCircle(meId: string, circleId: string): Promise<{ left: true }> {
      const role = await roleInCircle(circleId, meId);
      if (!role) throw new AppError(ERROR_CODES.NOT_FOUND, 'You are not a member of this circle.');
      if (role === 'owner') {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Owners can close the circle instead of leaving it.',
        );
      }
      await db
        .delete(circleMembers)
        .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, meId)));
      return { left: true };
    },

    async removeMember(meId: string, circleId: string, targetId: string): Promise<CircleDetail> {
      const myRole = await requireManager(circleId, meId);
      if (targetId === meId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Remove yourself by leaving the circle.');
      }
      const targetRole = await roleInCircle(circleId, targetId);
      if (!targetRole)
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found in this circle.');
      if (targetRole === 'owner') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'The circle owner cannot be removed.');
      }
      if (myRole === 'moderator' && targetRole === 'moderator') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Moderators cannot remove other moderators.');
      }
      await db
        .delete(circleMembers)
        .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, targetId)));
      await db
        .delete(circleJoinRequests)
        .where(
          and(
            eq(circleJoinRequests.circleId, circleId),
            eq(circleJoinRequests.userId, targetId),
            eq(circleJoinRequests.status, 'pending'),
          ),
        );
      return buildCircleDetail(meId, circleId);
    },

    async setMemberRole(
      meId: string,
      circleId: string,
      targetId: string,
      input: CircleRoleInput,
    ): Promise<CircleDetail> {
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      if (row.ownerId !== meId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the circle owner can change roles.');
      }
      if (targetId === meId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The owner role cannot be changed here.');
      }
      const targetRole = await roleInCircle(circleId, targetId);
      if (!targetRole)
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found in this circle.');
      await db
        .update(circleMembers)
        .set({ role: input.role })
        .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, targetId)));
      return buildCircleDetail(meId, circleId);
    },

    async linkToCircle(
      meId: string,
      circleId: string,
      input: CircleLinkInput,
    ): Promise<CircleDetail> {
      await requireManager(circleId, meId);
      const row = await loadCircleRow(meId, circleId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Circle not found.');
      if (input.roomId) {
        const [room] = await db
          .select({ id: rooms.id, ownerId: rooms.ownerId, hostId: rooms.hostId })
          .from(rooms)
          .where(eq(rooms.id, input.roomId))
          .limit(1);
        if (!room) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
        if (room.ownerId !== meId && room.hostId !== meId) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You can only link rooms you own or host.');
        }
        await db
          .update(rooms)
          .set({ circleId, updatedAt: new Date() })
          .where(eq(rooms.id, room.id));
      }
      if (input.eventId) {
        const [event] = await db
          .select({ id: events.id, createdById: events.createdById })
          .from(events)
          .where(eq(events.id, input.eventId))
          .limit(1);
        if (!event) throw new AppError(ERROR_CODES.NOT_FOUND, 'Event not found.');
        if (event.createdById !== meId) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You can only link events you created.');
        }
        await db
          .update(events)
          .set({ circleId, updatedAt: new Date() })
          .where(eq(events.id, event.id));
      }
      return buildCircleDetail(meId, circleId);
    },

    async listPosts(meId: string, circleId: string): Promise<CirclePostsResponse> {
      const row = await requireCircleRow(meId, circleId);
      if (!row.isMember) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Join this circle to see the discussion.');
      }
      const postRows = rowsOf<
        PersonRow & { postId: string; body: string; createdAt: Date | string }
      >(
        await db.execute(sql`
          select p.id as "postId", p.body, p.created_at as "createdAt",
                 u.id, u.username, pr.display_name as "displayName", pr.avatar_url as "avatarUrl",
                 pr.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
          from circle_posts p
          join users u on u.id = p.author_id
          join profiles pr on pr.user_id = u.id
          where p.circle_id = ${circleId}::uuid and p.deleted_at is null
            and ${blockedUserClause(meId, 'p.author_id')}
          order by p.created_at desc
          limit 50
        `),
      );
      const postIds = postRows.map((post) => post.postId);
      const replyRows = postIds.length
        ? rowsOf<
            PersonRow & { replyId: string; postId: string; body: string; createdAt: Date | string }
          >(
            await db.execute(sql`
              select r.id as "replyId", r.post_id as "postId", r.body, r.created_at as "createdAt",
                     u.id, u.username, pr.display_name as "displayName", pr.avatar_url as "avatarUrl",
                     pr.show_online_status as "showOnline", u.last_active_at as "lastActiveAt"
              from circle_post_replies r
              join users u on u.id = r.author_id
              join profiles pr on pr.user_id = u.id
              where r.post_id in (${sql.join(
                postIds.map((id) => sql`${id}::uuid`),
                sql`, `,
              )})
                and r.deleted_at is null
                and ${blockedUserClause(meId, 'r.author_id')}
              order by r.created_at asc
            `),
          )
        : [];
      const repliesByPost = new Map<string, CirclePostDto['replies']>();
      for (const reply of replyRows) {
        const list = repliesByPost.get(reply.postId) ?? [];
        list.push({
          id: reply.replyId,
          author: toPerson(reply),
          body: reply.body,
          createdAt: toIso(reply.createdAt),
        });
        repliesByPost.set(reply.postId, list);
      }
      const posts: CirclePostDto[] = postRows.map((post) => ({
        id: post.postId,
        author: toPerson(post),
        body: post.body,
        createdAt: toIso(post.createdAt),
        replies: repliesByPost.get(post.postId) ?? [],
      }));
      return { posts, nextCursor: null };
    },

    async createPost(
      meId: string,
      circleId: string,
      input: CirclePostInput,
    ): Promise<CirclePostDto> {
      const row = await requireCircleRow(meId, circleId);
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      if (!row.isMember) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Join this circle to post in it.');
      }
      const [created] = await db
        .insert(circlePosts)
        .values({ circleId, authorId: meId, body: input.body })
        .returning();
      if (!created) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Post could not be created.');
      const [author] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: profiles.displayName,
          avatarUrl: profiles.avatarUrl,
          showOnline: profiles.showOnlineStatus,
          lastActiveAt: users.lastActiveAt,
        })
        .from(users)
        .innerJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.id, meId))
        .limit(1);
      return {
        id: created.id,
        author: author ? toPerson(author) : null,
        body: created.body,
        createdAt: created.createdAt.toISOString(),
        replies: [],
      };
    },

    async deletePost(meId: string, circleId: string, postId: string): Promise<{ deleted: true }> {
      const [post] = await db
        .select({
          id: circlePosts.id,
          authorId: circlePosts.authorId,
          circleId: circlePosts.circleId,
          deletedAt: circlePosts.deletedAt,
        })
        .from(circlePosts)
        .where(eq(circlePosts.id, postId))
        .limit(1);
      if (!post || post.circleId !== circleId || post.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Post not found.');
      }
      if (post.authorId !== meId) await requireManager(circleId, meId);
      await db
        .update(circlePosts)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(eq(circlePosts.id, postId));
      return { deleted: true };
    },

    async createReply(
      meId: string,
      circleId: string,
      postId: string,
      input: CircleReplyInput,
    ): Promise<CirclePostDto['replies'][number]> {
      const row = await requireCircleRow(meId, circleId);
      if (row.status === 'closed') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This circle is closed.');
      }
      if (!row.isMember) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Join this circle to reply.');
      }
      const [post] = await db
        .select({
          id: circlePosts.id,
          circleId: circlePosts.circleId,
          deletedAt: circlePosts.deletedAt,
        })
        .from(circlePosts)
        .where(eq(circlePosts.id, postId))
        .limit(1);
      if (!post || post.circleId !== circleId || post.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Post not found.');
      }
      const [created] = await db
        .insert(circlePostReplies)
        .values({ postId, authorId: meId, body: input.body })
        .returning();
      if (!created) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Reply could not be created.');
      const [author] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: profiles.displayName,
          avatarUrl: profiles.avatarUrl,
          showOnline: profiles.showOnlineStatus,
          lastActiveAt: users.lastActiveAt,
        })
        .from(users)
        .innerJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.id, meId))
        .limit(1);
      return {
        id: created.id,
        author: author ? toPerson(author) : null,
        body: created.body,
        createdAt: created.createdAt.toISOString(),
      };
    },

    // --- Interest discovery ------------------------------------------------

    async discoverInterests(
      meId: string,
      query: { q?: string; limit: number },
    ): Promise<InterestDiscoveryResponse> {
      if (await social.isRestricted(meId, 'discovery')) return { interests: [] };
      const conditions = [sql`i.is_active = true`];
      if (query.q) {
        const pattern = `%${social.escapeLike(query.q.toLowerCase())}%`;
        conditions.push(
          sql`(i.slug ilike ${pattern} escape '\\' or lower(i.name) like ${pattern} escape '\\' or lower(i.description) like ${pattern} escape '\\' or lower(i.category) like ${pattern} escape '\\')`,
        );
      }
      const rows = rowsOf<InterestDiscoveryItem>(
        await db.execute(sql`
          select i.id, i.slug, i.name, i.description, i.category,
            (select count(distinct ui.user_id)::int
               from user_interests ui
               join users u on u.id = ui.user_id
               join profiles p on p.user_id = u.id
               join user_preferences up on up.user_id = u.id
               where ui.interest_id = i.id and u.status = 'active' and u.deleted_at is null
                 and p.discoverable = true and up.allow_discovery = true
                 and p.visibility in ('public', 'members')) as "memberCount",
            (select count(*)::int from rooms r
               where r.status in ('draft', 'scheduled', 'live') and r.visibility = 'public'
                 and i.slug = any(r.interests)) as "roomCount"
          from interests i
          where ${sql.join(conditions, sql` and `)}
          order by i.name asc
          limit ${query.limit}
        `),
      );
      return {
        interests: rows.map((row) => ({
          ...row,
          memberCount: Number(row.memberCount),
          roomCount: Number(row.roomCount),
        })),
      };
    },

    async getInterestDetail(meId: string, slug: string): Promise<InterestDetailResponse> {
      const items = await service.discoverInterests(meId, { limit: 60 });
      const interest = items.interests.find((item) => item.slug === slug);
      if (!interest) throw new AppError(ERROR_CODES.NOT_FOUND, 'Interest not found.');
      const [people, roomsList, circlesList] = await Promise.all([
        interestPeople(meId, slug),
        interestRooms(meId, slug),
        interestCircles(meId, slug),
      ]);
      return { interest, people, rooms: roomsList, circles: circlesList };
    },

    async suggestByInterests(meId: string): Promise<InterestSuggestionsResponse> {
      if (await social.isRestricted(meId, 'discovery')) {
        return { people: [], rooms: [], myInterests: [] };
      }
      const myRows = await db
        .select({ slug: interests.slug })
        .from(userInterests)
        .innerJoin(interests, eq(interests.id, userInterests.interestId))
        .where(and(eq(userInterests.userId, meId), eq(interests.isActive, true)));
      const mySlugs = myRows.map((row) => row.slug);
      if (mySlugs.length === 0) return { people: [], rooms: [], myInterests: [] };

      const peopleRows = rowsOf<PersonRow & { bio: string; sharedNames: string[] }>(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
                 p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt", p.bio,
                 array(
                   select i.name from user_interests ui2
                   join interests i on i.id = ui2.interest_id
                   where ui2.user_id = u.id and ui2.interest_id in (
                     select ui3.interest_id from user_interests ui3 where ui3.user_id = ${meId}::uuid
                   ) order by i.name
                 ) as "sharedNames"
          from users u
          join profiles p on p.user_id = u.id
          join user_preferences up on up.user_id = u.id
          join user_interests ui on ui.user_id = u.id
          join interests i on i.id = ui.interest_id
          where u.id <> ${meId}::uuid and u.status = 'active' and u.deleted_at is null
            and p.discoverable = true and up.allow_discovery = true
            and p.visibility in ('public', 'members')
            and i.slug = any(array[${sql.join(
              mySlugs.map((item) => sql`${item}`),
              sql`, `,
            )}]::text[])
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${meId}::uuid and b.blocked_id = u.id)
                 or (b.blocked_id = ${meId}::uuid and b.blocker_id = u.id)
            )
          group by u.id, p.display_name, p.avatar_url, p.show_online_status, u.last_active_at, p.bio
          order by cardinality(array(
                   select ui2.interest_id from user_interests ui2
                   where ui2.user_id = u.id and ui2.interest_id in (
                     select ui3.interest_id from user_interests ui3 where ui3.user_id = ${meId}::uuid
                   )
                 )) desc, u.last_active_at desc nulls last
          limit 8
        `),
      );
      const people: InterestPerson[] = peopleRows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.displayName,
        avatarUrl: row.avatarUrl,
        bio: row.bio,
        onlineStatus: toPerson(row).onlineStatus,
        sharedInterests: row.sharedNames ?? [],
      }));
      const roomsList = await interestRooms(meId, null, mySlugs);
      return { people, rooms: roomsList, myInterests: mySlugs };
    },

    // --- Prompt decks and conversation preferences -------------------------

    async getPromptDecks(meId: string, query: PromptDecksQuery): Promise<PromptDecksResponse> {
      const prefs = await service.getConversationPreferences(meId);
      const deckRows = await db
        .select()
        .from(promptDecks)
        .where(eq(promptDecks.isActive, true))
        .orderBy(promptDecks.slug);
      const filteredDecks = query.deck
        ? deckRows.filter((deck) => deck.slug === query.deck)
        : deckRows;
      const decks: PromptDeckDto[] = [];
      for (const deck of filteredDecks) {
        const promptRows = await db
          .select()
          .from(prompts)
          .where(eq(prompts.deckId, deck.id))
          .orderBy(prompts.position);
        let items: PromptDto[] = promptRows.map((row) => ({
          id: row.id,
          text: row.text,
          depth: row.depth,
          position: row.position,
        }));
        if (prefs.enabled) {
          const maxDepth = DEPTH_ORDER[prefs.depth];
          items = items.filter((item) => DEPTH_ORDER[item.depth] <= maxDepth);
        }
        decks.push({
          id: deck.id,
          slug: deck.slug,
          title: deck.title,
          description: deck.description,
          prompts: items,
        });
      }
      return { decks };
    },

    async getDailyPrompt(now = new Date()): Promise<DailyPromptResponse> {
      const [deck] = await db
        .select()
        .from(promptDecks)
        .where(eq(promptDecks.slug, 'daily-discovery'))
        .limit(1);
      if (!deck) throw new AppError(ERROR_CODES.NOT_FOUND, 'Daily prompt deck is not configured.');
      const promptRows = await db
        .select()
        .from(prompts)
        .where(eq(prompts.deckId, deck.id))
        .orderBy(prompts.position);
      if (promptRows.length === 0) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Daily prompt deck is empty.');
      }
      const day = Math.floor(now.getTime() / DAY_MS);
      const row = promptRows[day % promptRows.length]!;
      return {
        date: now.toISOString().slice(0, 10),
        deckTitle: deck.title,
        prompt: { id: row.id, text: row.text, depth: row.depth, position: row.position },
      };
    },

    async getConversationPreferences(meId: string): Promise<ConversationPreferencesDto> {
      const [row] = await db
        .select()
        .from(conversationPreferences)
        .where(eq(conversationPreferences.userId, meId))
        .limit(1);
      if (!row) return { enabled: false, topics: [], depth: 'medium' };
      return { enabled: row.enabled, topics: row.topics, depth: row.depth };
    },

    async updateConversationPreferences(
      meId: string,
      input: ConversationPreferencesInput,
    ): Promise<ConversationPreferencesDto> {
      const topics = [...new Set(input.topics)];
      if (topics.length > 0) {
        const found = await db
          .select({ slug: interests.slug })
          .from(interests)
          .where(
            and(
              eq(interests.isActive, true),
              sql`${interests.slug} = any(array[${sql.join(
                topics.map((item) => sql`${item}`),
                sql`, `,
              )}]::text[])`,
            ),
          );
        if (found.length !== topics.length) {
          throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
            { path: 'topics', message: 'Choose topics from the interest list' },
          ]);
        }
      }
      await db
        .insert(conversationPreferences)
        .values({
          userId: meId,
          enabled: input.enabled,
          topics,
          depth: input.depth,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: conversationPreferences.userId,
          set: { enabled: input.enabled, topics, depth: input.depth, updatedAt: new Date() },
        });
      return { enabled: input.enabled, topics, depth: input.depth };
    },

    // --- Community activities ----------------------------------------------

    async listActivities(
      meId: string,
      query: { kind?: string },
    ): Promise<CommunityActivityListResponse> {
      const conditions = [sql`a.is_active = true`];
      if (query.kind) conditions.push(sql`a.kind::text = ${query.kind}`);
      const rows = rowsOf<{
        id: string;
        slug: string;
        title: string;
        description: string;
        kind: CommunityActivityDto['kind'];
        interestSlug: string | null;
        languageCode: string | null;
        ctaPath: string;
        favorited: boolean;
        favoriteCount: number;
      }>(
        await db.execute(sql`
          select a.id, a.slug, a.title, a.description, a.kind::text as kind,
                 a.interest_slug as "interestSlug", a.language_code as "languageCode",
                 a.cta_path as "ctaPath",
                 exists(select 1 from activity_favorites f
                   where f.activity_id = a.id and f.user_id = ${meId}::uuid) as favorited,
                 (select count(*)::int from activity_favorites f where f.activity_id = a.id) as "favoriteCount"
          from community_activities a
          where ${sql.join(conditions, sql` and `)}
          order by a.slug asc
        `),
      );
      return {
        activities: rows.map((row) => ({
          ...row,
          favorited: Boolean(row.favorited),
          favoriteCount: Number(row.favoriteCount),
        })),
      };
    },

    async getDailyActivity(meId: string, now = new Date()): Promise<DailyActivityResponse> {
      const list = await service.listActivities(meId, {});
      if (list.activities.length === 0) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'No community activities are configured.');
      }
      const day = Math.floor(now.getTime() / DAY_MS);
      return {
        date: now.toISOString().slice(0, 10),
        activity: list.activities[day % list.activities.length]!,
      };
    },

    async setActivityFavorite(
      meId: string,
      activityId: string,
      favorited: boolean,
    ): Promise<{ favorited: boolean }> {
      const [activity] = await db
        .select({ id: communityActivities.id })
        .from(communityActivities)
        .where(and(eq(communityActivities.id, activityId), eq(communityActivities.isActive, true)))
        .limit(1);
      if (!activity) throw new AppError(ERROR_CODES.NOT_FOUND, 'Activity not found.');
      if (favorited) {
        await db
          .insert(activityFavorites)
          .values({ userId: meId, activityId })
          .onConflictDoNothing();
      } else {
        await db
          .delete(activityFavorites)
          .where(
            and(eq(activityFavorites.userId, meId), eq(activityFavorites.activityId, activityId)),
          );
      }
      return { favorited };
    },

    async getLanguageExchange(meId: string): Promise<LanguageExchangePreferenceDto> {
      const [row] = await db
        .select()
        .from(languageExchangePreferences)
        .where(eq(languageExchangePreferences.userId, meId))
        .limit(1);
      if (!row) return { enabled: false, nativeLanguage: null, learningLanguage: null };
      return {
        enabled: row.enabled,
        nativeLanguage: row.nativeLanguage,
        learningLanguage: row.learningLanguage,
      };
    },

    async updateLanguageExchange(
      meId: string,
      input: LanguageExchangePreferenceInput,
    ): Promise<LanguageExchangePreferenceDto> {
      const learning = input.learningLanguage ?? null;
      await db
        .insert(languageExchangePreferences)
        .values({
          userId: meId,
          enabled: input.enabled,
          nativeLanguage: input.nativeLanguage,
          learningLanguage: learning,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: languageExchangePreferences.userId,
          set: {
            enabled: input.enabled,
            nativeLanguage: input.nativeLanguage,
            learningLanguage: learning,
            updatedAt: new Date(),
          },
        });
      return {
        enabled: input.enabled,
        nativeLanguage: input.nativeLanguage,
        learningLanguage: learning,
      };
    },

    // --- Advanced matching preference --------------------------------------

    async getAdvancedMatching(meId: string): Promise<AdvancedMatchingPreferenceDto> {
      const [row] = await db
        .select({ enabled: matchmakingPreferences.advancedMatchingEnabled })
        .from(matchmakingPreferences)
        .where(eq(matchmakingPreferences.userId, meId))
        .limit(1);
      return {
        enabled: row?.enabled ?? false,
        weights: { ...ADVANCED_MATCH_WEIGHTS },
        fifoWindow: ADVANCED_FIFO_WINDOW,
        reputationScoreCap: REPUTATION_SCORE_CAP,
        note: 'Advanced matching only applies when both you and the other member opt in. It reorders only the 10 longest-waiting compatible candidates, so FIFO fairness, recently-met avoidance and blocks still apply.',
      };
    },

    async setAdvancedMatching(
      meId: string,
      input: AdvancedMatchingPreferenceInput,
    ): Promise<AdvancedMatchingPreferenceDto> {
      if (await social.isRestricted(meId, 'matchmaking')) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Your account cannot change matchmaking right now.',
        );
      }
      await db
        .insert(matchmakingPreferences)
        .values({ userId: meId, advancedMatchingEnabled: input.enabled, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: matchmakingPreferences.userId,
          set: { advancedMatchingEnabled: input.enabled, updatedAt: new Date() },
        });
      return service.getAdvancedMatching(meId);
    },
  };

  async function interestPeople(meId: string, slug: string): Promise<InterestPerson[]> {
    if (await social.isRestricted(meId, 'discovery')) return [];
    const rows = rowsOf<PersonRow & { bio: string; sharedNames: string[] | null }>(
      await db.execute(sql`
        select u.id, u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl",
               p.show_online_status as "showOnline", u.last_active_at as "lastActiveAt", p.bio,
               array(
                 select i2.name from user_interests ui2
                 join interests i2 on i2.id = ui2.interest_id
                 where ui2.user_id = u.id and ui2.interest_id in (
                   select ui3.interest_id from user_interests ui3 where ui3.user_id = ${meId}::uuid
                 ) order by i2.name
               ) as "sharedNames"
        from users u
        join profiles p on p.user_id = u.id
        join user_preferences up on up.user_id = u.id
        join user_interests ui on ui.user_id = u.id
        join interests i on i.id = ui.interest_id
        where i.slug = ${slug} and i.is_active = true
          and u.id <> ${meId}::uuid and u.status = 'active' and u.deleted_at is null
          and p.discoverable = true and up.allow_discovery = true
          and p.visibility in ('public', 'members')
          and not exists (
            select 1 from blocks b
            where (b.blocker_id = ${meId}::uuid and b.blocked_id = u.id)
               or (b.blocked_id = ${meId}::uuid and b.blocker_id = u.id)
          )
        order by u.last_active_at desc nulls last
        limit 24
      `),
    );
    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      bio: row.bio,
      onlineStatus: toPerson(row).onlineStatus,
      sharedInterests: row.sharedNames ?? [],
    }));
  }

  async function interestRooms(
    meId: string,
    slug: string | null,
    mySlugs: string[] = [],
  ): Promise<InterestRoom[]> {
    if (await social.isRestricted(meId, 'discovery')) return [];
    if (!slug && mySlugs.length === 0) return [];
    const conditions = [
      sql`r.status in ('draft', 'scheduled', 'live')`,
      sql`r.visibility = 'public'`,
      sql`not exists (
        select 1 from blocks b
        where (b.blocker_id = ${meId}::uuid and b.blocked_id in (r.owner_id, r.host_id))
           or (b.blocked_id = ${meId}::uuid and b.blocker_id in (r.owner_id, r.host_id))
      )`,
    ];
    if (slug) conditions.push(sql`${slug} = any(r.interests)`);
    const matchSlugs = slug ? [slug] : mySlugs;
    conditions.push(
      sql`r.interests && array[${sql.join(
        matchSlugs.map((item) => sql`${item}`),
        sql`, `,
      )}]::text[]`,
    );
    const rows = rowsOf<{
      id: string;
      name: string;
      description: string;
      category: string | null;
      interests: string[];
      visibility: string;
      status: string;
      memberCount: number;
    }>(
      await db.execute(sql`
        select r.id, r.name, r.description, r.category, r.interests,
               r.visibility::text as visibility, r.status::text as status,
               (select count(*)::int from room_memberships rm
                 where rm.room_id = r.id and rm.status = 'joined') as "memberCount"
        from rooms r
        where ${sql.join(conditions, sql` and `)}
        order by (select count(*) from unnest(r.interests) item
          where item = any(array[${sql.join(
            matchSlugs.map((item) => sql`${item}`),
            sql`, `,
          )}]::text[])) desc,
        r.created_at desc
        limit 12
      `),
    );
    return rows.map((row) => ({ ...row, memberCount: Number(row.memberCount) }));
  }

  async function interestCircles(meId: string, slug: string): Promise<CircleSummary[]> {
    const rows = rowsOf<CircleRow>(
      await db.execute(sql`
        ${circleSelect(meId)}
        where c.status = 'active' and c.discoverable = true and ${slug} = any(c.tags)
          and ${blockedOwnerClause(meId)}
        order by c.created_at desc limit 8
      `),
    );
    return rows.map(mapCircle);
  }

  return Object.assign(service, {
    peopleForInterest: interestPeople,
    roomsForInterest: interestRooms,
    circlesForInterest: interestCircles,
  });
}

export type AdvancedService = ReturnType<typeof createAdvancedService>;

// Re-exported so the matching preference UI can show the exact documented rules.
export const ADVANCED_MATCHING_RULES = {
  ...ADVANCED_MATCH_WEIGHTS,
  fifoWindow: ADVANCED_FIFO_WINDOW,
  reputationScoreCap: REPUTATION_SCORE_CAP,
  reputationRules: REPUTATION_RULES,
};
