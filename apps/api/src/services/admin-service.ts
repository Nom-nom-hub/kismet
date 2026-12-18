import { and, eq, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import {
  ERROR_CODES,
  type ActiveRestriction,
  type AdminEventDetail,
  type AdminEventListItem,
  type AdminMetrics,
  type AdminRestrictionHistoryItem,
  type AdminRoomDetail,
  type AdminRoomListItem,
  type AdminUserDetail,
  type AdminUserListItem,
  type AuditLogItem,
  type ModerationCaseListItem,
  type UserRole,
} from '@kismet/shared';
import { ROOM_SERVER_EVENTS } from '@kismet/realtime';
import { checkDatabaseHealth, events as eventsTable, rooms } from '@kismet/database';
import type { AppContext, RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import { checkRedisHealth } from '../redis.js';
import { writeAudit } from './audit.js';
import type { LiveKitAdapter } from './livekit.js';
import type { NotificationService } from './notification-service.js';
import type { RealtimeBus } from '../realtime-bus.js';
import { rowsOf } from './room-events-mappers.js';

function iso(value: unknown): string {
  return new Date(String(value)).toISOString();
}

function isoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

export interface AdminServiceDeps {
  ctx: AppContext;
  redis?: Redis | null;
  hub: RealtimeBus;
  livekit: LiveKitAdapter;
  notifications: NotificationService;
}

export function createAdminService(deps: AdminServiceDeps) {
  const { ctx, redis, hub, livekit, notifications } = deps;
  const { db, pool, config } = ctx;

  async function count(query: ReturnType<typeof sql>): Promise<number> {
    const rows = rowsOf<{ count: number }>(await db.execute(query));
    return Number(rows[0]?.count ?? 0);
  }

  async function getRoomOrThrow(roomId: string): Promise<AdminRoomDetail> {
    const rows = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        select r.id, r.name, r.slug, r.status::text as status, r.visibility::text as visibility,
               r.kind::text as kind, r.description, r.category, r.language, r.tags,
               r.join_policy::text as "joinPolicy", r.is_locked as "isLocked",
               r.capacity, r.expires_at as "expiresAt",
               r.scheduled_start_at as "scheduledStartAt", r.scheduled_end_at as "scheduledEndAt",
               r.started_at as "startedAt", r.ended_at as "endedAt", r.created_at as "createdAt",
               (select count(*)::int from room_memberships rm where rm.room_id = r.id and rm.status = 'joined') as "memberCount",
               ou.username as "ownerUsername", hu.username as "hostUsername"
        from rooms r
        left join users ou on ou.id = r.owner_id
        left join users hu on hu.id = r.host_id
        where r.id = ${roomId}::uuid
        limit 1
      `),
    );
    const row = rows[0];
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
    const memberRows = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        select rm.user_id as "userId", u.username, p.display_name as "displayName",
               rm.role::text as role, rm.status::text as status,
               rm.joined_at as "joinedAt", rm.left_at as "leftAt"
        from room_memberships rm
        join users u on u.id = rm.user_id
        left join profiles p on p.user_id = rm.user_id
        where rm.room_id = ${roomId}::uuid
        order by case rm.role when 'host' then 0 when 'co_host' then 1 when 'moderator' then 2 else 3 end,
                 rm.joined_at asc nulls last
      `),
    );
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      status: String(row.status),
      visibility: String(row.visibility),
      kind: String(row.kind),
      isLocked: Boolean(row.isLocked),
      capacity: Number(row.capacity),
      memberCount: Number(row.memberCount),
      ownerUsername: (row.ownerUsername as string | null) ?? null,
      hostUsername: (row.hostUsername as string | null) ?? null,
      scheduledStartAt: isoOrNull(row.scheduledStartAt),
      startedAt: isoOrNull(row.startedAt),
      endedAt: isoOrNull(row.endedAt),
      createdAt: iso(row.createdAt),
      description: String(row.description ?? ''),
      category: (row.category as string | null) ?? null,
      language: (row.language as string | null) ?? null,
      tags: (row.tags as string[] | null) ?? [],
      joinPolicy: String(row.joinPolicy),
      expiresAt: isoOrNull(row.expiresAt),
      scheduledEndAt: isoOrNull(row.scheduledEndAt),
      members: memberRows.map((member) => ({
        userId: String(member.userId),
        username: String(member.username),
        displayName: (member.displayName as string | null) ?? null,
        role: String(member.role),
        status: String(member.status),
        joinedAt: isoOrNull(member.joinedAt),
        leftAt: isoOrNull(member.leftAt),
      })),
    };
  }

  async function getEventOrThrow(eventId: string): Promise<AdminEventDetail> {
    const rows = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        select e.id, e.title, e.description, e.status::text as status, e.visibility::text as visibility,
               e.room_id as "roomId", r.name as "roomName",
               cu.username as "createdByUsername", cbu.username as "cancelledByUsername",
               e.starts_at as "startsAt", e.ends_at as "endsAt", e.timezone, e.capacity,
               (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'going') as "goingCount",
               (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'interested') as "interestedCount",
               e.cancelled_at as "cancelledAt", e.created_at as "createdAt"
        from events e
        left join rooms r on r.id = e.room_id
        left join users cu on cu.id = e.created_by_id
        left join users cbu on cbu.id = e.cancelled_by_id
        where e.id = ${eventId}::uuid
        limit 1
      `),
    );
    const row = rows[0];
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Event not found.');
    const rsvpRows = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        select er.user_id as "userId", u.username, p.display_name as "displayName",
               er.status::text as status, er.updated_at as "updatedAt"
        from event_rsvps er
        join users u on u.id = er.user_id
        left join profiles p on p.user_id = er.user_id
        where er.event_id = ${eventId}::uuid
        order by er.updated_at desc
      `),
    );
    return {
      id: String(row.id),
      title: String(row.title),
      status: String(row.status),
      visibility: String(row.visibility),
      roomId: (row.roomId as string | null) ?? null,
      roomName: (row.roomName as string | null) ?? null,
      createdByUsername: (row.createdByUsername as string | null) ?? null,
      startsAt: iso(row.startsAt),
      endsAt: iso(row.endsAt),
      timezone: String(row.timezone),
      capacity: row.capacity === null || row.capacity === undefined ? null : Number(row.capacity),
      goingCount: Number(row.goingCount),
      interestedCount: Number(row.interestedCount),
      cancelledAt: isoOrNull(row.cancelledAt),
      createdAt: iso(row.createdAt),
      description: String(row.description ?? ''),
      cancelledByUsername: (row.cancelledByUsername as string | null) ?? null,
      rsvps: rsvpRows.map((rsvp) => ({
        userId: String(rsvp.userId),
        username: String(rsvp.username),
        displayName: (rsvp.displayName as string | null) ?? null,
        status: String(rsvp.status),
        updatedAt: iso(rsvp.updatedAt),
      })),
    };
  }

  return {
    async listUsers(query: {
      q?: string;
      role?: string;
      status?: string;
      limit: number;
    }): Promise<AdminUserListItem[]> {
      const conditions = [sql`true`];
      if (query.q) {
        const term = likePattern(query.q);
        conditions.push(
          sql`(u.username ilike ${term} or u.email ilike ${term} or p.display_name ilike ${term})`,
        );
      }
      if (query.role) conditions.push(sql`u.role::text = ${query.role}`);
      if (query.status) conditions.push(sql`u.status::text = ${query.status}`);
      const rows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select u.id, u.username, p.display_name as "displayName", u.email,
                 u.role::text as role, u.status::text as status, p.avatar_url as "avatarUrl",
                 (select count(*)::int from account_restrictions ar
                    where ar.user_id = u.id and ar.lifted_at is null and ar.starts_at <= now()
                      and (ar.expires_at is null or ar.expires_at > now())) as "activeRestrictions",
                 (select count(*)::int from moderation_cases mc
                    where mc.subject_user_id = u.id
                      and mc.status::text in ('open', 'triaged', 'investigating', 'escalated')) as "openCases",
                 u.created_at as "createdAt", u.last_active_at as "lastActiveAt"
          from users u
          left join profiles p on p.user_id = u.id
          where ${sql.join(conditions, sql` and `)}
          order by u.created_at desc
          limit ${query.limit}
        `),
      );
      return rows.map((row) => ({
        id: String(row.id),
        username: String(row.username),
        displayName: (row.displayName as string | null) ?? null,
        email: String(row.email),
        role: row.role as AdminUserListItem['role'],
        status: row.status as AdminUserListItem['status'],
        avatarUrl: (row.avatarUrl as string | null) ?? null,
        activeRestrictions: Number(row.activeRestrictions),
        openCases: Number(row.openCases),
        createdAt: iso(row.createdAt),
        lastActiveAt: isoOrNull(row.lastActiveAt),
      }));
    },

    async getUserDetail(userId: string): Promise<AdminUserDetail> {
      const userRows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select u.id, u.email, u.username, u.role::text as role, u.status::text as status,
                 u.email_verified_at as "emailVerifiedAt", u.date_of_birth as "dateOfBirth",
                 u.age_assurance_status::text as "ageAssuranceStatus",
                 u.created_at as "createdAt", u.last_active_at as "lastActiveAt",
                 u.terms_version as "termsVersion", u.age_policy_version as "agePolicyVersion",
                 p.display_name as "displayName", p.bio, p.avatar_url as "avatarUrl",
                 p.country_code as "countryCode", p.city, p.timezone,
                 p.visibility::text as visibility, p.discoverable, p.created_at as "profileCreatedAt"
          from users u
          left join profiles p on p.user_id = u.id
          where u.id = ${userId}::uuid
          limit 1
        `),
      );
      const row = userRows[0];
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'User not found.');
      const restrictionRows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select ar.id, ar.type::text as type, ar.scopes, ar.reason, ar.starts_at as "startsAt",
                 ar.expires_at as "expiresAt", ar.lifted_at as "liftedAt", ar.created_at as "createdAt",
                 issuer.username as "issuedByUsername"
          from account_restrictions ar
          left join users issuer on issuer.id = ar.issued_by_id
          where ar.user_id = ${userId}::uuid
          order by ar.created_at desc
          limit 100
        `),
      );
      const now = Date.now();
      const restrictions: AdminRestrictionHistoryItem[] = restrictionRows.map((item) => {
        const startsAt = iso(item.startsAt);
        const expiresAt = isoOrNull(item.expiresAt);
        const liftedAt = isoOrNull(item.liftedAt);
        const historyStatus: AdminRestrictionHistoryItem['historyStatus'] = liftedAt
          ? 'lifted'
          : expiresAt && new Date(expiresAt).getTime() <= now
            ? 'expired'
            : new Date(startsAt).getTime() > now
              ? 'scheduled'
              : 'active';
        return {
          id: String(item.id),
          type: item.type as ActiveRestriction['type'],
          scopes: (item.scopes as string[] | null) ?? [],
          reason: String(item.reason),
          startsAt,
          expiresAt,
          createdAt: iso(item.createdAt),
          liftedAt,
          issuedByUsername: (item.issuedByUsername as string | null) ?? null,
          historyStatus,
        };
      });
      const caseRows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select mc.id, mc.status::text as status, mc.priority::text as priority, mc.summary,
                 mc.subject_user_id as "subjectUserId", su.username as "subjectUsername",
                 mc.assigned_moderator_id as "assignedModeratorId",
                 am.username as "assignedModeratorUsername",
                 (select count(*)::int from reports r where r.case_id = mc.id) as "reportCount",
                 (select array_agg(distinct r.category::text) from reports r where r.case_id = mc.id) as categories,
                 (select count(*)::int from appeals a where a.user_id = mc.subject_user_id
                    and a.status in ('submitted', 'under_review')) as "openAppeals",
                 mc.opened_at as "openedAt", mc.updated_at as "updatedAt", mc.closed_at as "closedAt"
          from moderation_cases mc
          left join users su on su.id = mc.subject_user_id
          left join users am on am.id = mc.assigned_moderator_id
          where mc.subject_user_id = ${userId}::uuid
          order by mc.opened_at desc
          limit 50
        `),
      );
      const cases: ModerationCaseListItem[] = caseRows.map((item) => ({
        id: String(item.id),
        status: item.status as ModerationCaseListItem['status'],
        priority: item.priority as ModerationCaseListItem['priority'],
        summary: String(item.summary),
        subjectUserId: (item.subjectUserId as string | null) ?? null,
        subjectUsername: (item.subjectUsername as string | null) ?? null,
        assignedModeratorId: (item.assignedModeratorId as string | null) ?? null,
        assignedModeratorUsername: (item.assignedModeratorUsername as string | null) ?? null,
        reportCount: Number(item.reportCount),
        categories: (item.categories as string[] | null) ?? [],
        openAppeals: Number(item.openAppeals),
        openedAt: iso(item.openedAt),
        updatedAt: iso(item.updatedAt),
        closedAt: isoOrNull(item.closedAt),
      }));
      const auditRows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select al.id, al.actor_id as "actorId", al.actor_role::text as "actorRole",
                 ac.username as "actorUsername", al.action, al.entity_type as "entityType",
                 al.entity_id as "entityId", al.metadata, al.created_at as "createdAt"
          from audit_logs al
          left join users ac on ac.id = al.actor_id
          where al.actor_id = ${userId}::uuid
             or al.entity_id = ${userId}
             or al.metadata->>'userId' = ${userId}
             or al.metadata->>'targetUserId' = ${userId}
             or al.metadata->>'reportedUserId' = ${userId}
             or al.entity_id in (select ar.id::text from account_restrictions ar where ar.user_id = ${userId}::uuid)
             or al.entity_id in (select mc.id::text from moderation_cases mc where mc.subject_user_id = ${userId}::uuid)
          order by al.id desc
          limit 50
        `),
      );
      const audits: AuditLogItem[] = auditRows.map((item) => ({
        id: Number(item.id),
        actorId: (item.actorId as string | null) ?? null,
        actorRole: (item.actorRole as string | null) ?? null,
        actorUsername: (item.actorUsername as string | null) ?? null,
        action: String(item.action),
        entityType: (item.entityType as string | null) ?? null,
        entityId: (item.entityId as string | null) ?? null,
        metadata: (item.metadata as Record<string, unknown> | null) ?? {},
        createdAt: iso(item.createdAt),
      }));
      const activeSessions = await count(
        sql`select count(*)::int as count from sessions
            where user_id = ${userId}::uuid and revoked_at is null and expires_at > now()`,
      );
      return {
        user: {
          id: String(row.id),
          email: String(row.email),
          username: String(row.username),
          role: row.role as AdminUserDetail['user']['role'],
          status: row.status as AdminUserDetail['user']['status'],
          emailVerifiedAt: isoOrNull(row.emailVerifiedAt),
          dateOfBirth: String(row.dateOfBirth).slice(0, 10),
          ageAssuranceStatus:
            row.ageAssuranceStatus as AdminUserDetail['user']['ageAssuranceStatus'],
          createdAt: iso(row.createdAt),
          lastActiveAt: isoOrNull(row.lastActiveAt),
          termsVersion: (row.termsVersion as string | null) ?? null,
          agePolicyVersion: (row.agePolicyVersion as string | null) ?? null,
        },
        profile: row.displayName
          ? {
              displayName: String(row.displayName),
              bio: String(row.bio ?? ''),
              avatarUrl: (row.avatarUrl as string | null) ?? null,
              countryCode: (row.countryCode as string | null) ?? null,
              city: (row.city as string | null) ?? null,
              timezone: (row.timezone as string | null) ?? null,
              visibility: row.visibility as NonNullable<AdminUserDetail['profile']>['visibility'],
              discoverable: Boolean(row.discoverable),
              createdAt: iso(row.profileCreatedAt),
            }
          : null,
        restrictions,
        cases,
        audits,
        activeSessions,
      };
    },

    async listRooms(query: {
      q?: string;
      status?: string;
      limit: number;
    }): Promise<AdminRoomListItem[]> {
      const conditions = [sql`true`];
      if (query.q) {
        const term = likePattern(query.q);
        conditions.push(sql`(r.name ilike ${term} or r.description ilike ${term})`);
      }
      if (query.status) conditions.push(sql`r.status::text = ${query.status}`);
      const rows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select r.id, r.name, r.slug, r.status::text as status, r.visibility::text as visibility,
                 r.kind::text as kind, r.is_locked as "isLocked", r.capacity,
                 (select count(*)::int from room_memberships rm where rm.room_id = r.id and rm.status = 'joined') as "memberCount",
                 ou.username as "ownerUsername", hu.username as "hostUsername",
                 r.scheduled_start_at as "scheduledStartAt", r.started_at as "startedAt",
                 r.ended_at as "endedAt", r.created_at as "createdAt"
          from rooms r
          left join users ou on ou.id = r.owner_id
          left join users hu on hu.id = r.host_id
          where ${sql.join(conditions, sql` and `)}
          order by r.created_at desc
          limit ${query.limit}
        `),
      );
      return rows.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        slug: String(row.slug),
        status: String(row.status),
        visibility: String(row.visibility),
        kind: String(row.kind),
        isLocked: Boolean(row.isLocked),
        capacity: Number(row.capacity),
        memberCount: Number(row.memberCount),
        ownerUsername: (row.ownerUsername as string | null) ?? null,
        hostUsername: (row.hostUsername as string | null) ?? null,
        scheduledStartAt: isoOrNull(row.scheduledStartAt),
        startedAt: isoOrNull(row.startedAt),
        endedAt: isoOrNull(row.endedAt),
        createdAt: iso(row.createdAt),
      }));
    },

    getRoomDetail: getRoomOrThrow,

    async closeRoom(
      actorId: string,
      actorRole: UserRole,
      roomId: string,
      reason: string,
      meta: RequestMeta,
    ): Promise<AdminRoomDetail> {
      const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
      if (!room) throw new AppError(ERROR_CODES.NOT_FOUND, 'Room not found.');
      if (['ended', 'cancelled', 'archived'].includes(room.status)) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This room is already closed.');
      }
      const now = new Date();
      const cancelledEvents = await db.transaction(async (tx) => {
        await tx
          .update(rooms)
          .set({ status: 'ended', endedAt: now, isLocked: true, updatedAt: now })
          .where(eq(rooms.id, roomId));
        const cancelled = await tx
          .update(eventsTable)
          .set({ status: 'cancelled', cancelledAt: now, cancelledById: actorId, updatedAt: now })
          .where(and(eq(eventsTable.roomId, roomId), eq(eventsTable.status, 'scheduled')))
          .returning({ id: eventsTable.id });
        return cancelled.length;
      });
      hub.emitToRoom(roomId, ROOM_SERVER_EVENTS.closed, {
        roomId,
        reason: 'admin_closed',
        at: now.toISOString(),
      });
      if (room.sfuRoomName) await livekit.endRoom(room.sfuRoomName);
      await writeAudit(db, {
        actorId,
        actorRole,
        action: 'admin.room_closed',
        entityType: 'room',
        entityId: roomId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: { reason, previousStatus: room.status, cancelledEvents },
      });
      return getRoomOrThrow(roomId);
    },

    async listEvents(query: {
      q?: string;
      status?: string;
      limit: number;
    }): Promise<AdminEventListItem[]> {
      const conditions = [sql`true`];
      if (query.q) {
        const term = likePattern(query.q);
        conditions.push(sql`(e.title ilike ${term} or e.description ilike ${term})`);
      }
      if (query.status) conditions.push(sql`e.status::text = ${query.status}`);
      const rows = rowsOf<Record<string, unknown>>(
        await db.execute(sql`
          select e.id, e.title, e.status::text as status, e.visibility::text as visibility,
                 e.room_id as "roomId", r.name as "roomName",
                 cu.username as "createdByUsername",
                 e.starts_at as "startsAt", e.ends_at as "endsAt", e.timezone, e.capacity,
                 (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'going') as "goingCount",
                 (select count(*)::int from event_rsvps er where er.event_id = e.id and er.status = 'interested') as "interestedCount",
                 e.cancelled_at as "cancelledAt", e.created_at as "createdAt"
          from events e
          left join rooms r on r.id = e.room_id
          left join users cu on cu.id = e.created_by_id
          where ${sql.join(conditions, sql` and `)}
          order by e.starts_at desc
          limit ${query.limit}
        `),
      );
      return rows.map((row) => ({
        id: String(row.id),
        title: String(row.title),
        status: String(row.status),
        visibility: String(row.visibility),
        roomId: (row.roomId as string | null) ?? null,
        roomName: (row.roomName as string | null) ?? null,
        createdByUsername: (row.createdByUsername as string | null) ?? null,
        startsAt: iso(row.startsAt),
        endsAt: iso(row.endsAt),
        timezone: String(row.timezone),
        capacity: row.capacity === null || row.capacity === undefined ? null : Number(row.capacity),
        goingCount: Number(row.goingCount),
        interestedCount: Number(row.interestedCount),
        cancelledAt: isoOrNull(row.cancelledAt),
        createdAt: iso(row.createdAt),
      }));
    },

    getEventDetail: getEventOrThrow,

    async cancelEvent(
      actorId: string,
      actorRole: UserRole,
      eventId: string,
      reason: string,
      meta: RequestMeta,
    ): Promise<AdminEventDetail> {
      const [event] = await db
        .select()
        .from(eventsTable)
        .where(eq(eventsTable.id, eventId))
        .limit(1);
      if (!event) throw new AppError(ERROR_CODES.NOT_FOUND, 'Event not found.');
      if (event.status === 'cancelled') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This event is already cancelled.');
      }
      const now = new Date();
      await db
        .update(eventsTable)
        .set({ status: 'cancelled', cancelledAt: now, cancelledById: actorId, updatedAt: now })
        .where(eq(eventsTable.id, eventId));
      const rsvps = rowsOf<{ userId: string }>(
        await db.execute(sql`
          select user_id as "userId" from event_rsvps
          where event_id = ${eventId}::uuid and status in ('going', 'interested')
        `),
      );
      const roomRows = event.roomId
        ? rowsOf<{ name: string }>(
            await db.execute(sql`select name from rooms where id = ${event.roomId}::uuid limit 1`),
          )
        : [];
      const roomName = roomRows[0]?.name ?? null;
      for (const rsvp of rsvps) {
        if (rsvp.userId === actorId) continue;
        try {
          await notifications.create({
            userId: rsvp.userId,
            type: 'event_cancelled',
            actorId,
            entityType: 'event',
            entityId: eventId,
            data: {
              eventId,
              title: event.title,
              roomId: event.roomId,
              roomName,
              startsAt: event.startsAt.toISOString(),
              reason,
            },
          });
        } catch {
          // Notification failure must not hide the cancellation.
        }
      }
      await writeAudit(db, {
        actorId,
        actorRole,
        action: 'admin.event_cancelled',
        entityType: 'event',
        entityId: eventId,
        ipHash: meta.ipHash,
        userAgent: meta.userAgent,
        metadata: {
          reason,
          previousStatus: event.status,
          title: event.title,
          notifiedRsvps: rsvps.length,
        },
      });
      return getEventOrThrow(eventId);
    },

    async getMetrics(): Promise<AdminMetrics> {
      const [
        usersTotal,
        usersActive,
        usersSuspended,
        usersNew,
        activeSessions,
        matchesTotal,
        matchesActive,
        callsTotal,
        callsActive,
        roomsTotal,
        roomsLive,
        roomsScheduled,
        eventsTotal,
        eventsUpcoming,
        reportsTotal,
        reportsOpen,
        casesTotal,
        casesOpen,
        appealsBacklog,
        activeRestrictions,
        database,
        redisCheck,
      ] = await Promise.all([
        count(sql`select count(*)::int as count from users where deleted_at is null`),
        count(
          sql`select count(*)::int as count from users where deleted_at is null and status = 'active'`,
        ),
        count(sql`select count(*)::int as count from users where status = 'suspended'`),
        count(
          sql`select count(*)::int as count from users
              where deleted_at is null and created_at > now() - interval '7 days'`,
        ),
        count(
          sql`select count(*)::int as count from sessions
              where revoked_at is null and expires_at > now()`,
        ),
        count(sql`select count(*)::int as count from matches`),
        count(sql`select count(*)::int as count from matches where status = 'active'`),
        count(sql`select count(*)::int as count from calls`),
        count(
          sql`select count(*)::int as count from calls where status in ('ringing', 'accepted')`,
        ),
        count(sql`select count(*)::int as count from rooms`),
        count(sql`select count(*)::int as count from rooms where status = 'live'`),
        count(sql`select count(*)::int as count from rooms where status = 'scheduled'`),
        count(sql`select count(*)::int as count from events`),
        count(
          sql`select count(*)::int as count from events
              where status in ('scheduled', 'live') and ends_at > now()`,
        ),
        count(sql`select count(*)::int as count from reports`),
        count(
          sql`select count(*)::int as count from reports
              where status in ('open', 'triaged', 'under_review')`,
        ),
        count(sql`select count(*)::int as count from moderation_cases`),
        count(
          sql`select count(*)::int as count from moderation_cases
              where status in ('open', 'triaged', 'investigating', 'escalated')`,
        ),
        count(
          sql`select count(*)::int as count from appeals
              where status in ('submitted', 'under_review')`,
        ),
        count(
          sql`select count(*)::int as count from account_restrictions
              where lifted_at is null and starts_at <= now()
                and (expires_at is null or expires_at > now())`,
        ),
        checkDatabaseHealth(pool, 3000),
        checkRedisHealth(redis ?? null, 2000),
      ]);
      const healthy = database.status === 'ok' && redisCheck.status !== 'fail';
      return {
        counts: {
          users: {
            total: usersTotal,
            active: usersActive,
            suspended: usersSuspended,
            newLast7Days: usersNew,
          },
          activeSessions,
          matches: { total: matchesTotal, active: matchesActive },
          calls: { total: callsTotal, active: callsActive },
          rooms: { total: roomsTotal, live: roomsLive, scheduled: roomsScheduled },
          events: { total: eventsTotal, upcoming: eventsUpcoming },
          reports: { total: reportsTotal, open: reportsOpen },
          cases: { total: casesTotal, open: casesOpen },
          appealsBacklog,
          activeRestrictions,
        },
        health: {
          status: healthy ? 'ok' : 'degraded',
          service: {
            name: 'kismet-api',
            version: config.APP_VERSION,
            environment: config.NODE_ENV,
            uptimeSeconds: Math.round(process.uptime()),
            timestamp: new Date().toISOString(),
          },
          checks: { database, redis: redisCheck },
          configuration: {
            ageAssuranceProvider: config.AGE_ASSURANCE_PROVIDER,
            liveKitEnabled: config.LIVEKIT_ENABLED,
            redisConfigured: redis !== null && redis !== undefined,
          },
        },
      };
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
