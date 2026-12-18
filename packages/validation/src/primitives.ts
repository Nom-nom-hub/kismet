import {
  LIMITS,
  PAGINATION,
  RESERVED_USERNAMES,
  USERNAME_PATTERN,
  type ErrorDetail,
} from '@kismet/shared';
import { z } from 'zod';

/**
 * Base validation primitives shared by every schema. Kept in their own module so
 * the identity schemas can build on them without a circular import.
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

/** Converts a Zod error into the `details` array of the API error envelope. */
export function formatZodIssues(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.') || undefined,
    message: issue.message,
    code: issue.code,
  }));
}
