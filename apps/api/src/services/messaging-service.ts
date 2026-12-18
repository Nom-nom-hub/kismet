import { and, eq, sql } from 'drizzle-orm';
import { ERROR_CODES, LIMITS, PAGINATION } from '@kismet/shared';
import { MESSAGE_SERVER_EVENTS, type SignalingError } from '@kismet/realtime';
import { directConversationKey, normalizeMessageBody } from '@kismet/messaging';
import type { ReportCategory } from '@kismet/moderation';
import {
  conversationParticipants,
  conversations,
  messageReactions,
  messages,
  profiles,
  userPreferences,
  type Database,
} from '@kismet/database';
import type { RequestMeta } from '../context.js';
import { AppError } from '../errors.js';
import type { RealtimeBus } from '../realtime-bus.js';
import { writeAudit } from './audit.js';
import type { NotificationService } from './notification-service.js';
import type { SocialService } from './social-service.js';
import type { TrustService } from './trust-service.js';
import type {
  ConversationListResponse,
  ConversationSummary,
  MessageDto,
  MessageListResponse,
  MessageReactionSummary,
  PersonSummary,
} from '@kismet/shared';

function rowsOf<T>(result: unknown): T[] {
  return (result as { rows?: T[] }).rows ?? [];
}

export class MessagingError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'MessagingError';
    this.code = code;
  }
}

function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(`${createdAt}|${id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): { createdAt: string; id: string } | null {
  if (!cursor) return null;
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

const MIME_PREVIEW_MAX = 140;

interface MessageRow {
  id: string;
  conversationId: string;
  senderId: string | null;
  kind: 'text' | 'system';
  body: string;
  replyToId: string | null;
  editedAt: string | Date | null;
  deletedAt: string | Date | null;
  createdAt: string | Date;
}

interface ConversationRow {
  id: string;
  lastMessageAt: string | Date | null;
  createdAt: string | Date;
  peerId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  showOnline: boolean;
  lastActiveAt: string | Date | null;
  lastReadAt: string | Date | null;
  isMuted: boolean;
  lastMessageId: string | null;
  lastMessageSenderId: string | null;
  lastMessageBody: string | null;
  lastMessageDeletedAt: string | Date | null;
  lastMessageCreatedAt: string | Date | null;
  unreadCount: number;
}

export interface MessagingServiceDeps {
  db: Database;
  hub: RealtimeBus;
  social: SocialService;
  notifications: NotificationService;
  trust?: Pick<TrustService, 'createReport'>;
  rateLimits?: { sendsPerWindow: number; sendsWindowMs: number };
}

export function createMessagingService(deps: MessagingServiceDeps) {
  const { db, hub, social, notifications } = deps;
  const rateLimits = deps.rateLimits ?? { sendsPerWindow: 20, sendsWindowMs: 10_000 };
  const sendBuckets = new Map<string, number[]>();

  function allowSend(userId: string): boolean {
    const now = Date.now();
    const list = sendBuckets.get(userId) ?? [];
    while (list.length > 0 && (list[0] ?? 0) <= now - rateLimits.sendsWindowMs) list.shift();
    if (list.length >= rateLimits.sendsPerWindow) {
      sendBuckets.set(userId, list);
      return false;
    }
    list.push(now);
    sendBuckets.set(userId, list);
    return true;
  }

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

  async function assertParticipant(conversationId: string, userId: string) {
    const [row] = await db
      .select()
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);
    if (!row || row.leftAt) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'You are not a participant in this conversation.');
    }
    return row;
  }

  async function peerIdFor(conversationId: string, userId: string): Promise<string> {
    const rows = rowsOf<{ userId: string }>(
      await db.execute(sql`
        select user_id as "userId" from conversation_participants
        where conversation_id = ${conversationId}::uuid
          and user_id <> ${userId}::uuid and left_at is null
        limit 1
      `),
    );
    const peerId = rows[0]?.userId;
    if (!peerId) throw new AppError(ERROR_CODES.NOT_FOUND, 'Conversation not found.');
    return peerId;
  }

  async function assertCanMessage(meId: string, peerId: string): Promise<void> {
    const peer = await social.loadPerson(peerId).catch(() => null);
    if (!peer || peer.status !== 'active') {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
    }
    if (await social.isBlockedEitherWay(meId, peerId)) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot message this member.');
    }
    if (await social.isRestricted(meId, 'messaging')) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Your account cannot send messages right now.');
    }
    if (await social.isRestricted(peerId, 'messaging')) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'This member cannot receive messages right now.');
    }
    const [prefs] = await db
      .select({
        dmPolicy: userPreferences.dmPolicy,
        visible: profiles.visibility,
      })
      .from(userPreferences)
      .innerJoin(profiles, eq(profiles.userId, userPreferences.userId))
      .where(eq(userPreferences.userId, peerId))
      .limit(1);
    const dmPolicy = prefs?.dmPolicy ?? 'friends';
    if (dmPolicy === 'nobody') {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'This member is not accepting messages.');
    }
    if (dmPolicy === 'friends' && !(await social.areFriends(meId, peerId))) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'You can only message this member after you become friends.',
      );
    }
  }

  function mapPersonFromConversation(row: ConversationRow): PersonSummary {
    return {
      id: row.peerId,
      username: row.username,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      onlineStatus: social.statusFrom(row.lastActiveAt, row.showOnline),
    };
  }

  function mapConversation(row: ConversationRow): ConversationSummary {
    const deleted = Boolean(row.lastMessageDeletedAt);
    return {
      id: row.id,
      peer: mapPersonFromConversation(row),
      lastMessage: row.lastMessageId
        ? {
            id: row.lastMessageId,
            senderId: row.lastMessageSenderId,
            preview: deleted
              ? 'Message deleted'
              : (row.lastMessageBody ?? '').slice(0, MIME_PREVIEW_MAX),
            createdAt: new Date(row.lastMessageCreatedAt ?? row.createdAt).toISOString(),
            deleted,
          }
        : null,
      lastMessageAt: row.lastMessageAt ? new Date(row.lastMessageAt).toISOString() : null,
      unreadCount: Number(row.unreadCount ?? 0),
      lastReadAt: row.lastReadAt ? new Date(row.lastReadAt).toISOString() : null,
      isMuted: row.isMuted,
    };
  }

  async function getConversationSummary(
    meId: string,
    conversationId: string,
  ): Promise<ConversationSummary> {
    await assertParticipant(conversationId, meId);
    const rows = rowsOf<ConversationRow>(
      await db.execute(sql`
        select c.id, c.last_message_at as "lastMessageAt", c.created_at as "createdAt",
               other.user_id as "peerId", u.username, p.display_name as "displayName",
               p.avatar_url as "avatarUrl", p.show_online_status as "showOnline",
               u.last_active_at as "lastActiveAt", cp.last_read_at as "lastReadAt",
               cp.is_muted as "isMuted",
               lm.id as "lastMessageId", lm.sender_id as "lastMessageSenderId",
               lm.body as "lastMessageBody", lm.deleted_at as "lastMessageDeletedAt",
               lm.created_at as "lastMessageCreatedAt",
               (select count(*)::int from messages m2
                 where m2.conversation_id = c.id and m2.sender_id <> ${meId}::uuid
                   and m2.created_at > coalesce(cp.last_read_at, 'epoch'::timestamptz)) as "unreadCount"
        from conversations c
        join conversation_participants cp on cp.conversation_id = c.id and cp.user_id = ${meId}::uuid and cp.left_at is null
        join conversation_participants other on other.conversation_id = c.id and other.user_id <> cp.user_id and other.left_at is null
        join users u on u.id = other.user_id
        join profiles p on p.user_id = u.id
        left join lateral (
          select m.id, m.sender_id, m.body, m.deleted_at, m.created_at
          from messages m where m.conversation_id = c.id
          order by m.created_at desc, m.id desc limit 1
        ) lm on true
        where c.id = ${conversationId}::uuid
        limit 1
      `),
    );
    const row = rows[0];
    if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Conversation not found.');
    return mapConversation(row);
  }

  async function loadReactionSummaries(
    messageIds: string[],
    meId: string,
  ): Promise<Map<string, MessageReactionSummary[]>> {
    const map = new Map<string, MessageReactionSummary[]>();
    if (messageIds.length === 0) return map;
    const rows = rowsOf<{ messageId: string; emoji: string; userId: string }>(
      await db.execute(sql`
        select message_id as "messageId", emoji, user_id as "userId"
        from message_reactions
        where message_id in (${sql.join(
          messageIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
        order by created_at asc
      `),
    );
    for (const row of rows) {
      const list = map.get(row.messageId) ?? [];
      let entry = list.find((item) => item.emoji === row.emoji);
      if (!entry) {
        entry = { emoji: row.emoji, count: 0, reactedByMe: false, userIds: [] };
        list.push(entry);
      }
      entry.count += 1;
      entry.userIds.push(row.userId);
      if (row.userId === meId) entry.reactedByMe = true;
      map.set(row.messageId, list);
    }
    return map;
  }

  function mapMessage(
    row: MessageRow,
    reactions: MessageReactionSummary[],
    readByPeer: boolean,
    clientId?: string,
  ): MessageDto {
    const deleted = Boolean(row.deletedAt);
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      body: deleted ? '' : row.body,
      kind: row.kind,
      replyToId: row.replyToId,
      editedAt: row.editedAt ? new Date(row.editedAt).toISOString() : null,
      deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
      createdAt: new Date(row.createdAt).toISOString(),
      deleted,
      reactions,
      readByPeer,
      ...(clientId ? { clientId } : {}),
    };
  }

  async function fetchMessageRow(messageId: string): Promise<MessageRow | null> {
    const rows = rowsOf<MessageRow>(
      await db.execute(sql`
        select id, conversation_id as "conversationId", sender_id as "senderId", kind::text as kind,
               body, reply_to_id as "replyToId", edited_at as "editedAt", deleted_at as "deletedAt",
               created_at as "createdAt"
        from messages where id = ${messageId}::uuid limit 1
      `),
    );
    return rows[0] ?? null;
  }

  async function peerLastReadAt(conversationId: string, peerId: string): Promise<Date | null> {
    const rows = rowsOf<{ lastReadAt: string | null }>(
      await db.execute(sql`
        select last_read_at as "lastReadAt" from conversation_participants
        where conversation_id = ${conversationId}::uuid and user_id = ${peerId}::uuid
      `),
    );
    return rows[0]?.lastReadAt ? new Date(rows[0].lastReadAt) : null;
  }

  async function buildMessageDto(
    meId: string,
    row: MessageRow,
    peerReadAt: Date | null,
  ): Promise<MessageDto> {
    const reactions = (await loadReactionSummaries([row.id], meId)).get(row.id) ?? [];
    const readByPeer = Boolean(
      row.senderId === meId &&
      peerReadAt &&
      peerReadAt.getTime() >= new Date(row.createdAt).getTime(),
    );
    return mapMessage(row, reactions, readByPeer);
  }

  return {
    async createConversation(meId: string, username: string): Promise<ConversationSummary> {
      const rows = rowsOf<{ id: string; status: string; deletedAt: string | null }>(
        await db.execute(sql`
          select id, status::text as status, deleted_at as "deletedAt" from users where username = ${username} limit 1
        `),
      );
      const target = rows[0];
      if (!target || target.status !== 'active' || target.deletedAt) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Member not found.');
      }
      if (target.id === meId) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'You cannot message yourself.');
      }
      await assertCanMessage(meId, target.id);
      const directKey = directConversationKey(meId, target.id);
      const [existing] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.directKey, directKey))
        .limit(1);
      let conversationId = existing?.id;
      if (!conversationId) {
        const [inserted] = await db
          .insert(conversations)
          .values({ kind: 'direct', directKey, createdById: meId })
          .onConflictDoNothing()
          .returning({ id: conversations.id });
        if (inserted) {
          conversationId = inserted.id;
          await db
            .insert(conversationParticipants)
            .values([
              { conversationId, userId: meId },
              { conversationId, userId: target.id },
            ])
            .onConflictDoNothing();
        } else {
          const [again] = await db
            .select({ id: conversations.id })
            .from(conversations)
            .where(eq(conversations.directKey, directKey))
            .limit(1);
          conversationId = again?.id;
        }
      }
      if (!conversationId) throw new Error('Could not create conversation');
      return getConversationSummary(meId, conversationId);
    },

    async listConversations(
      meId: string,
      options: { limit?: number; cursor?: string } = {},
    ): Promise<ConversationListResponse> {
      const limit = Math.min(options.limit ?? 20, PAGINATION.maxLimit);
      const cursor = decodeCursor(options.cursor);
      const cursorClause = cursor
        ? sql`and (coalesce(c.last_message_at, c.created_at), c.id) < (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)`
        : sql``;
      const rows = rowsOf<ConversationRow>(
        await db.execute(sql`
          select c.id, c.last_message_at as "lastMessageAt", c.created_at as "createdAt",
                 other.user_id as "peerId", u.username, p.display_name as "displayName",
                 p.avatar_url as "avatarUrl", p.show_online_status as "showOnline",
                 u.last_active_at as "lastActiveAt", cp.last_read_at as "lastReadAt",
                 cp.is_muted as "isMuted",
                 lm.id as "lastMessageId", lm.sender_id as "lastMessageSenderId",
                 lm.body as "lastMessageBody", lm.deleted_at as "lastMessageDeletedAt",
                 lm.created_at as "lastMessageCreatedAt",
                 (select count(*)::int from messages m2
                   where m2.conversation_id = c.id and m2.sender_id <> ${meId}::uuid
                     and m2.created_at > coalesce(cp.last_read_at, 'epoch'::timestamptz)) as "unreadCount"
          from conversation_participants cp
          join conversations c on c.id = cp.conversation_id
          join conversation_participants other on other.conversation_id = c.id
            and other.user_id <> cp.user_id and other.left_at is null
          join users u on u.id = other.user_id
          join profiles p on p.user_id = u.id
          left join lateral (
            select m.id, m.sender_id, m.body, m.deleted_at, m.created_at
            from messages m where m.conversation_id = c.id
            order by m.created_at desc, m.id desc limit 1
          ) lm on true
          where cp.user_id = ${meId}::uuid and cp.left_at is null
            and u.status = 'active' and u.deleted_at is null
            and not exists (
              select 1 from blocks b
              where (b.blocker_id = ${meId}::uuid and b.blocked_id = other.user_id)
                 or (b.blocker_id = other.user_id and b.blocked_id = ${meId}::uuid)
            )
            ${cursorClause}
          order by coalesce(c.last_message_at, c.created_at) desc, c.id desc
          limit ${limit + 1}
        `),
      );
      const page = rows.slice(0, limit);
      const last = page[page.length - 1];
      return {
        conversations: page.map(mapConversation),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor(new Date(last.lastMessageAt ?? last.createdAt).toISOString(), last.id)
            : null,
      };
    },

    async getConversation(meId: string, conversationId: string): Promise<ConversationSummary> {
      return getConversationSummary(meId, conversationId);
    },

    async listMessages(
      meId: string,
      conversationId: string,
      options: { limit?: number; cursor?: string } = {},
    ): Promise<MessageListResponse> {
      await assertParticipant(conversationId, meId);
      const limit = Math.min(options.limit ?? 30, PAGINATION.maxLimit);
      const peerId = await peerIdFor(conversationId, meId);
      const peerReadAt = await peerLastReadAt(conversationId, peerId);
      const cursor = decodeCursor(options.cursor);
      const cursorClause = cursor
        ? sql`and (m.created_at, m.id) < (${new Date(cursor.createdAt)}, ${cursor.id}::uuid)`
        : sql``;
      const rows = rowsOf<MessageRow>(
        await db.execute(sql`
          select m.id, m.conversation_id as "conversationId", m.sender_id as "senderId",
                 m.kind::text as kind, m.body, m.reply_to_id as "replyToId",
                 m.edited_at as "editedAt", m.deleted_at as "deletedAt", m.created_at as "createdAt"
          from messages m
          where m.conversation_id = ${conversationId}::uuid ${cursorClause}
          order by m.created_at desc, m.id desc
          limit ${limit + 1}
        `),
      );
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit).reverse();
      const reactions = await loadReactionSummaries(
        page.map((row) => row.id),
        meId,
      );
      const dtos = page.map((row) =>
        mapMessage(
          row,
          reactions.get(row.id) ?? [],
          Boolean(
            row.senderId === meId &&
            peerReadAt &&
            peerReadAt.getTime() >= new Date(row.createdAt).getTime(),
          ),
        ),
      );
      const oldest = page[0];
      return {
        messages: dtos,
        nextCursor:
          hasMore && oldest
            ? encodeCursor(new Date(oldest.createdAt).toISOString(), oldest.id)
            : null,
      };
    },

    async sendMessage(
      meId: string,
      conversationId: string,
      input: { body: string; clientId?: string },
      meta?: RequestMeta,
    ): Promise<MessageDto> {
      await assertParticipant(conversationId, meId);
      const peerId = await peerIdFor(conversationId, meId);
      await assertCanMessage(meId, peerId);
      const normalized = normalizeMessageBody(input.body);
      if (!normalized.ok) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          normalized.error === 'TOO_LONG'
            ? `Messages can be at most ${LIMITS.messageBodyMax} characters.`
            : 'Write a message before sending.',
          [
            {
              path: 'body',
              message: normalized.error === 'TOO_LONG' ? 'Message is too long' : 'Message is empty',
            },
          ],
        );
      }
      if (!allowSend(meId)) {
        throw new AppError(
          ERROR_CODES.RATE_LIMITED,
          'You are sending messages too quickly. Wait a moment.',
        );
      }
      const now = new Date();
      const [inserted] = await db
        .insert(messages)
        .values({
          conversationId,
          senderId: meId,
          kind: 'text',
          body: normalized.value,
          createdAt: now,
        })
        .returning();
      if (!inserted) throw new Error('Message insert returned no row');
      await db
        .update(conversations)
        .set({ lastMessageAt: now, updatedAt: now })
        .where(eq(conversations.id, conversationId));
      const row: MessageRow = {
        id: inserted.id,
        conversationId,
        senderId: meId,
        kind: 'text',
        body: inserted.body,
        replyToId: null,
        editedAt: null,
        deletedAt: null,
        createdAt: inserted.createdAt,
      };
      const dto = mapMessage(row, [], false, input.clientId);
      hub.emitToUser(meId, MESSAGE_SERVER_EVENTS.new, dto);
      hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.new, dto);

      // Notification: respect the recipient's message preference and mute, coalesce unread.
      const [peerParticipant] = await db
        .select({ isMuted: conversationParticipants.isMuted })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, peerId),
          ),
        )
        .limit(1);
      if (!peerParticipant?.isMuted) {
        const already = await notifications.hasUnreadForEntity(
          peerId,
          'message',
          'conversation',
          conversationId,
        );
        if (!already) {
          await notifications.create({
            userId: peerId,
            type: 'message',
            actorId: meId,
            entityType: 'conversation',
            entityId: conversationId,
            data: { conversationId },
          });
        }
      }
      await audit(
        meId,
        'message.send',
        'conversation',
        conversationId,
        { messageId: dto.id },
        meta,
      );
      return dto;
    },

    async emitTyping(meId: string, conversationId: string, isTyping: boolean): Promise<void> {
      await assertParticipant(conversationId, meId);
      const peerId = await peerIdFor(conversationId, meId);
      if (await social.isBlockedEitherWay(meId, peerId)) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You cannot message this member.');
      }
      hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.typing, {
        conversationId,
        userId: meId,
        isTyping,
      });
    },

    async markRead(
      meId: string,
      conversationId: string,
      messageId?: string,
    ): Promise<{ lastReadAt: string }> {
      const participant = await assertParticipant(conversationId, meId);
      const peerId = await peerIdFor(conversationId, meId);
      let readAt = new Date();
      if (messageId) {
        const message = await fetchMessageRow(messageId);
        if (!message || message.conversationId !== conversationId) {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Message not found.');
        }
        readAt = new Date(message.createdAt);
      }
      if (participant.lastReadAt && participant.lastReadAt.getTime() > readAt.getTime()) {
        readAt = participant.lastReadAt;
      }
      await db
        .update(conversationParticipants)
        .set({ lastReadAt: readAt })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, meId),
          ),
        );
      const payload = {
        conversationId,
        userId: meId,
        lastReadAt: readAt.toISOString(),
        messageId: messageId ?? null,
      };
      hub.emitToUser(meId, MESSAGE_SERVER_EVENTS.read, payload);
      hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.read, payload);
      return { lastReadAt: readAt.toISOString() };
    },

    async addReaction(
      meId: string,
      messageId: string,
      emoji: string,
    ): Promise<MessageReactionSummary[]> {
      const row = await fetchMessageRow(messageId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Message not found.');
      await assertParticipant(row.conversationId, meId);
      if (row.deletedAt) {
        throw new AppError(ERROR_CODES.CONFLICT, 'Deleted messages cannot be reacted to.');
      }
      await db
        .insert(messageReactions)
        .values({ messageId, userId: meId, emoji })
        .onConflictDoNothing();
      const reactionList = (await loadReactionSummaries([messageId], meId)).get(messageId) ?? [];
      const peerId = await peerIdFor(row.conversationId, meId);
      const payload = { messageId, conversationId: row.conversationId, reactions: reactionList };
      hub.emitToUser(meId, MESSAGE_SERVER_EVENTS.reaction, payload);
      hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.reaction, payload);
      return reactionList;
    },

    async removeReaction(
      meId: string,
      messageId: string,
      emoji: string,
    ): Promise<MessageReactionSummary[]> {
      const row = await fetchMessageRow(messageId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Message not found.');
      await assertParticipant(row.conversationId, meId);
      await db
        .delete(messageReactions)
        .where(
          and(
            eq(messageReactions.messageId, messageId),
            eq(messageReactions.userId, meId),
            eq(messageReactions.emoji, emoji),
          ),
        );
      const reactionList = (await loadReactionSummaries([messageId], meId)).get(messageId) ?? [];
      const peerId = await peerIdFor(row.conversationId, meId);
      const payload = { messageId, conversationId: row.conversationId, reactions: reactionList };
      hub.emitToUser(meId, MESSAGE_SERVER_EVENTS.reaction, payload);
      hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.reaction, payload);
      return reactionList;
    },

    async deleteMessage(meId: string, messageId: string, meta?: RequestMeta): Promise<MessageDto> {
      const row = await fetchMessageRow(messageId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Message not found.');
      await assertParticipant(row.conversationId, meId);
      if (row.senderId !== meId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'You can only delete your own messages.');
      }
      const peerId = await peerIdFor(row.conversationId, meId);
      if (!row.deletedAt) {
        const now = new Date();
        await db
          .update(messages)
          .set({ deletedAt: now, body: '[deleted]' })
          .where(eq(messages.id, messageId));
        row.deletedAt = now;
        row.body = '[deleted]';
        hub.emitToUser(meId, MESSAGE_SERVER_EVENTS.deleted, {
          messageId,
          conversationId: row.conversationId,
          deletedAt: now.toISOString(),
          deleted: true,
        });
        hub.emitToUser(peerId, MESSAGE_SERVER_EVENTS.deleted, {
          messageId,
          conversationId: row.conversationId,
          deletedAt: now.toISOString(),
          deleted: true,
        });
        await audit(
          meId,
          'message.delete',
          'message',
          messageId,
          { conversationId: row.conversationId },
          meta,
        );
      }
      const peerReadAt = await peerLastReadAt(row.conversationId, peerId);
      return buildMessageDto(meId, row, peerReadAt);
    },

    async reportMessage(
      meId: string,
      messageId: string,
      input: { category: ReportCategory; description?: string },
      meta?: RequestMeta,
    ): Promise<{ reported: true; reportId?: string; caseId?: string }> {
      const row = await fetchMessageRow(messageId);
      if (!row) throw new AppError(ERROR_CODES.NOT_FOUND, 'Message not found.');
      await assertParticipant(row.conversationId, meId);
      if (!row.senderId || row.senderId === meId) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'You can only report messages from another member.',
        );
      }
      if (input.category === 'other' && (!input.description || input.description.length < 10)) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'Tell us what happened (at least 10 characters).',
          [{ path: 'description', message: 'Tell us what happened (at least 10 characters)' }],
        );
      }
      if (!deps.trust) throw new Error('Trust service is required to report messages');
      const result = await deps.trust.createReport(
        meId,
        {
          category: input.category,
          reportedUserId: row.senderId,
          contextType: 'message',
          contextId: row.id,
          ...(input.description ? { description: input.description } : {}),
        },
        {
          ipHash: meta?.ipHash ?? null,
          userAgent: meta?.userAgent ?? null,
        },
      );
      await audit(
        meId,
        'message.report',
        'message',
        messageId,
        {
          category: input.category,
          reportedUserId: row.senderId,
          reportId: result.reportId,
          caseId: result.caseId,
        },
        meta,
      );
      return { reported: true, reportId: result.reportId, caseId: result.caseId };
    },

    async blockFromConversation(
      meId: string,
      conversationId: string,
      meta?: RequestMeta,
    ): Promise<{ blocked: true }> {
      await assertParticipant(conversationId, meId);
      const peerId = await peerIdFor(conversationId, meId);
      return social.blockUser(meId, peerId, undefined, meta);
    },
  };
}

export type MessagingService = ReturnType<typeof createMessagingService>;

/** Maps service errors to the Socket.IO message ack shape. */
export function toMessageAckError(error: unknown): SignalingError {
  if (error instanceof MessagingError) return { code: error.code, message: error.message };
  if (error instanceof AppError) return { code: error.code, message: error.message };
  return { code: ERROR_CODES.INTERNAL_ERROR, message: 'Messaging could not process the request.' };
}
