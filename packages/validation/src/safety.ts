import { z } from 'zod';
import {
  APPEAL_DECISIONS,
  APPEAL_STATUSES,
  CASE_STATUSES,
  RESTRICTION_SCOPES,
  RESTRICTION_TYPES,
  REPORT_STATUSES,
  type ReportCategory,
} from '@kismet/moderation';
import { uuidSchema } from './primitives.js';

function ageOn(dateOfBirth: string, today = new Date()): number {
  const [year, month, day] = dateOfBirth.split('-').map(Number);
  let age = today.getUTCFullYear() - (year ?? 0);
  const beforeBirthday =
    today.getUTCMonth() + 1 < (month ?? 0) ||
    (today.getUTCMonth() + 1 === (month ?? 0) && today.getUTCDate() < (day ?? 0));
  if (beforeBirthday) age -= 1;
  return age;
}

export const adultBirthdaySchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Enter a valid date')
  .refine((value) => ageOn(value) >= 18, 'You must be 18 or older to use Kismet');

export const setBirthdaySchema = z.object({ dateOfBirth: adultBirthdaySchema });
export type SetBirthdayInput = z.infer<typeof setBirthdaySchema>;

export const ageAssuranceStartSchema = z.object({
  consent: z.literal(true, { message: 'Consent is required to start an age check' }),
  returnUrl: z.string().trim().max(500).optional(),
});
export type AgeAssuranceStartInput = z.infer<typeof ageAssuranceStartSchema>;

export const createAppealSchema = z.object({
  restrictionId: uuidSchema.optional(),
  reason: z
    .string()
    .trim()
    .min(10, 'Tell us why this restriction should be reviewed (at least 10 characters)')
    .max(2000),
});
export type CreateAppealInput = z.infer<typeof createAppealSchema>;

export const appealDecisionSchema = z.object({
  decision: z.enum(APPEAL_DECISIONS),
  reason: z.string().trim().min(3, 'Give a reason for the decision').max(1000),
});
export type AppealDecisionInput = z.infer<typeof appealDecisionSchema>;

export const caseTransitionSchema = z.object({
  status: z.enum(CASE_STATUSES),
  resolution: z.string().trim().min(1).max(2000).optional(),
});
export type CaseTransitionInput = z.infer<typeof caseTransitionSchema>;

export const caseNoteSchema = z.object({
  note: z.string().trim().min(1, 'Write a note').max(4000),
});
export type CaseNoteInput = z.infer<typeof caseNoteSchema>;

export const caseAssignSchema = z.object({
  moderatorId: uuidSchema.optional(),
});
export type CaseAssignInput = z.infer<typeof caseAssignSchema>;

export const enforceRestrictionSchema = z
  .object({
    type: z.enum(RESTRICTION_TYPES),
    scopes: z.array(z.enum(RESTRICTION_SCOPES)).max(RESTRICTION_SCOPES.length).optional(),
    reason: z.string().trim().min(3).max(1000),
    notes: z.string().trim().max(4000).optional(),
    expiresAt: z.string().datetime().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'feature_restriction' && (!value.scopes || value.scopes.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['scopes'],
        message: 'Choose at least one feature scope',
      });
    }
    if (value.expiresAt && new Date(value.expiresAt).getTime() <= Date.now()) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'The expiry must be in the future',
      });
    }
  })
  .transform((value) => ({
    ...value,
    scopes: value.type === 'feature_restriction' ? (value.scopes ?? []) : [],
  }));
export type EnforceRestrictionInput = z.infer<typeof enforceRestrictionSchema>;

export const caseQueueQuerySchema = z.object({
  status: z.enum(CASE_STATUSES).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  category: z
    .enum([
      'harassment',
      'impersonation',
      'spam',
      'suspicious_behavior',
      'sexual_content',
      'hate_speech',
      'violence_threats',
      'other',
    ])
    .optional(),
  assigned: z.enum(['any', 'me', 'unassigned']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type CaseQueueQuery = z.infer<typeof caseQueueQuerySchema>;

export const appealQueueQuerySchema = z.object({
  status: z.enum(APPEAL_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const auditLogQuerySchema = z.object({
  actor: z.string().trim().max(100).optional(),
  target: z.string().trim().max(100).optional(),
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(100).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const reportCategorySchema = z.enum([
  'harassment',
  'impersonation',
  'spam',
  'suspicious_behavior',
  'sexual_content',
  'hate_speech',
  'violence_threats',
  'other',
]);

export const reportStatusSchema = z.enum(REPORT_STATUSES);

export type { ReportCategory };
