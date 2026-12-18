import { LIMITS, PAGINATION } from '@kismet/shared';
import { REPORT_CATEGORY_IDS } from '@kismet/moderation';
import { z } from 'zod';
import { languageCodeSchema } from './identity.js';
import { paginationQuerySchema, usernameSchema, uuidSchema } from './primitives.js';
const reportCategorySchema = z.enum(REPORT_CATEGORY_IDS);

const cursorString = z.string().min(1).max(PAGINATION.cursorMaxLength).optional();

export const friendRequestSchema = z.object({ username: usernameSchema });
export type FriendRequestInput = z.infer<typeof friendRequestSchema>;

export const blockUserSchema = z.object({
  userId: uuidSchema,
  reason: z
    .string()
    .trim()
    .max(LIMITS.blockReasonMax)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
});
export type BlockUserInput = z.infer<typeof blockUserSchema>;

export const createConversationSchema = z.object({ username: usernameSchema });
export type CreateConversationInput = z.infer<typeof createConversationSchema>;

export const sendMessageSchema = z.object({
  body: z
    .string()
    .min(1)
    .max(LIMITS.messageBodyMax * 2),
  clientId: z.string().trim().min(1).max(64).optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const messageReactionSchema = z.object({
  emoji: z
    .string()
    .min(1)
    .max(16)
    .refine((value) => !/[\p{C}\s]/u.test(value), 'Use a single emoji reaction'),
});
export type MessageReactionInput = z.infer<typeof messageReactionSchema>;

export const reportMessageSchema = z.object({
  category: reportCategorySchema,
  description: z.string().trim().max(LIMITS.reportDescriptionMax).optional(),
});
export type ReportMessageInput = z.infer<typeof reportMessageSchema>;

export const discoveryPeopleQuerySchema = z.object({
  q: z.string().trim().max(LIMITS.searchQueryMax).optional(),
  interest: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_-]{1,39}$/)
    .optional(),
  language: languageCodeSchema.optional(),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  timezone: z.string().trim().max(LIMITS.timezoneMax).optional(),
  online: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorString,
});
export type DiscoveryPeopleQuery = z.infer<typeof discoveryPeopleQuerySchema>;

export const notificationPreferencesSchema = z
  .object({
    notifyFriendRequests: z.boolean().optional(),
    notifyMessages: z.boolean().optional(),
    notifyReconnects: z.boolean().optional(),
    notifySecurity: z.boolean().optional(),
    notifyRoomInvites: z.boolean().optional(),
    notifyEventReminders: z.boolean().optional(),
    notifyModeration: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one notification preference',
  });
export type NotificationPreferencesInput = z.infer<typeof notificationPreferencesSchema>;

export const messageSendInputSchema = z.object({
  conversationId: uuidSchema,
  body: z
    .string()
    .min(1)
    .max(LIMITS.messageBodyMax * 2),
  clientId: z.string().trim().min(1).max(64).optional(),
});
export const messageTypingInputSchema = z.object({
  conversationId: uuidSchema,
  isTyping: z.boolean(),
});
export const messageReadInputSchema = z.object({
  conversationId: uuidSchema,
  messageId: uuidSchema.optional(),
});

export { paginationQuerySchema };
