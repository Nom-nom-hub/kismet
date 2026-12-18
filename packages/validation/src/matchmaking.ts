import { z } from 'zod';
import { uuidSchema } from './primitives.js';

const filterText = (pattern: RegExp) =>
  z.string().trim().toLowerCase().max(40).regex(pattern, 'Invalid filter value');

export const matchmakingFiltersSchema = z.object({
  sharedInterests: z.boolean().optional().default(false),
  language: filterText(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  topic: filterText(/^[a-z][a-z0-9_-]{1,39}$/)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  region: z.enum(['any', 'same_country', 'same_timezone']).optional().default('any'),
  widenIfWaiting: z.boolean().optional().default(true),
});

export const matchmakingJoinInputSchema = z.object({
  filters: matchmakingFiltersSchema.optional(),
});

export const matchmakingSkipInputSchema = z.object({ matchId: uuidSchema });

/** Leave/status/widen accept an empty object, null or no payload. */
export const matchmakingEmptyInputSchema = z
  .union([z.undefined(), z.null(), z.object({})])
  .transform(() => ({}));

export type MatchmakingJoinInput = z.infer<typeof matchmakingJoinInputSchema>;
export type MatchmakingSkipInput = z.infer<typeof matchmakingSkipInputSchema>;
