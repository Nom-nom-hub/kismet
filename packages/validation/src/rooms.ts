import { LIMITS, PAGINATION, ROOM_LIMITS } from '@kismet/shared';
import { z } from 'zod';
import { paginationQuerySchema, usernameSchema, uuidSchema } from './primitives.js';

const cursorString = z.string().min(1).max(PAGINATION.cursorMaxLength).optional();
const isoDateTime = z.iso.datetime({ offset: true });
const slugLike = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{1,39}$/, 'Use lowercase letters, numbers, underscores or hyphens');

export const roomTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9 _-]{0,23}$/, 'Tags use lowercase letters, numbers, spaces or hyphens');

const roomBaseShape = {
  name: z.string().trim().min(1, 'Give the room a name').max(60),
  description: z.string().trim().max(500).default(''),
  category: slugLike.nullish(),
  language: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/, 'Use a two-letter language code such as en or ja')
    .nullish(),
  tags: z.array(roomTagSchema).max(8).default([]),
  interests: z.array(slugLike).max(10).default([]),
  visibility: z.enum(['public', 'private', 'invite_only']).default('public'),
  joinPolicy: z.enum(['open', 'approval', 'invite_only']).optional(),
  kind: z.enum(['open', 'interest', 'topic', 'temporary', 'scheduled', 'community']).optional(),
  capacity: z
    .number()
    .int()
    .min(ROOM_LIMITS.minCapacity)
    .max(ROOM_LIMITS.maxCapacity)
    .default(ROOM_LIMITS.defaultCapacity),
  isTemporary: z.boolean().default(false),
  expiresAt: isoDateTime.nullish(),
  scheduledStartAt: isoDateTime.nullish(),
  scheduledEndAt: isoDateTime.nullish(),
};

function checkRoomRules(
  value: {
    visibility?: string | undefined;
    joinPolicy?: string | undefined;
    isTemporary?: boolean | undefined;
    expiresAt?: string | null | undefined;
    scheduledStartAt?: string | null | undefined;
    scheduledEndAt?: string | null | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (
    value.visibility === 'invite_only' &&
    value.joinPolicy &&
    value.joinPolicy !== 'invite_only'
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['joinPolicy'],
      message: 'Invite-only rooms must use the invite-only join policy',
    });
  }
  if (value.joinPolicy === 'invite_only' && value.visibility && value.visibility === 'public') {
    ctx.addIssue({
      code: 'custom',
      path: ['joinPolicy'],
      message: 'Public rooms cannot use the invite-only join policy',
    });
  }
  if (value.isTemporary && !value.expiresAt) {
    ctx.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'Temporary rooms need an expiry time',
    });
  }
  if (value.expiresAt && value.isTemporary === false) {
    ctx.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'Set isTemporary to true to give the room an expiry time',
    });
  }
  if (value.scheduledStartAt && value.scheduledEndAt) {
    if (new Date(value.scheduledEndAt).getTime() <= new Date(value.scheduledStartAt).getTime()) {
      ctx.addIssue({
        code: 'custom',
        path: ['scheduledEndAt'],
        message: 'Scheduled end must be after the start',
      });
    }
  }
}

export const createRoomSchema = z
  .object({
    ...roomBaseShape,
    description: z.string().trim().max(500).optional(),
    tags: z.array(roomTagSchema).max(8).optional(),
    interests: z.array(slugLike).max(10).optional(),
  })
  .superRefine(checkRoomRules);
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const updateRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().max(500).optional(),
    category: slugLike.nullish(),
    language: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z]{2}$/)
      .nullish(),
    tags: z.array(roomTagSchema).max(8).optional(),
    interests: z.array(slugLike).max(10).optional(),
    visibility: z.enum(['public', 'private', 'invite_only']).optional(),
    joinPolicy: z.enum(['open', 'approval', 'invite_only']).optional(),
    capacity: z.number().int().min(ROOM_LIMITS.minCapacity).max(ROOM_LIMITS.maxCapacity).optional(),
    isTemporary: z.boolean().optional(),
    expiresAt: isoDateTime.nullish(),
    scheduledStartAt: isoDateTime.nullish(),
    scheduledEndAt: isoDateTime.nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.expiresAt && value.isTemporary === false) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Set isTemporary to true to give the room an expiry time',
      });
    }
    if (value.isTemporary === true && !value.expiresAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Temporary rooms need an expiry time',
      });
    }
  });
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;

export const roomListQuerySchema = z.object({
  q: z.string().trim().max(LIMITS.searchQueryMax).optional(),
  category: slugLike.optional(),
  tag: roomTagSchema.optional(),
  language: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2,8}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorString,
});
export type RoomListQuery = z.infer<typeof roomListQuerySchema>;

export const roomJoinRequestSchema = z.object({
  message: z.string().trim().max(300).optional(),
});
export type RoomJoinRequestInput = z.infer<typeof roomJoinRequestSchema>;

export const roomModerationSchema = z.object({
  action: z.enum(['mute_request', 'remove_participant', 'lock', 'unlock', 'end_room']),
  targetUserId: uuidSchema.optional(),
});
export type RoomModerationInput = z.infer<typeof roomModerationSchema>;

export const roomKickSchema = z.object({ reason: z.string().trim().max(200).optional() });
export const roomBanSchema = z.object({
  reason: z.string().trim().max(200).optional(),
  expiresAt: isoDateTime.optional(),
});

export const roomRoleSchema = z.object({ role: z.enum(['co_host', 'moderator', 'participant']) });
export type RoomRoleInput = z.infer<typeof roomRoleSchema>;

export const createRoomInviteSchema = z
  .object({
    username: usernameSchema.optional(),
    expiresInHours: z.coerce
      .number()
      .int()
      .min(1)
      .max(ROOM_LIMITS.maxInviteHours)
      .default(ROOM_LIMITS.defaultInviteHours),
    maxUses: z.coerce.number().int().min(1).max(ROOM_LIMITS.maxInviteUses).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.username && value.maxUses !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['maxUses'],
        message: 'Max uses only applies to link invites',
      });
    }
  });
export type CreateRoomInviteInput = z.infer<typeof createRoomInviteSchema>;

const inviteTokenSchema = z
  .string()
  .min(32)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid invite token');

export const roomInviteTokenParamsSchema = z.object({ token: inviteTokenSchema });

export const roomMessageSchema = z.object({
  body: z
    .string()
    .min(1)
    .max(ROOM_LIMITS.roomChatMessageMax * 2),
  clientId: z.string().trim().min(1).max(64).optional(),
});
export type RoomMessageInput = z.infer<typeof roomMessageSchema>;

export const roomMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: cursorString,
});

const eventCoreShape = {
  title: z.string().trim().min(1, 'Give the event a title').max(100),
  description: z.string().trim().max(2000).default(''),
  startsAt: isoDateTime,
  durationMinutes: z.coerce
    .number()
    .int()
    .min(15)
    .max(720)
    .default(ROOM_LIMITS.eventDefaultDurationMinutes),
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  capacity: z.coerce.number().int().min(2).max(5000).nullish(),
  visibility: z.enum(['public', 'community', 'invite_only']).default('public'),
};

export const createEventSchema = z
  .object({
    ...eventCoreShape,
    description: z.string().trim().max(2000).optional(),
    roomId: uuidSchema.optional(),
    createRoom: z
      .object({
        name: z.string().trim().min(1).max(60),
        description: z.string().trim().max(500).optional(),
        category: slugLike.nullish(),
        language: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z]{2}$/)
          .nullish(),
        tags: z.array(roomTagSchema).max(8).optional(),
        interests: z.array(slugLike).max(10).optional(),
        visibility: z.enum(['public', 'private', 'invite_only']).default('public'),
        joinPolicy: z.enum(['open', 'approval', 'invite_only']).optional(),
        capacity: z
          .number()
          .int()
          .min(ROOM_LIMITS.minCapacity)
          .max(ROOM_LIMITS.maxCapacity)
          .default(ROOM_LIMITS.defaultCapacity),
      })
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.roomId && !value.createRoom) {
      ctx.addIssue({
        code: 'custom',
        path: ['roomId'],
        message: 'Choose a room or create a new room for the event',
      });
    }
    if (value.roomId && value.createRoom) {
      ctx.addIssue({
        code: 'custom',
        path: ['roomId'],
        message: 'Choose an existing room or create a new one, not both',
      });
    }
    if (
      value.createRoom?.visibility === 'invite_only' &&
      value.createRoom.joinPolicy &&
      value.createRoom.joinPolicy !== 'invite_only'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['createRoom', 'joinPolicy'],
        message: 'Invite-only rooms must use the invite-only join policy',
      });
    }
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(2000).optional(),
  startsAt: isoDateTime.optional(),
  durationMinutes: z.coerce.number().int().min(15).max(720).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  capacity: z.coerce.number().int().min(2).max(5000).nullish(),
  visibility: z.enum(['public', 'community', 'invite_only']).optional(),
});
export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const eventRsvpSchema = z.object({ status: z.enum(['going', 'interested', 'not_going']) });
export type EventRsvpInput = z.infer<typeof eventRsvpSchema>;

export const eventListQuerySchema = z.object({
  scope: z.enum(['upcoming', 'mine', 'room']).default('upcoming'),
  roomId: uuidSchema.optional(),
  q: z.string().trim().max(LIMITS.searchQueryMax).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorString,
});
export type EventListQuery = z.infer<typeof eventListQuerySchema>;

export { paginationQuerySchema };
