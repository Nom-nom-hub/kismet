import { createHash, randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  ROOM_LIMITS,
  type EventSummary,
  type IncomingRoomInvite,
  type LiveKitTokenResponse,
  type PersonSummary,
  type RoomDetail,
  type RoomInviteDto,
  type RoomInvitePreview,
  type RoomJoinPolicy,
  type RoomJoinRequestDto,
  type RoomListResponse,
  type RoomMemberDto,
  type RoomMessageDto,
  type RoomMessagesResponse,
  type RoomModerationAction,
  type RoomRole,
  type RoomSummary,
  type RoomVisibility,
} from '@kismet/shared';
import { ROOM_SERVER_EVENTS } from '@kismet/realtime';
import {
  conversations,
  events as eventsTable,
  messages,
  roomBans,
  roomInvitations,
  roomJoinRequests,
  roomMemberships,
  rooms,
  type Database,
} from '@kismet/database';
import type {
  CreateRoomInput,
  CreateRoomInviteInput,
  RoomBanSchemaInput,
  RoomJoinRequestInput,
  RoomListQuery,
  RoomMessageInput,
  RoomModerationInput,
  UpdateRoomInput,
} from './rooms-types.js';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import type { RealtimeBus } from '../realtime-bus.js';
import type { NotificationService } from './notification-service.js';
import type { SocialService } from './social-service.js';
import type { LiveKitAdapter } from './livekit.js';
import {
  decodeCursor,
  encodeCursor,
  mapEventRow,
  rowsOf,
  toIso,
  toIsoOrNull,
  type EventRow,
} from './room-events-mappers.js';

type Executor = Pick<Database, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

interface RawRoom {
  id: string;
  ownerId: string | null;
  hostId: string | null;
  name: string;
  slug: string;
  description: string;
  category: string | null;
  language: string | null;
  tags: string[];
  interests: string[];
  visibility: RoomVisibility;
  kind: string;
  status: string;
  joinPolicy: RoomJoinPolicy;
  isLocked: boolean;
  capacity: number;
  isTemporary: boolean;
  scheduledStartAt: Date | null;
  scheduledEndAt: Date | null;
  startedAt: Date | null;
  endedAt: Date | null;
  expiresAt: Date | null;
  sfuRoomName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface MembershipRow {
  roomId: string;
  userId: string;
  role: RoomRole;
  status: string;
  invitedById: string | null;
  joinedAt: Date | null;
  leftAt: Date | null;
}

export interface RoomsServiceDeps {
  ctx: AppContext;
  hub: RealtimeBus;
  social: SocialService;
  notifications: NotificationService;
  livekit: LiveKitAdapter;
  limits?: {
    inviteCreationsPerHour?: number;
    chatSendsPerWindow?: number;
    chatWindowMs?: number;
  };
}

function normalizeRawRoom(row: Record<string, unknown>): RawRoom {
  const pick = (camel: string, snake: string) =>
    row[camel] !== undefined ? row[camel] : row[snake];
  return {
    id: String(pick('id', 'id')),
    ownerId: (pick('ownerId', 'owner_id') as string | null) ?? null,
    hostId: (pick('hostId', 'host_id') as string | null) ?? null,
    name: String(pick('name', 'name')),
    slug: String(pick('slug', 'slug')),
    description: String(pick('description', 'description') ?? ''),
    category: (pick('category', 'category') as string | null) ?? null,
    language: (pick('language', 'language') as string | null) ?? null,
    tags: (pick('tags', 'tags') as string[] | null) ?? [],
    interests: (pick('interests', 'interests') as string[] | null) ?? [],
    visibility: pick('visibility', 'visibility') as RoomVisibility,
    kind: String(pick('kind', 'kind')),
    status: String(pick('status', 'status')),
    joinPolicy: pick('joinPolicy', 'join_policy') as RoomJoinPolicy,
    isLocked: Boolean(pick('isLocked', 'is_locked')),
    capacity: Number(pick('capacity', 'capacity')),
    isTemporary: Boolean(pick('isTemporary', 'is_temporary')),
    scheduledStartAt: toDateOrNull(pick('scheduledStartAt', 'scheduled_start_at')),
    scheduledEndAt: toDateOrNull(pick('scheduledEndAt', 'scheduled_end_at')),
    startedAt: toDateOrNull(pick('startedAt', 'started_at')),
    endedAt: toDateOrNull(pick('endedAt', 'ended_at')),
    expiresAt: toDateOrNull(pick('expiresAt', 'expires_at')),
    sfuRoomName: (pick('sfuRoomName', 'sfu_room_name') as string | null) ?? null,
    createdAt: toDateOrNull(pick('createdAt', 'created_at')) ?? new Date(),
    updatedAt: toDateOrNull(pick('updatedAt', 'updated_at')) ?? new Date(),
  };
}

function toDateOrNull(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value : new Date(String(value));
}

const ACTIVE_STATUSES = ['draft', 'scheduled', 'live'];

function isPrivileged(role: RoomRole | null | undefined): boolean {
  return role === 'host' || role === 'co_host' || role === 'moderator';
}

function isManager(role: RoomRole | null | undefined): boolean {
  return role === 'host' || role === 'co_host';
}

function slugifyRoom(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  const suffix = randomBytes(3).toString('hex');
  return `${base || 'room'}-${suffix}`.slice(0, 80);
}

function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function publicPerson(person: PersonSummary & { status?: string }): PersonSummary {
  return {
    id: person.id,
    username: person.username,
    displayName: person.displayName,
    avatarUrl: person.avatarUrl,
    onlineStatus: person.onlineStatus ?? null,
  };
}

function eventSelect(meId: string | null) {
  return sql`
    select e.id, e.title, e.description, e.room_id as "roomId", e.created_by_id as "createdById",
           e.starts_at as "startsAt", e.ends_at as "endsAt", e.timezone, e.visibility, e.status,
           e.capacity, e.cancelled_at as "cancelledAt", e.created_at as "createdAt",
           r.name as "roomName", r.visibility as "roomVisibility",
           u.username as "hostUsername", p.display_name as "hostDisplayName", p.avatar_url as "hostAvatarUrl",
           (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'going') as "goingCount",
           (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'interested') as "interestedCount",
           (select er.status from event_rsvps er where er.event_id = e.id and er.user_id = ${meId}::uuid) as "myRsvp",
           exists(
             select 1 from room_memberships rmm
             where rmm.room_id = e.room_id and rmm.user_id = ${meId}::uuid
               and rmm.status = 'joined' and rmm.role in ('host', 'co_host', 'moderator')
           ) as "isRoomManager"
    from events e
    left join rooms r on r.id = e.room_id
    left join users u on u.id = e.created_by_id
    left join profiles p on p.user_id = u.id
  `;
}

export function createRoomsService(deps: RoomsServiceDeps) {
  const { ctx, hub, social, notifications, livekit } = deps;
  const { db } = ctx;
  const inviteLimit = deps.limits?.inviteCreationsPerHour ?? ROOM_LIMITS.inviteCreationsPerHour;
  const chatSendLimit = deps.limits?.chatSendsPerWindow ?? ROOM_LIMITS.roomChatSendPer10s;
  const chatWindowMs = deps.limits?.chatWindowMs ?? 10_000;
  const inviteBuckets = new Map<string, number[]>();
  const chatBuckets = new Map<string, number[]>();

  function allowInvite(userId: string): boolean {
    const now = Date.now();
    const stamps = (inviteBuckets.get(userId) ?? []).filter((t) => t > now - 3_600_000);
    if (stamps.length >= inviteLimit) {
      inviteBuckets.set(userId, stamps);
      return false;
    }
    stamps.push(now);
    inviteBuckets.set(userId, stamps);
    return true;
  }

  function allowChatSend(userId: string): boolean {
    const now = Date.now();
    const stamps = (chatBuckets.get(userId) ?? []).filter((t) => t > now - chatWindowMs);
    if (stamps.length >= chatSendLimit) {
      chatBuckets.set(userId, stamps);
      return false;
    }
    stamps.push(now);
    chatBuckets.set(userId, stamps);
    return true;
  }

  function personCache() {
    const cache = new Map<string, PersonSummary | null>();
    return async (userId: string | null | undefined): Promise<PersonSummary | null> => {
      if (!userId) return null;
      if (cache.has(userId)) return cache.get(userId) ?? null;
      const person = await social
        .loadPerson(userId)
        .then(publicPerson)
        .catch(() => null);
      cache.set(userId, person);
      return person;
    };
  }

  async function loadRoom(roomId: string, executor: Executor = db): Promise<RawRoom> {
    const [row] = await executor.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
    return row as RawRoom;
  }

  function isActive(room: RawRoom): boolean {
    if (!ACTIVE_STATUSES.includes(room.status)) return false;
    if (room.expiresAt && new Date(room.expiresAt).getTime() <= Date.now()) return false;
    return true;
  }

  async function membershipOf(roomId: string, userId: string, executor: Executor = db) {
    const [row] = await executor
      .select()
      .from(roomMemberships)
      .where(and(eq(roomMemberships.roomId, roomId), eq(roomMemberships.userId, userId)))
      .limit(1);
    return (row as MembershipRow | undefined) ?? null;
  }

  async function activeBan(roomId: string, userId: string, executor: Executor = db) {
    const rows = await executor.execute(sql`
      select 1 from room_bans
      where room_id = ${roomId}::uuid and user_id = ${userId}::uuid
        and (expires_at is null or expires_at > now())
      limit 1
    `);
    return rowsOf(rows).length > 0;
  }

  async function blockedWithStakeholders(userId: string, room: RawRoom): Promise<boolean> {
    const stakeholders = new Set<string>();
    if (room.ownerId) stakeholders.add(room.ownerId);
    if (room.hostId) stakeholders.add(room.hostId);
    for (const other of stakeholders) {
      if (other === userId) continue;
      if (await social.isBlockedEitherWay(userId, other)) return true;
    }
    return false;
  }

  async function memberCount(roomId: string, executor: Executor = db): Promise<number> {
    const rows = rowsOf<{ count: number }>(
      await executor.execute(sql`
        select count(*)::int as count from room_memberships
        where room_id = ${roomId}::uuid and status = 'joined'
      `),
    );
    return Number(rows[0]?.count ?? 0);
  }

  async function loadUpcomingEventForRoom(
    meId: string | null,
    roomId: string,
    includeNonPublic: boolean,
  ): Promise<EventSummary | null> {
    const rows = rowsOf<EventRow>(
      await db.execute(sql`
        ${eventSelect(meId)}
        where e.room_id = ${roomId}::uuid and e.status = 'scheduled' and e.ends_at > now()
        ${includeNonPublic ? sql`` : sql`and e.visibility = 'public'`}
        order by e.starts_at asc limit 1
      `),
    );
    return rows[0] ? mapEventRow(rows[0], meId) : null;
  }

  async function loadUpcomingEventsForRooms(
    meId: string | null,
    roomIds: string[],
    includeNonPublic: boolean,
  ): Promise<Map<string, EventSummary>> {
    const map = new Map<string, EventSummary>();
    if (roomIds.length === 0) return map;
    const ids = sql.join(
      roomIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    );
    const rows = rowsOf<EventRow>(
      await db.execute(sql`
        ${eventSelect(meId)}
        where e.room_id in (${ids}) and e.status = 'scheduled' and e.ends_at > now()
        ${includeNonPublic ? sql`` : sql`and e.visibility = 'public'`}
        order by e.starts_at asc
      `),
    );
    for (const row of rows) {
      if (row.roomId && !map.has(row.roomId)) map.set(row.roomId, mapEventRow(row, meId));
    }
    return map;
  }

  async function toRoomSummary(
    _meId: string,
    room: RawRoom,
    extras: {
      count: number;
      membership: MembershipRow | null;
      pendingRequest: boolean;
      upcomingEvent: EventSummary | null;
      getPerson: (id: string | null | undefined) => Promise<PersonSummary | null>;
    },
  ): Promise<RoomSummary> {
    return {
      id: room.id,
      name: room.name,
      slug: room.slug,
      description: room.description,
      category: room.category,
      language: room.language,
      tags: room.tags ?? [],
      interests: room.interests ?? [],
      visibility: room.visibility,
      joinPolicy: room.joinPolicy,
      kind: room.kind,
      status: room.status,
      isTemporary: room.isTemporary,
      isLocked: room.isLocked,
      capacity: room.capacity,
      memberCount: extras.count,
      owner: await extras.getPerson(room.ownerId),
      host: await extras.getPerson(room.hostId),
      scheduledStartAt: toIsoOrNull(room.scheduledStartAt),
      scheduledEndAt: toIsoOrNull(room.scheduledEndAt),
      expiresAt: toIsoOrNull(room.expiresAt),
      createdAt: toIso(room.createdAt),
      isMember: extras.membership?.status === 'joined',
      myRole: extras.membership?.status === 'joined' ? extras.membership.role : null,
      hasPendingRequest: extras.pendingRequest,
      upcomingEvent: extras.upcomingEvent,
    };
  }

  async function assertRoomActive(room: RawRoom, message = 'This room has ended.'): Promise<void> {
    if (!isActive(room)) throw new AppError(ERROR_CODES.CONFLICT, message);
  }

  async function requireMembership(roomId: string, meId: string, executor: Executor = db) {
    const membership = await membershipOf(roomId, meId, executor);
    if (!membership || membership.status !== 'joined') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'You are not a member of this room.');
    }
    return membership;
  }

  async function requirePrivileged(roomId: string, meId: string, executor: Executor = db) {
    const membership = await membershipOf(roomId, meId, executor);
    if (!membership || membership.status !== 'joined' || !isPrivileged(membership.role)) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Only room hosts and moderators can do that.');
    }
    return membership;
  }

  function assertTargetManageable(actorRole: RoomRole, targetRole: RoomRole): void {
    if (targetRole === 'host') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'The room host cannot be removed or banned.');
    }
    if (actorRole === 'host') return;
    if (actorRole === 'co_host') {
      if (targetRole === 'co_host') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the host can manage a co-host.');
      }
      return;
    }
    if (actorRole === 'moderator' && targetRole !== 'participant') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Moderators can only manage participants.');
    }
  }

  async function upsertJoined(
    executor: Executor,
    roomId: string,
    userId: string,
    invitedById: string | null = null,
  ): Promise<void> {
    const existing = await membershipOf(roomId, userId, executor);
    const now = new Date();
    if (existing) {
      await executor
        .update(roomMemberships)
        .set({
          role: 'participant',
          status: 'joined',
          joinedAt: now,
          leftAt: null,
          ...(invitedById ? { invitedById } : {}),
        })
        .where(and(eq(roomMemberships.roomId, roomId), eq(roomMemberships.userId, userId)));
    } else {
      await executor.insert(roomMemberships).values({
        roomId,
        userId,
        role: 'participant',
        status: 'joined',
        joinedAt: now,
        invitedById,
      });
    }
  }

  async function buildDetail(meId: string, roomId: string): Promise<RoomDetail> {
    const room = await loadRoom(roomId);
    const membership = await membershipOf(roomId, meId);
    const isMember = membership?.status === 'joined';
    const privileged = isMember && isPrivileged(membership?.role);
    const active = isActive(room);
    if (!active && !isMember) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
    if (!isMember) {
      if (room.visibility !== 'public') {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
      }
      if (await blockedWithStakeholders(meId, room)) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
      }
    }
    const getPerson = personCache();
    const [count, pendingRows, memberRows] = await Promise.all([
      memberCount(roomId),
      db
        .select({
          id: roomJoinRequests.id,
          userId: roomJoinRequests.userId,
          message: roomJoinRequests.message,
          createdAt: roomJoinRequests.createdAt,
        })
        .from(roomJoinRequests)
        .where(and(eq(roomJoinRequests.roomId, roomId), eq(roomJoinRequests.status, 'pending')))
        .orderBy(roomJoinRequests.createdAt),
      db.execute(sql`
        select m.user_id as "userId", m.role, m.joined_at as "joinedAt",
               u.username, p.display_name as "displayName", p.avatar_url as "avatarUrl"
        from room_memberships m
        join users u on u.id = m.user_id
        join profiles p on p.user_id = u.id
        where m.room_id = ${roomId}::uuid and m.status = 'joined'
        order by case m.role when 'host' then 0 when 'co_host' then 1 when 'moderator' then 2 else 3 end,
                 m.joined_at asc nulls last
      `),
    ]);
    const members: RoomMemberDto[] = rowsOf<{
      userId: string;
      role: RoomRole;
      joinedAt: Date | null;
      username: string;
      displayName: string;
      avatarUrl: string | null;
    }>(memberRows).map((row) => ({
      userId: row.userId,
      username: row.username,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      role: row.role,
      joinedAt: toIsoOrNull(row.joinedAt),
    }));
    const pendingRequests: RoomJoinRequestDto[] = [];
    if (privileged && active) {
      for (const row of pendingRows) {
        pendingRequests.push({
          id: row.id,
          roomId,
          user: await getPerson(row.userId),
          message: row.message,
          status: 'pending',
          createdAt: toIso(row.createdAt),
        });
      }
    }
    let bannedUserIds: string[] = [];
    if (privileged && active) {
      bannedUserIds = rowsOf<{ userId: string }>(
        await db.execute(sql`
          select user_id as "userId" from room_bans
          where room_id = ${roomId}::uuid and (expires_at is null or expires_at > now())
        `),
      ).map((r) => r.userId);
    }
    const pendingRequest = Boolean(
      (
        await db
          .select({ id: roomJoinRequests.id })
          .from(roomJoinRequests)
          .where(
            and(
              eq(roomJoinRequests.roomId, roomId),
              eq(roomJoinRequests.userId, meId),
              eq(roomJoinRequests.status, 'pending'),
            ),
          )
          .limit(1)
      )[0],
    );
    const upcomingEvent = await loadUpcomingEventForRoom(meId, roomId, isMember);
    const summary = await toRoomSummary(meId, room, {
      count,
      membership,
      pendingRequest,
      upcomingEvent,
      getPerson,
    });
    return {
      ...summary,
      members: active || isMember ? members : [],
      pendingRequests,
      bannedUserIds,
      groupVideo: livekit.getPublicConfig(),
      serverTime: new Date().toISOString(),
    };
  }

  function emitMemberJoined(roomId: string, user: PersonSummary | null, userId: string): void {
    const at = new Date().toISOString();
    hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.memberJoined, { roomId, user, userId, at });
    hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.updated, { roomId, at });
  }

  function emitMemberLeft(
    roomId: string,
    user: PersonSummary | null,
    userId: string,
    reason: string,
  ): void {
    const at = new Date().toISOString();
    hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.memberLeft, { roomId, user, userId, reason, at });
    hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.updated, { roomId, at });
  }

  function emitAction(
    roomId: string,
    action: RoomModerationAction | 'kick' | 'ban' | 'unban' | 'promote' | 'demote',
    actorId: string,
    extra: { targetUserId?: string; message?: string } = {},
  ): void {
    const payload = {
      roomId,
      action,
      actorId,
      ...extra,
      at: new Date().toISOString(),
    };
    hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.action, payload);
    if (extra.targetUserId && extra.targetUserId !== actorId && action === 'mute_request') {
      hub.emitToUser(extra.targetUserId, ROOM_SERVER_EVENTS.action, payload);
    }
  }

  async function removeMember(
    meId: string,
    roomId: string,
    targetUserId: string,
    reason: string | undefined,
    mode: 'kick' | 'ban',
  ): Promise<void> {
    const actorMembership = await requirePrivileged(roomId, meId);
    if (targetUserId === meId) {
      throw new AppError(ERROR_CODES.CONFLICT, 'You cannot remove yourself.');
    }
    const room = await loadRoom(roomId);
    await assertRoomActive(room);
    const targetMembership = await membershipOf(roomId, targetUserId);
    const isHostTarget =
      room.ownerId === targetUserId ||
      room.hostId === targetUserId ||
      targetMembership?.role === 'host';
    if (mode === 'kick' && (!targetMembership || targetMembership.status !== 'joined')) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'That member is not in this room.');
    }
    const targetRole: RoomRole = isHostTarget
      ? 'host'
      : targetMembership?.status === 'joined'
        ? targetMembership.role
        : 'participant';
    assertTargetManageable(actorMembership.role, targetRole);
    const now = new Date();
    if (mode === 'ban') {
      await db
        .insert(roomBans)
        .values({ roomId, userId: targetUserId, bannedById: meId, reason: reason ?? null })
        .onConflictDoUpdate({
          target: [roomBans.roomId, roomBans.userId],
          set: { bannedById: meId, reason: reason ?? null, createdAt: now, expiresAt: null },
        });
    }
    if (targetMembership) {
      await db
        .update(roomMemberships)
        .set({ status: 'kicked', role: 'participant', leftAt: now })
        .where(and(eq(roomMemberships.roomId, roomId), eq(roomMemberships.userId, targetUserId)));
    }
    const target = await personCache()(targetUserId);
    emitMemberLeft(roomId, target, targetUserId, mode === 'ban' ? 'banned' : 'kicked');
    emitAction(roomId, mode, meId, { targetUserId, ...(reason ? { message: reason } : {}) });
    if (room.sfuRoomName) {
      await livekit.removeParticipant(room.sfuRoomName, targetUserId);
    }
  }

  async function acceptInviteRow(meId: string, inviteId: string) {
    const accepted = await db.transaction(async (tx) => {
      const invRows = rowsOf<{
        id: string;
        roomId: string;
        inviterId: string | null;
        inviteeId: string | null;
        tokenHash: string | null;
        status: string;
        expiresAt: Date;
        maxUses: number | null;
        useCount: number;
      }>(
        await tx.execute(sql`
          select id, room_id as "roomId", inviter_id as "inviterId", invitee_id as "inviteeId",
                 token_hash as "tokenHash", status, expires_at as "expiresAt",
                 max_uses as "maxUses", use_count as "useCount"
          from room_invitations where id = ${inviteId}::uuid for update
        `),
      );
      const invite = invRows[0];
      if (!invite) throw new AppError(ERROR_CODES.NOT_FOUND, 'Invite not found.');
      if (invite.inviteeId !== meId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This invite belongs to someone else.');
      }
      if (invite.status === 'revoked') {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This invite has been revoked.');
      }
      if (invite.status !== 'pending') {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This invite is no longer valid.');
      }
      if (new Date(invite.expiresAt).getTime() <= Date.now()) {
        await tx
          .update(roomInvitations)
          .set({ status: 'expired' })
          .where(eq(roomInvitations.id, invite.id));
        throw new AppError(ERROR_CODES.TOKEN_EXPIRED, 'This invite has expired.');
      }
      const roomRows = rowsOf<Record<string, unknown>>(
        await tx.execute(sql`select * from rooms where id = ${invite.roomId}::uuid for update`),
      );
      const room = roomRows[0] ? normalizeRawRoom(roomRows[0]) : undefined;
      if (!room) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
      if (!isActive(room)) throw new AppError(ERROR_CODES.CONFLICT, 'This room has ended.');
      const existing = await membershipOf(invite.roomId, meId, tx);
      if (existing?.status === 'joined') {
        await tx
          .update(roomInvitations)
          .set({ status: 'accepted', respondedAt: new Date() })
          .where(eq(roomInvitations.id, invite.id));
        return { roomId: invite.roomId, alreadyMember: true };
      }
      if (room.isLocked) throw new AppError(ERROR_CODES.CONFLICT, 'This room is locked.');
      if (await activeBan(invite.roomId, meId, tx)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
      }
      if (
        invite.inviterId &&
        invite.inviterId !== meId &&
        (await social.isBlockedEitherWay(meId, invite.inviterId))
      ) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This invite is not available.');
      }
      if (await blockedWithStakeholders(meId, room)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This invite is not available.');
      }
      if ((await memberCount(invite.roomId, tx)) >= room.capacity) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This room is full.');
      }
      await upsertJoined(tx, invite.roomId, meId, invite.inviterId);
      await tx
        .update(roomInvitations)
        .set({ status: 'accepted', respondedAt: new Date() })
        .where(eq(roomInvitations.id, invite.id));
      return { roomId: invite.roomId, alreadyMember: false };
    });
    if (!accepted.alreadyMember) {
      const user = await personCache()(meId);
      emitMemberJoined(accepted.roomId, user, meId);
    }
    return {
      status: accepted.alreadyMember ? ('already_member' as const) : ('joined' as const),
      room: await buildDetail(meId, accepted.roomId),
    };
  }

  async function acceptToken(meId: string, token: string) {
    const tokenHash = hashInviteToken(token);
    const result = await db.transaction(async (tx) => {
      const invRows = rowsOf<{
        id: string;
        roomId: string;
        inviterId: string | null;
        inviteeId: string | null;
        status: string;
        expiresAt: Date;
        maxUses: number | null;
        useCount: number;
      }>(
        await tx.execute(sql`
          select id, room_id as "roomId", inviter_id as "inviterId", invitee_id as "inviteeId",
                 status, expires_at as "expiresAt", max_uses as "maxUses", use_count as "useCount"
          from room_invitations where token_hash = ${tokenHash} for update
        `),
      );
      const invite = invRows[0];
      if (!invite || invite.inviteeId !== null) {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This invite link is not valid.');
      }
      if (invite.status === 'revoked') {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This invite link has been revoked.');
      }
      if (
        invite.status === 'accepted' &&
        invite.maxUses !== null &&
        invite.useCount >= invite.maxUses
      ) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This invite link has reached its use limit.');
      }
      if (invite.status === 'expired' || new Date(invite.expiresAt).getTime() <= Date.now()) {
        if (invite.status === 'pending') {
          await tx
            .update(roomInvitations)
            .set({ status: 'expired' })
            .where(eq(roomInvitations.id, invite.id));
        }
        throw new AppError(ERROR_CODES.TOKEN_EXPIRED, 'This invite link has expired.');
      }
      if (invite.status !== 'pending') {
        throw new AppError(ERROR_CODES.INVALID_TOKEN, 'This invite link is no longer valid.');
      }
      if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This invite link has reached its use limit.');
      }
      const roomRows = rowsOf<Record<string, unknown>>(
        await tx.execute(sql`select * from rooms where id = ${invite.roomId}::uuid for update`),
      );
      const room = roomRows[0] ? normalizeRawRoom(roomRows[0]) : undefined;
      if (!room) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
      if (!isActive(room)) throw new AppError(ERROR_CODES.CONFLICT, 'This room has ended.');
      const existing = await membershipOf(invite.roomId, meId, tx);
      if (existing?.status === 'joined') {
        return { roomId: invite.roomId, alreadyMember: true };
      }
      if (room.isLocked) throw new AppError(ERROR_CODES.CONFLICT, 'This room is locked.');
      if (await activeBan(invite.roomId, meId, tx)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
      }
      if (
        invite.inviterId &&
        invite.inviterId !== meId &&
        (await social.isBlockedEitherWay(meId, invite.inviterId))
      ) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This invite is not available.');
      }
      if (await blockedWithStakeholders(meId, room)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'This invite is not available.');
      }
      if ((await memberCount(invite.roomId, tx)) >= room.capacity) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This room is full.');
      }
      await upsertJoined(tx, invite.roomId, meId, invite.inviterId);
      const nextCount = invite.useCount + 1;
      const reachedLimit = invite.maxUses !== null && nextCount >= invite.maxUses;
      await tx
        .update(roomInvitations)
        .set({
          useCount: nextCount,
          ...(reachedLimit ? { status: 'accepted', respondedAt: new Date() } : {}),
        })
        .where(eq(roomInvitations.id, invite.id));
      return { roomId: invite.roomId, alreadyMember: false };
    });
    if (!result.alreadyMember) {
      const user = await personCache()(meId);
      emitMemberJoined(result.roomId, user, meId);
    }
    return {
      status: result.alreadyMember ? ('already_member' as const) : ('joined' as const),
      room: await buildDetail(meId, result.roomId),
    };
  }

  const service = {
    getRoom: buildDetail,

    async createRoom(meId: string, input: CreateRoomInput): Promise<RoomDetail> {
      if (await social.isRestricted(meId, 'rooms')) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Your account cannot create rooms right now.');
      }
      const visibility = input.visibility;
      let joinPolicy: RoomJoinPolicy =
        input.joinPolicy ?? (visibility === 'invite_only' ? 'invite_only' : 'open');
      if (visibility === 'invite_only') joinPolicy = 'invite_only';
      if (visibility === 'public' && joinPolicy === 'invite_only') {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Public rooms cannot use the invite-only join policy.',
        );
      }
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      if (expiresAt && expiresAt.getTime() <= Date.now()) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Expiry time must be in the future.');
      }
      const scheduledStartAt = input.scheduledStartAt ? new Date(input.scheduledStartAt) : null;
      const scheduledEndAt = input.scheduledEndAt ? new Date(input.scheduledEndAt) : null;
      const isTemporary = Boolean(input.isTemporary || expiresAt);
      const kind =
        input.kind ?? (isTemporary ? 'temporary' : scheduledStartAt ? 'scheduled' : 'open');
      const status =
        scheduledStartAt && scheduledStartAt.getTime() > Date.now() ? 'scheduled' : 'live';
      const room = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(rooms)
          .values({
            ownerId: meId,
            hostId: meId,
            name: input.name,
            slug: slugifyRoom(input.name),
            description: input.description ?? '',
            category: input.category ?? null,
            language: input.language ?? null,
            tags: input.tags ?? [],
            interests: input.interests ?? [],
            visibility,
            kind,
            status,
            joinPolicy,
            capacity: input.capacity,
            isTemporary,
            expiresAt,
            scheduledStartAt,
            scheduledEndAt,
          })
          .returning();
        if (!created) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Room could not be created.');
        await tx.insert(roomMemberships).values({
          roomId: created.id,
          userId: meId,
          role: 'host',
          status: 'joined',
          joinedAt: new Date(),
        });
        return created as RawRoom;
      });
      return buildDetail(meId, room.id);
    },

    async listRooms(meId: string, query: RoomListQuery): Promise<RoomListResponse> {
      const limit = query.limit;
      const cursor = decodeCursor(query.cursor);
      const conditions = [
        sql`r.visibility = 'public'`,
        sql`r.status in ('draft', 'scheduled', 'live')`,
        sql`(r.expires_at is null or r.expires_at > now())`,
        sql`r.join_policy <> 'invite_only'`,
        sql`not exists (
          select 1 from blocks b
          where (b.blocker_id = ${meId}::uuid and b.blocked_id in (r.owner_id, r.host_id))
             or (b.blocked_id = ${meId}::uuid and b.blocker_id in (r.owner_id, r.host_id))
        )`,
      ];
      if (query.q) {
        const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        conditions.push(
          sql`(r.name ilike ${like} or r.description ilike ${like} or exists (select 1 from unnest(r.tags) tg where tg ilike ${like}))`,
        );
      }
      if (query.category) conditions.push(sql`r.category = ${query.category}`);
      if (query.tag) conditions.push(sql`${query.tag} = any(r.tags)`);
      if (query.language) conditions.push(sql`r.language = ${query.language}`);
      if (cursor) {
        conditions.push(
          sql`(r.created_at, r.id) < (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)`,
        );
      }
      const all = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select r.* from rooms r
          where ${sql.join(conditions, sql` and `)}
          order by r.created_at desc, r.id desc
          limit ${limit + 1}
        `),
      ).map(normalizeRawRoom);
      const hasMore = all.length > limit;
      const page = hasMore ? all.slice(0, limit) : all;
      const ids = page.map((r) => r.id);
      const counts = new Map<string, number>();
      const myMemberships = new Map<string, MembershipRow>();
      const myRequests = new Set<string>();
      if (ids.length > 0) {
        const idList = sql.join(
          ids.map((id) => sql`${id}::uuid`),
          sql`, `,
        );
        const countRows = rowsOf<{ roomId: string; count: number }>(
          await db.execute(sql`
            select room_id as "roomId", count(*)::int as count from room_memberships
            where room_id in (${idList}) and status = 'joined' group by room_id
          `),
        );
        for (const row of countRows) counts.set(row.roomId, Number(row.count));
        const membershipRows = rowsOf<MembershipRow>(
          await db.execute(sql`
            select room_id as "roomId", user_id as "userId", role, status,
                   invited_by_id as "invitedById", joined_at as "joinedAt", left_at as "leftAt"
            from room_memberships where user_id = ${meId}::uuid and room_id in (${idList})
          `),
        );
        for (const row of membershipRows) myMemberships.set(row.roomId, row);
        const requestRows = rowsOf<{ roomId: string }>(
          await db.execute(sql`
            select room_id as "roomId" from room_join_requests
            where user_id = ${meId}::uuid and status = 'pending' and room_id in (${idList})
          `),
        );
        for (const row of requestRows) myRequests.add(row.roomId);
      }
      const getPerson = personCache();
      const upcoming = await loadUpcomingEventsForRooms(meId, ids, false);
      const roomList: RoomSummary[] = [];
      for (const room of page) {
        roomList.push(
          await toRoomSummary(meId, room, {
            count: counts.get(room.id) ?? 0,
            membership: myMemberships.get(room.id) ?? null,
            pendingRequest: myRequests.has(room.id),
            upcomingEvent: upcoming.get(room.id) ?? null,
            getPerson,
          }),
        );
      }
      const categoryRows = rowsOf<{ category: string }>(
        await db.execute(sql`
          select distinct category from rooms
          where visibility = 'public' and status in ('draft', 'scheduled', 'live')
            and category is not null
          order by category limit 20
        `),
      );
      const eventRows = rowsOf<EventRow>(
        await db.execute(sql`
          ${eventSelect(meId)}
          where e.status = 'scheduled' and e.ends_at > now()
            and e.visibility = 'public'
            and r.visibility = 'public' and r.status in ('draft', 'scheduled', 'live')
            and (r.expires_at is null or r.expires_at > now())
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${meId}::uuid and b.blocked_id in (r.owner_id, r.host_id))
                 or (b.blocked_id = ${meId}::uuid and b.blocker_id in (r.owner_id, r.host_id))
            )
          order by e.starts_at asc limit 5
        `),
      );
      const last = page[page.length - 1];
      return {
        rooms: roomList,
        nextCursor: hasMore && last ? encodeCursor(toIso(last.createdAt), last.id) : null,
        categories: categoryRows.map((r) => r.category),
        upcomingEvents: eventRows.map((row) => mapEventRow(row, meId)),
      };
    },

    async updateRoom(meId: string, roomId: string, input: UpdateRoomInput): Promise<RoomDetail> {
      const membership = await requirePrivileged(roomId, meId);
      if (!isManager(membership.role)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the host or a co-host can edit this room.');
      }
      const room = await loadRoom(roomId);
      await assertRoomActive(room);
      const visibility = input.visibility ?? room.visibility;
      const joinPolicy =
        input.joinPolicy ?? (visibility === 'invite_only' ? 'invite_only' : room.joinPolicy);
      if (visibility === 'invite_only' && joinPolicy !== 'invite_only') {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Invite-only rooms must use the invite-only join policy.',
        );
      }
      if (joinPolicy === 'invite_only' && visibility === 'public') {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Public rooms cannot use the invite-only join policy.',
        );
      }
      const expiresAt =
        input.expiresAt !== undefined
          ? input.expiresAt
            ? new Date(input.expiresAt)
            : null
          : room.expiresAt;
      const isTemporary = input.isTemporary ?? room.isTemporary;
      if (isTemporary && !expiresAt) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Temporary rooms need an expiry time.');
      }
      if (expiresAt && expiresAt.getTime() <= Date.now()) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Expiry time must be in the future.');
      }
      const scheduledStartAt =
        input.scheduledStartAt !== undefined
          ? input.scheduledStartAt
            ? new Date(input.scheduledStartAt)
            : null
          : room.scheduledStartAt;
      const scheduledEndAt =
        input.scheduledEndAt !== undefined
          ? input.scheduledEndAt
            ? new Date(input.scheduledEndAt)
            : null
          : room.scheduledEndAt;
      if (scheduledStartAt && scheduledEndAt && scheduledEndAt <= scheduledStartAt) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Scheduled end must be after the start.');
      }
      const capacity = input.capacity ?? room.capacity;
      const count = await memberCount(roomId);
      if (capacity < count) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          `Capacity cannot be below the current member count (${count}).`,
        );
      }
      await db
        .update(rooms)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.category !== undefined ? { category: input.category ?? null } : {}),
          ...(input.language !== undefined ? { language: input.language ?? null } : {}),
          ...(input.tags !== undefined ? { tags: input.tags } : {}),
          ...(input.interests !== undefined ? { interests: input.interests } : {}),
          visibility,
          joinPolicy,
          capacity,
          isTemporary,
          expiresAt,
          scheduledStartAt,
          scheduledEndAt,
          ...(input.isTemporary ? { kind: 'temporary' } : {}),
          updatedAt: new Date(),
        })
        .where(eq(rooms.id, roomId));
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.updated, { roomId, at: new Date().toISOString() });
      return buildDetail(meId, roomId);
    },

    async deleteRoom(meId: string, roomId: string): Promise<{ deleted: true }> {
      const membership = await requireMembership(roomId, meId);
      if (membership.role !== 'host') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the room host can delete this room.');
      }
      const room = await loadRoom(roomId);
      await db.transaction(async (tx) => {
        await tx
          .update(eventsTable)
          .set({
            status: 'cancelled',
            cancelledAt: new Date(),
            cancelledById: meId,
            updatedAt: new Date(),
          })
          .where(and(eq(eventsTable.roomId, roomId), eq(eventsTable.status, 'scheduled')));
        await tx.delete(rooms).where(eq(rooms.id, roomId));
      });
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.closed, {
        roomId,
        reason: 'deleted',
        at: new Date().toISOString(),
      });
      if (room.sfuRoomName) await livekit.endRoom(room.sfuRoomName);
      return { deleted: true };
    },

    async joinRoom(meId: string, roomId: string, input: RoomJoinRequestInput) {
      if (await social.isRestricted(meId, 'rooms')) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Your account cannot join rooms right now.');
      }
      const outcome = await db.transaction(async (tx) => {
        const room = await loadRoom(roomId, tx);
        await assertRoomActive(room);
        const existing = await membershipOf(roomId, meId, tx);
        if (existing?.status === 'joined') {
          throw new AppError(ERROR_CODES.CONFLICT, 'You are already a member of this room.');
        }
        if (await activeBan(roomId, meId, tx)) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
        }
        if (room.isLocked) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This room is locked.');
        }
        if (await blockedWithStakeholders(meId, room)) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot join this room.');
        }
        if (room.visibility === 'invite_only' || room.joinPolicy === 'invite_only') {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'This room is invite-only. Ask a host for an invite.',
          );
        }
        if (room.joinPolicy === 'approval') {
          const [pending] = await tx
            .select({ id: roomJoinRequests.id })
            .from(roomJoinRequests)
            .where(
              and(
                eq(roomJoinRequests.roomId, roomId),
                eq(roomJoinRequests.userId, meId),
                eq(roomJoinRequests.status, 'pending'),
              ),
            )
            .limit(1);
          if (pending) {
            throw new AppError(ERROR_CODES.CONFLICT, 'Your request to join is already pending.');
          }
          const [request] = await tx
            .insert(roomJoinRequests)
            .values({ roomId, userId: meId, message: input.message?.trim() || null })
            .returning();
          return { kind: 'pending' as const, requestId: request?.id ?? null };
        }
        if ((await memberCount(roomId, tx)) >= room.capacity) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This room is full.');
        }
        await upsertJoined(tx, roomId, meId);
        return { kind: 'joined' as const, requestId: null };
      });
      if (outcome.kind === 'pending') {
        return {
          status: 'pending' as const,
          roomId,
          requestId: outcome.requestId,
          room: await buildDetail(meId, roomId),
        };
      }
      const user = await personCache()(meId);
      emitMemberJoined(roomId, user, meId);
      return {
        status: 'joined' as const,
        roomId,
        requestId: null,
        room: await buildDetail(meId, roomId),
      };
    },

    async leaveRoom(meId: string, roomId: string): Promise<{ left: true }> {
      const membership = await requireMembership(roomId, meId);
      if (membership.role === 'host') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'The host cannot leave. Close the room instead.');
      }
      const room = await loadRoom(roomId);
      await db
        .update(roomMemberships)
        .set({ status: 'left', role: 'participant', leftAt: new Date() })
        .where(and(eq(roomMemberships.roomId, roomId), eq(roomMemberships.userId, meId)));
      const user = await personCache()(meId);
      emitMemberLeft(roomId, user, meId, 'left');
      if (room.sfuRoomName) await livekit.removeParticipant(room.sfuRoomName, meId);
      return { left: true };
    },

    async listJoinRequests(meId: string, roomId: string): Promise<RoomJoinRequestDto[]> {
      await requirePrivileged(roomId, meId);
      const rows = await db
        .select()
        .from(roomJoinRequests)
        .where(and(eq(roomJoinRequests.roomId, roomId), eq(roomJoinRequests.status, 'pending')))
        .orderBy(roomJoinRequests.createdAt);
      const getPerson = personCache();
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          roomId: row.roomId,
          user: await getPerson(row.userId),
          message: row.message,
          status: row.status,
          createdAt: toIso(row.createdAt),
        })),
      );
    },

    async approveJoinRequest(meId: string, roomId: string, requestId: string): Promise<RoomDetail> {
      await requirePrivileged(roomId, meId);
      const targetUserId = await db.transaction(async (tx) => {
        const room = await loadRoom(roomId, tx);
        await assertRoomActive(room);
        const reqRows = rowsOf<{ id: string; userId: string; status: string }>(
          await tx.execute(sql`
            select id, user_id as "userId", status from room_join_requests
            where id = ${requestId}::uuid and room_id = ${roomId}::uuid for update
          `),
        );
        const request = reqRows[0];
        if (!request) throw new AppError(ERROR_CODES.NOT_FOUND, 'Join request not found.');
        if (request.status !== 'pending') {
          throw new AppError(ERROR_CODES.CONFLICT, 'That request was already handled.');
        }
        if (room.isLocked) throw new AppError(ERROR_CODES.CONFLICT, 'This room is locked.');
        if (await activeBan(roomId, request.userId, tx)) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'That user is banned from this room.');
        }
        if ((await memberCount(roomId, tx)) >= room.capacity) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This room is full.');
        }
        const existing = await membershipOf(roomId, request.userId, tx);
        if (existing?.status === 'joined') {
          throw new AppError(ERROR_CODES.CONFLICT, 'That user is already a member.');
        }
        await upsertJoined(tx, roomId, request.userId, meId);
        await tx
          .update(roomJoinRequests)
          .set({ status: 'approved', respondedById: meId, respondedAt: new Date() })
          .where(eq(roomJoinRequests.id, requestId));
        return request.userId;
      });
      const room = await loadRoom(roomId);
      await notifications.create({
        userId: targetUserId,
        type: 'room_invite',
        actorId: meId,
        entityType: 'room',
        entityId: roomId,
        data: { kind: 'request_approved', roomId, roomName: room.name },
      });
      const user = await personCache()(targetUserId);
      emitMemberJoined(roomId, user, targetUserId);
      return buildDetail(meId, roomId);
    },

    async rejectJoinRequest(
      meId: string,
      roomId: string,
      requestId: string,
    ): Promise<{ status: 'rejected' }> {
      await requirePrivileged(roomId, meId);
      const updated = await db
        .update(roomJoinRequests)
        .set({ status: 'rejected', respondedById: meId, respondedAt: new Date() })
        .where(
          and(
            eq(roomJoinRequests.id, requestId),
            eq(roomJoinRequests.roomId, roomId),
            eq(roomJoinRequests.status, 'pending'),
          ),
        )
        .returning({ id: roomJoinRequests.id });
      if (!updated[0]) throw new AppError(ERROR_CODES.NOT_FOUND, 'Join request not found.');
      return { status: 'rejected' };
    },

    async kickMember(
      meId: string,
      roomId: string,
      targetUserId: string,
      reason?: string,
    ): Promise<{ kicked: true }> {
      await removeMember(meId, roomId, targetUserId, reason, 'kick');
      return { kicked: true };
    },

    async banMember(
      meId: string,
      roomId: string,
      targetUserId: string,
      input: RoomBanSchemaInput,
    ): Promise<{ banned: true }> {
      await removeMember(meId, roomId, targetUserId, input.reason, 'ban');
      return { banned: true };
    },

    async unbanMember(
      meId: string,
      roomId: string,
      targetUserId: string,
    ): Promise<{ unbanned: true }> {
      await requirePrivileged(roomId, meId);
      await db
        .delete(roomBans)
        .where(and(eq(roomBans.roomId, roomId), eq(roomBans.userId, targetUserId)));
      emitAction(roomId, 'unban', meId, { targetUserId });
      return { unbanned: true };
    },

    async setRole(
      meId: string,
      roomId: string,
      targetUserId: string,
      role: RoomRole,
    ): Promise<RoomDetail> {
      const actor = await requireMembership(roomId, meId);
      if (actor.role !== 'host') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the room host can change roles.');
      }
      const room = await loadRoom(roomId);
      await assertRoomActive(room);
      if (targetUserId === meId || targetUserId === room.ownerId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'The room host role cannot be changed.');
      }
      const target = await membershipOf(roomId, targetUserId);
      if (!target || target.status !== 'joined') {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'That member is not in this room.');
      }
      if (target.role === 'host') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'The room host role cannot be changed.');
      }
      await db
        .update(roomMemberships)
        .set({ role })
        .where(and(eq(roomMemberships.roomId, roomId), eq(roomMemberships.userId, targetUserId)));
      emitAction(roomId, role === 'participant' ? 'demote' : 'promote', meId, {
        targetUserId,
        message: role,
      });
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.updated, { roomId, at: new Date().toISOString() });
      return buildDetail(meId, roomId);
    },

    async listInvites(meId: string, roomId: string): Promise<RoomInviteDto[]> {
      await requirePrivileged(roomId, meId);
      const rows = rowsOf<{
        id: string;
        roomId: string;
        inviterId: string | null;
        inviteeId: string | null;
        tokenHash: string | null;
        status: string;
        expiresAt: Date;
        maxUses: number | null;
        useCount: number;
        revokedAt: Date | null;
        createdAt: Date;
      }>(
        await db.execute(sql`
          select id, room_id as "roomId", inviter_id as "inviterId", invitee_id as "inviteeId",
                 token_hash as "tokenHash", status, expires_at as "expiresAt",
                 max_uses as "maxUses", use_count as "useCount", revoked_at as "revokedAt",
                 created_at as "createdAt"
          from room_invitations where room_id = ${roomId}::uuid
          order by created_at desc limit 100
        `),
      );
      const getPerson = personCache();
      const now = Date.now();
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          roomId: row.roomId,
          kind: row.tokenHash ? ('link' as const) : ('username' as const),
          invitee: await getPerson(row.inviteeId),
          status:
            row.status === 'pending' && new Date(row.expiresAt).getTime() <= now
              ? ('expired' as const)
              : (row.status as RoomInviteDto['status']),
          expiresAt: toIso(row.expiresAt),
          maxUses: row.maxUses,
          useCount: row.useCount,
          createdAt: toIso(row.createdAt),
          revokedAt: toIsoOrNull(row.revokedAt),
        })),
      );
    },

    async createInvite(
      meId: string,
      roomId: string,
      input: CreateRoomInviteInput,
    ): Promise<RoomInviteDto> {
      await requirePrivileged(roomId, meId);
      const room = await loadRoom(roomId);
      await assertRoomActive(room);
      if (!allowInvite(meId)) {
        throw new AppError(
          ERROR_CODES.RATE_LIMITED,
          'You are creating invites too quickly. Try again later.',
        );
      }
      const expiresAt = new Date(Date.now() + input.expiresInHours * 3_600_000);
      if (input.username) {
        const targetRows = rowsOf<{
          id: string;
          username: string;
          displayName: string;
          avatarUrl: string | null;
          status: string;
        }>(
          await db.execute(sql`
            select u.id, u.username, u.status, p.display_name as "displayName", p.avatar_url as "avatarUrl"
            from users u join profiles p on p.user_id = u.id
            where u.username = ${input.username} limit 1
          `),
        );
        const target = targetRows[0];
        if (!target || target.status !== 'active') {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
        }
        if (await social.isBlockedEitherWay(meId, target.id)) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot invite that member.');
        }
        if (!(await social.areFriends(meId, target.id))) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'You can only invite friends by username. Share an invite link instead.',
          );
        }
        const targetMembership = await membershipOf(roomId, target.id);
        if (targetMembership?.status === 'joined') {
          throw new AppError(ERROR_CODES.CONFLICT, 'That member is already in this room.');
        }
        const existingInvite = rowsOf<{ id: string }>(
          await db.execute(sql`
            select id from room_invitations
            where room_id = ${roomId}::uuid and invitee_id = ${target.id}::uuid and status = 'pending'
            limit 1
          `),
        );
        if (existingInvite[0]) {
          throw new AppError(ERROR_CODES.CONFLICT, 'That member already has a pending invite.');
        }
        const [invite] = await db
          .insert(roomInvitations)
          .values({ roomId, inviterId: meId, inviteeId: target.id, expiresAt })
          .returning();
        if (!invite) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Invite could not be created.');
        await notifications.create({
          userId: target.id,
          type: 'room_invite',
          actorId: meId,
          entityType: 'room',
          entityId: roomId,
          data: {
            kind: 'username',
            inviteId: invite.id,
            roomId,
            roomName: room.name,
            roomDescription: room.description,
          },
        });
        return {
          id: invite.id,
          roomId,
          kind: 'username',
          invitee: {
            id: target.id,
            username: target.username,
            displayName: target.displayName,
            avatarUrl: target.avatarUrl,
            onlineStatus: null,
          },
          status: 'pending',
          expiresAt: expiresAt.toISOString(),
          maxUses: null,
          useCount: 0,
          createdAt: invite.createdAt.toISOString(),
          revokedAt: null,
        };
      }
      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = hashInviteToken(rawToken);
      const [invite] = await db
        .insert(roomInvitations)
        .values({
          roomId,
          inviterId: meId,
          tokenHash,
          expiresAt,
          maxUses: input.maxUses ?? null,
        })
        .returning();
      if (!invite) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Invite could not be created.');
      return {
        id: invite.id,
        roomId,
        kind: 'link',
        invitee: null,
        status: 'pending',
        expiresAt: expiresAt.toISOString(),
        maxUses: input.maxUses ?? null,
        useCount: 0,
        createdAt: invite.createdAt.toISOString(),
        revokedAt: null,
        token: rawToken,
        url: `${ctx.config.APP_PUBLIC_URL.replace(/\/$/, '')}/rooms/join/${rawToken}`,
      };
    },

    async revokeInvite(meId: string, roomId: string, inviteId: string): Promise<{ revoked: true }> {
      await requirePrivileged(roomId, meId);
      const updated = await db
        .update(roomInvitations)
        .set({ status: 'revoked', revokedAt: new Date(), revokedById: meId })
        .where(and(eq(roomInvitations.id, inviteId), eq(roomInvitations.roomId, roomId)))
        .returning({ id: roomInvitations.id });
      if (!updated[0]) throw new AppError(ERROR_CODES.NOT_FOUND, 'Invite not found.');
      return { revoked: true };
    },

    async listIncomingInvites(meId: string): Promise<IncomingRoomInvite[]> {
      const rows = rowsOf<{
        id: string;
        roomId: string;
        inviterId: string | null;
        expiresAt: Date;
        createdAt: Date;
        name: string;
        description: string;
        visibility: RoomVisibility;
        capacity: number;
        memberCount: number;
      }>(
        await db.execute(sql`
          select i.id, i.room_id as "roomId", i.inviter_id as "inviterId",
                 i.expires_at as "expiresAt", i.created_at as "createdAt",
                 r.name, r.description, r.visibility, r.capacity,
                 (select count(*)::int from room_memberships m where m.room_id = r.id and m.status = 'joined') as "memberCount"
          from room_invitations i
          join rooms r on r.id = i.room_id
          where i.invitee_id = ${meId}::uuid and i.status = 'pending'
            and i.expires_at > now()
            and r.status in ('draft', 'scheduled', 'live')
            and (r.expires_at is null or r.expires_at > now())
          order by i.created_at desc limit 50
        `),
      );
      const getPerson = personCache();
      const result: IncomingRoomInvite[] = [];
      for (const row of rows) {
        if (row.inviterId && (await social.isBlockedEitherWay(meId, row.inviterId))) continue;
        result.push({
          id: row.id,
          room: {
            id: row.roomId,
            name: row.name,
            description: row.description,
            visibility: row.visibility,
            memberCount: Number(row.memberCount),
            capacity: row.capacity,
          },
          inviter: await getPerson(row.inviterId),
          expiresAt: toIso(row.expiresAt),
          createdAt: toIso(row.createdAt),
        });
      }
      return result;
    },

    async declineInvite(meId: string, inviteId: string): Promise<{ status: 'declined' }> {
      const updated = await db
        .update(roomInvitations)
        .set({ status: 'declined', respondedAt: new Date() })
        .where(
          and(
            eq(roomInvitations.id, inviteId),
            eq(roomInvitations.inviteeId, meId),
            eq(roomInvitations.status, 'pending'),
          ),
        )
        .returning({ id: roomInvitations.id });
      if (!updated[0]) throw new AppError(ERROR_CODES.NOT_FOUND, 'Invite not found.');
      return { status: 'declined' };
    },

    acceptInviteById: acceptInviteRow,

    async previewInvite(token: string): Promise<RoomInvitePreview> {
      const tokenHash = hashInviteToken(token);
      const rows = rowsOf<{
        id: string;
        roomId: string;
        inviterId: string | null;
        tokenHash: string | null;
        status: string;
        expiresAt: Date;
        maxUses: number | null;
        useCount: number;
        name: string;
        description: string;
        category: string | null;
        visibility: RoomVisibility;
        capacity: number;
        memberCount: number;
        roomStatus: string;
        roomExpiresAt: Date | null;
      }>(
        await db.execute(sql`
          select i.id, i.room_id as "roomId", i.inviter_id as "inviterId", i.token_hash as "tokenHash",
                 i.status, i.expires_at as "expiresAt", i.max_uses as "maxUses", i.use_count as "useCount",
                 r.name, r.description, r.category, r.visibility, r.capacity, r.status as "roomStatus",
                 r.expires_at as "roomExpiresAt",
                 (select count(*)::int from room_memberships m where m.room_id = r.id and m.status = 'joined') as "memberCount"
          from room_invitations i join rooms r on r.id = i.room_id
          where i.token_hash = ${tokenHash} limit 1
        `),
      );
      const row = rows[0];
      const empty: RoomInvitePreview = {
        valid: false,
        reason: 'This invite link is not valid.',
        room: null,
        inviter: null,
        expiresAt: null,
        remainingUses: null,
      };
      if (!row) return empty;
      let reason: string | null = null;
      if (row.status === 'revoked') reason = 'This invite link has been revoked.';
      else if (row.status === 'expired' || new Date(row.expiresAt).getTime() <= Date.now()) {
        reason = 'This invite link has expired.';
      } else if (row.status !== 'pending') reason = 'This invite link is no longer valid.';
      else if (row.maxUses !== null && row.useCount >= row.maxUses) {
        reason = 'This invite link has reached its use limit.';
      } else if (
        !ACTIVE_STATUSES.includes(row.roomStatus) ||
        (row.roomExpiresAt && new Date(row.roomExpiresAt).getTime() <= Date.now())
      ) {
        reason = 'This room is no longer active.';
      }
      const getPerson = personCache();
      return {
        valid: reason === null,
        reason,
        room: {
          id: row.roomId,
          name: row.name,
          description: row.description,
          category: row.category,
          visibility: row.visibility,
          memberCount: Number(row.memberCount),
          capacity: row.capacity,
        },
        inviter: await getPerson(row.inviterId),
        expiresAt: toIso(row.expiresAt),
        remainingUses: row.maxUses === null ? null : Math.max(0, row.maxUses - row.useCount),
      };
    },

    acceptInviteToken: acceptToken,

    async moderation(
      meId: string,
      roomId: string,
      input: RoomModerationInput,
    ): Promise<RoomDetail> {
      const actor = await requirePrivileged(roomId, meId);
      const room = await loadRoom(roomId);
      await assertRoomActive(room);
      if (input.action === 'mute_request') {
        if (!input.targetUserId) {
          throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Choose a participant to mute.');
        }
        const target = await membershipOf(roomId, input.targetUserId);
        if (!target || target.status !== 'joined') {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'That member is not in this room.');
        }
        if (target.role === 'host')
          throw new AppError(ERROR_CODES.FORBIDDEN, 'The host cannot be muted.');
        assertTargetManageable(actor.role, target.role);
        emitAction(roomId, 'mute_request', meId, {
          targetUserId: input.targetUserId,
          message: 'A host asked you to mute your microphone.',
        });
        return buildDetail(meId, roomId);
      }
      if (input.action === 'remove_participant') {
        if (!input.targetUserId) {
          throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Choose a participant to remove.');
        }
        await removeMember(meId, roomId, input.targetUserId, undefined, 'kick');
        return buildDetail(meId, roomId);
      }
      if (input.action === 'lock' || input.action === 'unlock') {
        const lock = input.action === 'lock';
        await db
          .update(rooms)
          .set({ isLocked: lock, updatedAt: new Date() })
          .where(eq(rooms.id, roomId));
        emitAction(roomId, input.action, meId, {});
        hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.updated, {
          roomId,
          at: new Date().toISOString(),
        });
        return buildDetail(meId, roomId);
      }
      if (!isManager(actor.role)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Only the host or a co-host can end the room.');
      }
      const now = new Date();
      await db
        .update(rooms)
        .set({ status: 'ended', endedAt: now, isLocked: true, updatedAt: now })
        .where(eq(rooms.id, roomId));
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.closed, {
        roomId,
        reason: 'ended',
        at: now.toISOString(),
      });
      if (room.sfuRoomName) await livekit.endRoom(room.sfuRoomName);
      return buildDetail(meId, roomId);
    },

    async livekitToken(meId: string, roomId: string): Promise<LiveKitTokenResponse> {
      const membership = await requireMembership(roomId, meId);
      const room = await loadRoom(roomId);
      await assertRoomActive(room);
      if (await activeBan(roomId, meId)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
      }
      if (await blockedWithStakeholders(meId, room)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot join this room.');
      }
      if (!livekit.configured) {
        throw new AppError(
          ERROR_CODES.SERVICE_UNAVAILABLE,
          'Group video is not configured on this server yet.',
        );
      }
      const me = await social.loadPerson(meId);
      const token = await livekit.mintToken({
        roomId,
        userId: meId,
        displayName: me.displayName,
        role: membership.role,
      });
      if (!token) {
        throw new AppError(
          ERROR_CODES.SERVICE_UNAVAILABLE,
          'Group video is not configured on this server yet.',
        );
      }
      if (!room.sfuRoomName) {
        await db
          .update(rooms)
          .set({ sfuRoomName: token.roomName, updatedAt: new Date() })
          .where(and(eq(rooms.id, roomId), sql`${rooms.sfuRoomName} is null`));
      }
      return token;
    },

    async subscribe(meId: string, roomId: string): Promise<RoomDetail> {
      const room = await loadRoom(roomId);
      const membership = await membershipOf(roomId, meId);
      const isMember = membership?.status === 'joined';
      if (!isActive(room)) throw new AppError(ERROR_CODES.CONFLICT, 'This room has ended.');
      if (await activeBan(roomId, meId)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
      }
      if (!isMember) {
        if (room.visibility !== 'public')
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
        if (await blockedWithStakeholders(meId, room)) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot join this room.');
        }
      }
      return buildDetail(meId, roomId);
    },

    async assertCanChat(
      meId: string,
      roomId: string,
      room?: RawRoom,
      membership?: MembershipRow | null,
    ) {
      const rawRoom = room ?? (await loadRoom(roomId));
      const member = membership === undefined ? await membershipOf(roomId, meId) : membership;
      if (!member || member.status !== 'joined') {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Join the room to use its chat.');
      }
      if (await activeBan(roomId, meId)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You are banned from this room.');
      }
      if (await social.isRestricted(meId, 'messaging')) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Your account cannot send messages right now.');
      }
      if (await blockedWithStakeholders(meId, rawRoom)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot chat in this room.');
      }
      return { room: rawRoom, membership: member };
    },

    async sendRoomMessage(
      meId: string,
      roomId: string,
      input: RoomMessageInput,
    ): Promise<RoomMessageDto> {
      const { room } = await service.assertCanChat(meId, roomId);
      if (!isActive(room)) throw new AppError(ERROR_CODES.CONFLICT, 'This room has ended.');
      const body = input.body.trim();
      if (body.length < 1 || body.length > ROOM_LIMITS.roomChatMessageMax) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          `Messages must be between 1 and ${ROOM_LIMITS.roomChatMessageMax} characters.`,
        );
      }
      if (!allowChatSend(meId)) {
        throw new AppError(
          ERROR_CODES.RATE_LIMITED,
          'You are sending messages too quickly. Wait a moment.',
        );
      }
      const dto = await db.transaction(async (tx) => {
        let [conversation] = await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.roomId, roomId))
          .limit(1);
        if (!conversation) {
          await tx
            .insert(conversations)
            .values({ kind: 'group', roomId, createdById: meId })
            .onConflictDoNothing();
          [conversation] = await tx
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.roomId, roomId))
            .limit(1);
        }
        if (!conversation)
          throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Room chat is unavailable.');
        const now = new Date();
        const [message] = await tx
          .insert(messages)
          .values({ conversationId: conversation.id, senderId: meId, kind: 'text', body })
          .returning();
        if (!message) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Message could not be sent.');
        await tx
          .update(conversations)
          .set({ lastMessageAt: now, updatedAt: now })
          .where(eq(conversations.id, conversation.id));
        return {
          id: message.id,
          roomId,
          sender: null,
          body: message.body,
          createdAt: toIso(message.createdAt),
          ...(input.clientId ? { clientId: input.clientId } : {}),
        } satisfies RoomMessageDto;
      });
      const sender = await personCache()(meId);
      const finalMessage: RoomMessageDto = { ...dto, sender };
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.messageNew, { roomId, message: finalMessage });
      return finalMessage;
    },

    async listRoomMessages(
      meId: string,
      roomId: string,
      options: { limit: number; cursor?: string | undefined },
    ): Promise<RoomMessagesResponse> {
      await service.assertCanChat(meId, roomId);
      const [conversation] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.roomId, roomId))
        .limit(1);
      if (!conversation) return { messages: [], nextCursor: null };
      const cursor = decodeCursor(options.cursor);
      const rows = rowsOf<{ id: string; senderId: string | null; body: string; createdAt: Date }>(
        await db.execute(sql`
          select id, sender_id as "senderId", body, created_at as "createdAt"
          from messages
          where conversation_id = ${conversation.id}::uuid and deleted_at is null
          ${cursor ? sql`and (created_at, id) < (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)` : sql``}
          order by created_at desc, id desc
          limit ${options.limit + 1}
        `),
      );
      const hasMore = rows.length > options.limit;
      const page = (hasMore ? rows.slice(0, options.limit) : rows).slice().reverse();
      const getPerson = personCache();
      const result: RoomMessageDto[] = [];
      for (const row of page) {
        result.push({
          id: row.id,
          roomId,
          sender: await getPerson(row.senderId),
          body: row.body,
          createdAt: toIso(row.createdAt),
        });
      }
      const oldest = result[0];
      return {
        messages: result,
        nextCursor: hasMore && oldest ? encodeCursor(oldest.createdAt, oldest.id) : null,
      };
    },

    async runExpirySweep(): Promise<number> {
      const rows = rowsOf<{ id: string; sfuRoomName: string | null }>(
        await db.execute(sql`
          update rooms
          set status = 'ended', ended_at = now(), is_locked = true, updated_at = now()
          where status in ('draft', 'scheduled', 'live')
            and expires_at is not null and expires_at <= now()
          returning id, sfu_room_name as "sfuRoomName"
        `),
      );
      for (const row of rows) {
        hub.emitToRoom(row.id, ROOM_SERVER_EVENTS.closed, {
          roomId: row.id,
          reason: 'expired',
          at: new Date().toISOString(),
        });
        if (row.sfuRoomName) await livekit.endRoom(row.sfuRoomName);
      }
      return rows.length;
    },

    async runInvitationExpirySweep(): Promise<number> {
      const rows = rowsOf<{ id: string }>(
        await db.execute(sql`
          update room_invitations set status = 'expired'
          where status = 'pending' and expires_at <= now()
          returning id
        `),
      );
      return rows.length;
    },
  };

  return service;
}

export type RoomsService = ReturnType<typeof createRoomsService>;
