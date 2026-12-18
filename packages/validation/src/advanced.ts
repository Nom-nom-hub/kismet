import { CIRCLE_LIMITS, LIMITS, PAGINATION } from '@kismet/shared';
import { z } from 'zod';
import { languageCodeSchema } from './identity.js';
import { usernameSchema, uuidSchema } from './primitives.js';

const cursorString = z.string().min(1).max(PAGINATION.cursorMaxLength).optional();
const slugLike = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{1,39}$/, 'Use lowercase letters, numbers, underscores or hyphens');
const circleTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9 _-]{0,23}$/, 'Tags use lowercase letters, numbers, spaces or hyphens');

export const createCircleSchema = z.object({
  name: z.string().trim().min(CIRCLE_LIMITS.nameMin).max(CIRCLE_LIMITS.nameMax),
  description: z.string().trim().max(CIRCLE_LIMITS.descriptionMax).default(''),
  joinPolicy: z.enum(['open', 'request', 'invite']).default('request'),
  maxMembers: z
    .number()
    .int()
    .min(CIRCLE_LIMITS.minMembers)
    .max(CIRCLE_LIMITS.maxMembers)
    .default(CIRCLE_LIMITS.defaultMaxMembers),
  discoverable: z.boolean().default(true),
  tags: z.array(circleTagSchema).max(CIRCLE_LIMITS.maxTags).default([]),
});
export type CreateCircleInput = z.infer<typeof createCircleSchema>;

export const updateCircleSchema = z
  .object({
    name: z.string().trim().min(CIRCLE_LIMITS.nameMin).max(CIRCLE_LIMITS.nameMax).optional(),
    description: z.string().trim().max(CIRCLE_LIMITS.descriptionMax).optional(),
    joinPolicy: z.enum(['open', 'request', 'invite']).optional(),
    maxMembers: z
      .number()
      .int()
      .min(CIRCLE_LIMITS.minMembers)
      .max(CIRCLE_LIMITS.maxMembers)
      .optional(),
    discoverable: z.boolean().optional(),
    tags: z.array(circleTagSchema).max(CIRCLE_LIMITS.maxTags).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  });
export type UpdateCircleInput = z.infer<typeof updateCircleSchema>;

export const circleListQuerySchema = z.object({
  q: z.string().trim().max(LIMITS.searchQueryMax).optional(),
  interest: slugLike.optional(),
  mine: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: cursorString,
});
export type CircleListQuery = z.infer<typeof circleListQuerySchema>;

export const circleJoinRequestSchema = z.object({
  message: z.string().trim().max(CIRCLE_LIMITS.requestMessageMax).optional(),
});
export type CircleJoinRequestInput = z.infer<typeof circleJoinRequestSchema>;

export const circleInviteSchema = z.object({ username: usernameSchema });
export type CircleInviteInput = z.infer<typeof circleInviteSchema>;

export const circleRoleSchema = z.object({ role: z.enum(['moderator', 'member']) });
export type CircleRoleInput = z.infer<typeof circleRoleSchema>;

export const circlePostSchema = z.object({
  body: z.string().trim().min(1).max(CIRCLE_LIMITS.postMax),
});
export type CirclePostInput = z.infer<typeof circlePostSchema>;

export const circleReplySchema = z.object({
  body: z.string().trim().min(1).max(CIRCLE_LIMITS.replyMax),
});
export type CircleReplyInput = z.infer<typeof circleReplySchema>;

export const circlePostsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(CIRCLE_LIMITS.feedLimit),
  cursor: cursorString,
});

export const circleLinkSchema = z
  .object({
    roomId: uuidSchema.optional(),
    eventId: uuidSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.roomId && !value.eventId) {
      ctx.addIssue({
        code: 'custom',
        path: ['roomId'],
        message: 'Choose a room or an event to link',
      });
    }
    if (value.roomId && value.eventId) {
      ctx.addIssue({
        code: 'custom',
        path: ['roomId'],
        message: 'Link one room or one event at a time',
      });
    }
  });
export type CircleLinkInput = z.infer<typeof circleLinkSchema>;

// --- Interests discovery ---------------------------------------------------

export const interestDiscoveryQuerySchema = z.object({
  q: z.string().trim().max(LIMITS.searchQueryMax).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(40),
});
export type InterestDiscoveryQuery = z.infer<typeof interestDiscoveryQuerySchema>;

export const interestSlugParamsSchema = z.object({ slug: slugLike });

// --- Reputation ------------------------------------------------------------

export const conversationFeedbackSchema = z.object({
  matchId: uuidSchema,
  helpful: z.boolean().default(true),
});
export type ConversationFeedbackInput = z.infer<typeof conversationFeedbackSchema>;

// --- Prompts / preferences -------------------------------------------------

export const promptDepthSchema = z.enum(['light', 'medium', 'deep']);

export const promptDecksQuerySchema = z.object({
  deck: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9-]{1,39}$/)
    .optional(),
});
export type PromptDecksQuery = z.infer<typeof promptDecksQuerySchema>;

export const conversationPreferencesSchema = z.object({
  enabled: z.boolean(),
  topics: z.array(slugLike).max(8).default([]),
  depth: promptDepthSchema.default('medium'),
});
export type ConversationPreferencesInput = z.infer<typeof conversationPreferencesSchema>;

// --- Community activities --------------------------------------------------

export const activityListQuerySchema = z.object({
  kind: z.enum(['themed_room', 'group_activity', 'language_exchange', 'event']).optional(),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

export const languageExchangePreferenceSchema = z
  .object({
    enabled: z.boolean(),
    nativeLanguage: languageCodeSchema,
    learningLanguage: languageCodeSchema.nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.learningLanguage && value.learningLanguage === value.nativeLanguage) {
      ctx.addIssue({
        code: 'custom',
        path: ['learningLanguage'],
        message: 'Choose a language different from your native language',
      });
    }
  });
export type LanguageExchangePreferenceInput = z.infer<typeof languageExchangePreferenceSchema>;

// --- Advanced matching preference ------------------------------------------

export const advancedMatchingPreferenceSchema = z.object({ enabled: z.boolean() });
export type AdvancedMatchingPreferenceInput = z.infer<typeof advancedMatchingPreferenceSchema>;
