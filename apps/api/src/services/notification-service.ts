import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  ERROR_CODES,
  type NotificationDto,
  type NotificationListResponse,
  type NotificationType,
  type OnlineStatus,
  type OwnPreferences,
  type PersonSummary,
} from '@kismet/shared';
import { MESSAGE_SERVER_EVENTS } from '@kismet/realtime';
import { notifications, userPreferences, type Database } from '@kismet/database';
import type { NotificationPreferencesInput } from '@kismet/validation';
import type { RealtimeBus } from '../realtime-bus.js';
import { AppError } from '../errors.js';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

type PrefKey =
  | 'notifyFriendRequests'
  | 'notifyMessages'
  | 'notifyReconnects'
  | 'notifySecurity'
  | 'notifyRoomInvites'
  | 'notifyEventReminders'
  | 'notifyModeration';

function preferenceFor(type: NotificationType): PrefKey | null {
  switch (type) {
    case 'friend_request':
    case 'friend_accepted':
      return 'notifyFriendRequests';
    case 'message':
      return 'notifyMessages';
    case 'matchmaking_reconnect':
      return 'notifyReconnects';
    case 'security':
    case 'account':
      return 'notifySecurity';
    case 'moderation':
      return 'notifyModeration';
    case 'room_invite':
      return 'notifyRoomInvites';
    case 'event_reminder':
    case 'event_cancelled':
      return 'notifyEventReminders';
    default:
      return null;
  }
}

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const [createdAt, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    if (!createdAt || !id) return null;
    if (Number.isNaN(new Date(createdAt).getTime())) return null;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return { createdAt, id };
  } catch {
    return null;
  }
}

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  actorId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  data?: Record<string, unknown>;
  expiresAt?: Date | null;
}

interface NotificationRow {
  id: string;
  type: NotificationType;
  actorId: string | null;
  entityType: string | null;
  entityId: string | null;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
  actorUsername: string | null;
  actorDisplayName: string | null;
  actorAvatarUrl: string | null;
  actorShowOnline: boolean | null;
  actorLastActiveAt: string | null;
  actorStatus: string | null;
}

function mapNotification(row: NotificationRow): NotificationDto {
  let actor: PersonSummary | null = null;
  if (row.actorId && row.actorUsername && row.actorDisplayName && row.actorStatus === 'active') {
    const onlineStatus: OnlineStatus =
      row.actorShowOnline &&
      row.actorLastActiveAt &&
      Date.now() - new Date(row.actorLastActiveAt).getTime() <= ONLINE_WINDOW_MS
        ? 'online'
        : 'offline';
    actor = {
      id: row.actorId,
      username: row.actorUsername,
      displayName: row.actorDisplayName,
      avatarUrl: row.actorAvatarUrl,
      onlineStatus,
    };
  }
  return {
    id: row.id,
    type: row.type,
    actor,
    entityType: row.entityType,
    entityId: row.entityId,
    data: row.data ?? {},
    readAt: row.readAt ? new Date(row.readAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}

export function createNotificationService(deps: { db: Database; hub: RealtimeBus }) {
  const { db, hub } = deps;

  async function getDto(id: string): Promise<NotificationDto | null> {
    const rows = rowsOf<NotificationRow>(
      await db.execute(sql`
        select n.id, n.type, n.actor_id as "actorId", n.entity_type as "entityType",
               n.entity_id as "entityId", n.data, n.read_at as "readAt", n.created_at as "createdAt",
               u.username as "actorUsername", pa.display_name as "actorDisplayName",
               pa.avatar_url as "actorAvatarUrl", pa.show_online_status as "actorShowOnline",
               u.last_active_at as "actorLastActiveAt", u.status as "actorStatus"
        from notifications n
        left join users u on u.id = n.actor_id
        left join profiles pa on pa.user_id = u.id
        where n.id = ${id}::uuid
        limit 1
      `),
    );
    return rows[0] ? mapNotification(rows[0]) : null;
  }

  return {
    /** Creates a notification unless the member disabled that category. Pushes over Socket.IO. */
    async create(input: CreateNotificationInput): Promise<NotificationDto | null> {
      const key = preferenceFor(input.type);
      const [prefs] = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, input.userId))
        .limit(1);
      if (key && prefs && prefs[key] === false) return null;
      const [row] = await db
        .insert(notifications)
        .values({
          userId: input.userId,
          type: input.type,
          actorId: input.actorId ?? null,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          data: input.data ?? {},
          expiresAt: input.expiresAt ?? null,
        })
        .returning();
      if (!row) return null;
      const dto = await getDto(row.id);
      if (dto) hub.emitToUser(input.userId, MESSAGE_SERVER_EVENTS.notification, dto);
      return dto;
    },

    async list(
      userId: string,
      options: { limit: number; cursor?: string },
    ): Promise<NotificationListResponse> {
      const cursor = options.cursor ? decodeCursor(options.cursor) : null;
      const cursorClause = cursor
        ? sql`and (n.created_at, n.id) < (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)`
        : sql``;
      const rows = rowsOf<NotificationRow>(
        await db.execute(sql`
          select n.id, n.type, n.actor_id as "actorId", n.entity_type as "entityType",
                 n.entity_id as "entityId", n.data, n.read_at as "readAt", n.created_at as "createdAt",
                 u.username as "actorUsername", pa.display_name as "actorDisplayName",
                 pa.avatar_url as "actorAvatarUrl", pa.show_online_status as "actorShowOnline",
                 u.last_active_at as "actorLastActiveAt", u.status as "actorStatus"
          from notifications n
          left join users u on u.id = n.actor_id
          left join profiles pa on pa.user_id = u.id
          where n.user_id = ${userId}::uuid
            and (n.expires_at is null or n.expires_at > now())
            ${cursorClause}
          order by n.created_at desc, n.id desc
          limit ${options.limit + 1}
        `),
      );
      const page = rows.slice(0, options.limit);
      const last = page[page.length - 1];
      const unreadRows = rowsOf<{ count: number }>(
        await db.execute(sql`
          select count(*)::int as count from notifications
          where user_id = ${userId}::uuid and read_at is null
            and (expires_at is null or expires_at > now())
        `),
      );
      return {
        notifications: page.map(mapNotification),
        unreadCount: Number(unreadRows[0]?.count ?? 0),
        nextCursor:
          rows.length > options.limit && last
            ? encodeCursor(new Date(last.createdAt).toISOString(), last.id)
            : null,
      };
    },

    async unreadCount(userId: string): Promise<number> {
      const rows = rowsOf<{ count: number }>(
        await db.execute(sql`
          select count(*)::int as count from notifications
          where user_id = ${userId}::uuid and read_at is null
            and (expires_at is null or expires_at > now())
        `),
      );
      return Number(rows[0]?.count ?? 0);
    },

    async markRead(userId: string, notificationId: string): Promise<NotificationDto> {
      const [updated] = await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.id, notificationId),
            eq(notifications.userId, userId),
            isNull(notifications.readAt),
          ),
        )
        .returning({ id: notifications.id });
      if (!updated) {
        const [existing] = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
          .limit(1);
        if (!existing) throw new AppError(ERROR_CODES.NOT_FOUND, 'Notification not found.');
      }
      const dto = await getDto(notificationId);
      if (!dto) throw new AppError(ERROR_CODES.NOT_FOUND, 'Notification not found.');
      return dto;
    },

    async markAllRead(userId: string): Promise<{ updated: number }> {
      const updated = await db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
        .returning({ id: notifications.id });
      return { updated: updated.length };
    },

    async updatePreferences(
      userId: string,
      input: NotificationPreferencesInput,
    ): Promise<OwnPreferences> {
      await db
        .update(userPreferences)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(userPreferences.userId, userId));
      const [prefs] = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, userId))
        .limit(1);
      if (!prefs) throw new AppError(ERROR_CODES.NOT_FOUND, 'Preferences not found.');
      return {
        theme: prefs.theme,
        locale: prefs.locale,
        dmPolicy: prefs.dmPolicy,
        friendRequestPolicy: prefs.friendRequestPolicy,
        roomInvitePolicy: prefs.roomInvitePolicy,
        allowDiscovery: prefs.allowDiscovery,
        notifyFriendRequests: prefs.notifyFriendRequests,
        notifyMessages: prefs.notifyMessages,
        notifyRoomInvites: prefs.notifyRoomInvites,
        notifyEventReminders: prefs.notifyEventReminders,
        notifyModeration: prefs.notifyModeration,
        notifySecurity: prefs.notifySecurity,
        notifyProductUpdates: prefs.notifyProductUpdates,
        notifyReconnects: prefs.notifyReconnects,
      };
    },

    /** Used for coalescing: is there already an unread notification for this entity? */
    async hasUnreadForEntity(
      userId: string,
      type: NotificationType,
      entityType: string,
      entityId: string,
    ): Promise<boolean> {
      const [row] = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(
          and(
            eq(notifications.userId, userId),
            eq(notifications.type, type),
            eq(notifications.entityType, entityType),
            eq(notifications.entityId, entityId),
            isNull(notifications.readAt),
          ),
        )
        .limit(1);
      return Boolean(row);
    },
  };
}

export type NotificationService = ReturnType<typeof createNotificationService>;
