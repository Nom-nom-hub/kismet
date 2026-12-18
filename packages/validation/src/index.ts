import { LIMITS } from '@kismet/shared';
import { CONTEXT_TYPES, REPORT_CATEGORY_IDS } from '@kismet/moderation';
import { z } from 'zod';
import { uuidSchema } from './primitives.js';

export * from './primitives.js';
export * from './identity.js';
export * from './realtime.js';
export * from './matchmaking.js';
export * from './social.js';
export * from './rooms.js';
export * from './safety.js';
export * from './admin.js';
export * from './advanced.js';

export const reportCategorySchema = z.enum(REPORT_CATEGORY_IDS);

export const createReportSchema = z
  .object({
    category: reportCategorySchema,
    reportedUserId: uuidSchema,
    contextType: z.enum(CONTEXT_TYPES),
    contextId: uuidSchema.optional(),
    description: z.string().trim().max(LIMITS.reportDescriptionMax).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.category === 'other' && (!value.description || value.description.length < 10)) {
      ctx.addIssue({
        code: 'custom',
        path: ['description'],
        message: 'Tell us what happened (at least 10 characters)',
      });
    }
    if (value.reportedUserId && value.contextType === 'profile' && value.contextId) {
      // contextId for a profile report, when provided, must be the reported user.
      if (value.contextId !== value.reportedUserId) {
        ctx.addIssue({
          code: 'custom',
          path: ['contextId'],
          message: 'Profile reports must reference the reported user',
        });
      }
    }
  });
export type CreateReportInput = z.infer<typeof createReportSchema>;

export { CONTEXT_TYPES, REPORT_CATEGORY_IDS };
