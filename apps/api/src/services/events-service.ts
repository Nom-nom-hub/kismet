import { eq, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  ROOM_LIMITS,
  type EventListResponse,
  type EventSummary,
} from '@kismet/shared';
import { eventRsvps, events as eventsTable } from '@kismet/database';
import type {
  CreateEventInput,
  EventListQuery,
  EventRsvpInput,
  UpdateEventInput,
} from '@kismet/validation';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import type { NotificationService } from './notification-service.js';
import type { SocialService } from './social-service.js';
import type { RoomsService } from './rooms-service.js';
import {
  decodeCursor,
  encodeCursor,
  mapEventRow,
  rowsOf,
  toIso,
  type EventRow,
} from './room-events-mappers.js';

export interface EventsServiceDeps {
  ctx: AppContext;
  social: SocialService;
  notifications: NotificationService;
  rooms: RoomsService;
  leadMinutes?: number;
}

export interface EventDetailDto extends EventSummary {
  goingUserIds?: string[];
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

function visibilityClause(meId: string) {
  return sql`(
    (
      e.visibility = 'public' and r.visibility = 'public'
      and r.status in ('draft', 'scheduled', 'live')
      and (r.expires_at is null or r.expires_at > now())
      and not exists (
        select 1 from blocks b
        where (b.blocker_id = ${meId}::uuid and b.blocked_id in (r.owner_id, r.host_id))
           or (b.blocked_id = ${meId}::uuid and b.blocker_id in (r.owner_id, r.host_id))
      )
    )
    or exists (
      select 1 from room_memberships rm
      where rm.room_id = r.id and rm.user_id = ${meId}::uuid and rm.status = 'joined'
    )
    or e.created_by_id = ${meId}::uuid
  )`;
}

export function createEventsService(deps: EventsServiceDeps) {
  const { ctx, notifications, rooms } = deps;
  const { db } = ctx;
  const leadMinutes = deps.leadMinutes ?? ctx.config.EVENT_REMINDER_LEAD_MINUTES;

  function mapRow(row: EventRow, meId: string): EventSummary {
    return mapEventRow(row, meId);
  }

  async function loadEventSummary(meId: string, eventId: string): Promise<EventSummary> {
    const rows = rowsOf<EventRow>(
      await db.execute(sql`
        ${eventSelect(meId)}
        where e.id = ${eventId}::uuid and ${visibilityClause(meId)}
        limit 1
      `),
    );
    const row = rows[0];
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Event not found.');
    return mapRow(row, meId);
  }

  async function loadRawEvent(eventId: string) {
    const [row] = await db.select().from(eventsTable).where(eq(eventsTable.id, eventId)).limit(1);
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Event not found.');
    return row;
  }

  const service = {
    async listEvents(meId: string, query: EventListQuery): Promise<EventListResponse> {
      if (query.scope === 'room' && !query.roomId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'roomId is required to list room events.');
      }
      const cursor = decodeCursor(query.cursor);
      const conditions = [visibilityClause(meId)];
      if (query.scope === 'upcoming') {
        conditions.push(sql`e.status in ('scheduled', 'live')`, sql`e.ends_at > now()`);
      } else if (query.scope === 'mine') {
        conditions.push(sql`(
          e.created_by_id = ${meId}::uuid
          or exists (
            select 1 from event_rsvps er
            where er.event_id = e.id and er.user_id = ${meId}::uuid and er.status in ('going', 'interested')
          )
        )`);
      } else {
        conditions.push(sql`e.room_id = ${query.roomId}::uuid`);
      }
      if (query.q) {
        const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        conditions.push(sql`(e.title ilike ${like} or e.description ilike ${like})`);
      }
      if (cursor) {
        conditions.push(
          sql`(e.starts_at, e.id) > (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)`,
        );
      }
      const rows = rowsOf<EventRow>(
        await db.execute(sql`
          ${eventSelect(meId)}
          where ${sql.join(conditions, sql` and `)}
          order by e.starts_at asc, e.id asc
          limit ${query.limit + 1}
        `),
      );
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const last = page[page.length - 1];
      return {
        events: page.map((row) => mapRow(row, meId)),
        nextCursor: hasMore && last ? encodeCursor(toIso(last.startsAt), last.id) : null,
      };
    },

    async getEvent(meId: string, eventId: string): Promise<EventDetailDto> {
      const event = await loadEventSummary(meId, eventId);
      const going = rowsOf<{ userId: string }>(
        await db.execute(sql`
          select user_id as "userId" from event_rsvps
          where event_id = ${eventId}::uuid and status = 'going'
          order by updated_at asc
        `),
      );
      return { ...event, goingUserIds: going.map((r) => r.userId) };
    },

    async createEvent(
      meId: string,
      input: CreateEventInput,
      _meta?: unknown,
    ): Promise<EventDetailDto> {
      const startsAt = new Date(input.startsAt);
      const durationMinutes = input.durationMinutes ?? ROOM_LIMITS.eventDefaultDurationMinutes;
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
      if (endsAt.getTime() <= Date.now()) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Events must end in the future.');
      }
      let roomId = input.roomId ?? null;
      if (input.createRoom) {
        const view = await rooms.createRoom(meId, {
          name: input.createRoom.name,
          description: input.createRoom.description ?? '',
          category: input.createRoom.category ?? null,
          language: input.createRoom.language ?? null,
          tags: input.createRoom.tags ?? [],
          interests: input.createRoom.interests ?? [],
          visibility: input.createRoom.visibility,
          ...(input.createRoom.joinPolicy ? { joinPolicy: input.createRoom.joinPolicy } : {}),
          kind: 'scheduled',
          capacity: input.createRoom.capacity,
          isTemporary: false,
          expiresAt: null,
          scheduledStartAt: startsAt.toISOString(),
          scheduledEndAt: endsAt.toISOString(),
        });
        roomId = view.id;
      } else if (roomId) {
        const view = await rooms.getRoom(meId, roomId);
        if (!view.myRole || view.myRole === 'participant') {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'Only the room host or a moderator can schedule events for this room.',
          );
        }
        if (!['draft', 'scheduled', 'live'].includes(view.status)) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This room has ended.');
        }
      }
      const [created] = await db
        .insert(eventsTable)
        .values({
          roomId,
          createdById: meId,
          title: input.title,
          description: input.description ?? '',
          startsAt,
          endsAt,
          timezone: input.timezone,
          visibility: input.visibility,
          status: 'scheduled',
          capacity: input.capacity ?? null,
        })
        .returning();
      if (!created) throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Event could not be created.');
      return service.getEvent(meId, created.id);
    },

    async updateEvent(
      meId: string,
      eventId: string,
      input: UpdateEventInput,
    ): Promise<EventDetailDto> {
      const event = await loadRawEvent(eventId);
      const detail = await service.getDetailForManage(meId, eventId);
      if (!detail.canManage) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Only the host or a room moderator can edit this event.',
        );
      }
      if (event.status === 'cancelled' || event.status === 'ended') {
        throw new AppError(ERROR_CODES.CONFLICT, 'This event can no longer be edited.');
      }
      const startsAt = input.startsAt ? new Date(input.startsAt) : event.startsAt;
      const durationMinutes =
        input.durationMinutes ??
        Math.max(15, Math.round((event.endsAt.getTime() - event.startsAt.getTime()) / 60_000));
      const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
      if (endsAt.getTime() <= Date.now()) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Events must end in the future.');
      }
      const capacity = input.capacity !== undefined ? input.capacity : event.capacity;
      if (capacity !== null && capacity !== undefined) {
        const going = rowsOf<{ count: number }>(
          await db.execute(sql`
            select count(*)::int as count from event_rsvps where event_id = ${eventId}::uuid and status = 'going'
          `),
        );
        if (capacity < Number(going[0]?.count ?? 0)) {
          throw new AppError(
            ERROR_CODES.CONFLICT,
            'Capacity cannot be below the number of going RSVPs.',
          );
        }
      }
      const timeChanged = startsAt.getTime() !== event.startsAt.getTime();
      await db
        .update(eventsTable)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
          ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
          startsAt,
          endsAt,
          capacity: capacity ?? null,
          ...(timeChanged ? { reminderSentAt: null } : {}),
          updatedAt: new Date(),
        })
        .where(eq(eventsTable.id, eventId));
      return service.getEvent(meId, eventId);
    },

    async getDetailForManage(meId: string, eventId: string): Promise<EventSummary> {
      return loadEventSummary(meId, eventId);
    },

    async rsvp(meId: string, eventId: string, input: EventRsvpInput): Promise<EventDetailDto> {
      const detail = await loadEventSummary(meId, eventId);
      if (detail.status === 'cancelled' || detail.cancelledAt) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This event was cancelled.');
      }
      const raw = await loadRawEvent(eventId);
      if (raw.endsAt.getTime() <= Date.now()) {
        throw new AppError(ERROR_CODES.CONFLICT, 'This event has ended.');
      }
      if (input.status === 'going' && detail.capacity !== null) {
        const going = rowsOf<{ count: number }>(
          await db.execute(sql`
            select count(*)::int as count from event_rsvps
            where event_id = ${eventId}::uuid and status = 'going' and user_id <> ${meId}::uuid
          `),
        );
        if (Number(going[0]?.count ?? 0) >= detail.capacity) {
          throw new AppError(ERROR_CODES.CONFLICT, 'This event is full.');
        }
      }
      await db
        .insert(eventRsvps)
        .values({ eventId, userId: meId, status: input.status })
        .onConflictDoUpdate({
          target: [eventRsvps.eventId, eventRsvps.userId],
          set: { status: input.status, updatedAt: new Date() },
        });
      return service.getEvent(meId, eventId);
    },

    async cancelEvent(meId: string, eventId: string): Promise<EventDetailDto> {
      const event = await loadRawEvent(eventId);
      const detail = await loadEventSummary(meId, eventId);
      if (!detail.canManage) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Only the host or a room moderator can cancel this event.',
        );
      }
      if (event.status === 'cancelled') return service.getEvent(meId, eventId);
      await db
        .update(eventsTable)
        .set({
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledById: meId,
          updatedAt: new Date(),
        })
        .where(eq(eventsTable.id, eventId));
      const rsvps = rowsOf<{ userId: string }>(
        await db.execute(sql`
          select user_id as "userId" from event_rsvps
          where event_id = ${eventId}::uuid and status in ('going', 'interested')
        `),
      );
      let roomName: string | null = null;
      if (event.roomId) {
        try {
          const room = await rooms.getRoom(meId, event.roomId);
          roomName = room.name;
        } catch {
          roomName = null;
        }
      }
      for (const row of rsvps) {
        if (row.userId === meId) continue;
        await notifications.create({
          userId: row.userId,
          type: 'event_cancelled',
          actorId: meId,
          entityType: 'event',
          entityId: eventId,
          data: {
            eventId,
            title: event.title,
            roomId: event.roomId,
            roomName,
            startsAt: event.startsAt.toISOString(),
          },
        });
      }
      return service.getEvent(meId, eventId);
    },

    async runReminderSweep(): Promise<number> {
      const due = rowsOf<{
        id: string;
        title: string;
        roomId: string | null;
        startsAt: Date;
      }>(
        await db.execute(sql`
          update events e
          set reminder_sent_at = now()
          where e.status = 'scheduled'
            and e.reminder_sent_at is null
            and e.starts_at > now()
            and e.starts_at <= now() + (${leadMinutes} * interval '1 minute')
            and (e.room_id is null or exists (
              select 1 from rooms r where r.id = e.room_id and r.status in ('draft', 'scheduled', 'live')
                and (r.expires_at is null or r.expires_at > now())
            ))
          returning e.id, e.title, e.room_id as "roomId", e.starts_at as "startsAt"
        `),
      );
      for (const event of due) {
        const rsvps = rowsOf<{ userId: string }>(
          await db.execute(sql`
            select user_id as "userId" from event_rsvps
            where event_id = ${event.id}::uuid and status in ('going', 'interested')
          `),
        );
        for (const row of rsvps) {
          await notifications.create({
            userId: row.userId,
            type: 'event_reminder',
            actorId: null,
            entityType: 'event',
            entityId: event.id,
            data: {
              eventId: event.id,
              title: event.title,
              roomId: event.roomId,
              startsAt: new Date(event.startsAt).toISOString(),
              leadMinutes,
            },
          });
        }
      }
      return due.length;
    },

    leadMinutes,
  };

  return service;
}

export type EventsService = ReturnType<typeof createEventsService>;
