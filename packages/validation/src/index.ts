import {
  LIMITS,
  PAGINATION,
  RESERVED_USERNAMES,
  USERNAME_PATTERN,
  type ErrorDetail,
} from '@kismet/shared';
import { CONTEXT_TYPES, REPORT_CATEGORY_IDS } from '@kismet/moderation';
import { z } from 'zod';

/**
 * Validation schemas. The API parses every untrusted input with these schemas,
 * and the web apps reuse them for instant client-side feedback.
 */
export const uuidSchema = z.uuid('Must be a valid UUID');

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    USERNAME_PATTERN,
    'Use 3-24 lowercase letters, numbers or underscores, starting with a letter',
  )
  .refine((value) => !RESERVED_USERNAMES.has(value), 'This username is reserved');

export const displayNameSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, ' ').trim())
  .pipe(
    z
      .string()
      .min(
        LIMITS.displayNameMin,
        `Display name must be at least ${LIMITS.displayNameMin} characters`,
      )
      .max(
        LIMITS.displayNameMax,
        `Display name must be at most ${LIMITS.displayNameMax} characters`,
      )
      .refine((value) => !/\p{C}/u.test(value), 'Display name contains invalid characters'),
  );

export const bioSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(z.string().max(LIMITS.bioMax, `Bio must be at most ${LIMITS.bioMax} characters`));

export const passwordSchema = z
  .string()
  .min(LIMITS.passwordMin, `Password must be at least ${LIMITS.passwordMin} characters`)
  .max(LIMITS.passwordMax, `Password must be at most ${LIMITS.passwordMax} characters`);

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(PAGINATION.maxLimit).default(PAGINATION.defaultLimit),
  cursor: z.string().min(1).max(PAGINATION.cursorMaxLength).optional(),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const healthQuerySchema = z.object({
  verbose: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type HealthQuery = z.infer<typeof healthQuerySchema>;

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

/** Converts a Zod error into the `details` array of the API error envelope. */
export function formatZodIssues(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.') || undefined,
    message: issue.message,
    code: issue.code,
  }));
}

export { CONTEXT_TYPES, REPORT_CATEGORY_IDS };
