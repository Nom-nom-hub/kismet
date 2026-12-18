import { ADULT_AGE_YEARS, LIMITS } from '@kismet/shared';
import { z } from 'zod';
import {
  bioSchema,
  displayNameSchema,
  emailSchema,
  passwordSchema,
  usernameSchema,
} from './primitives.js';

/** Parses YYYY-MM-DD as a real calendar date (rejects 2026-02-31). */
function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Whole years between a birth date and `now` (UTC calendar arithmetic). */
export function ageOnDate(dateOfBirth: string, now: Date = new Date()): number | null {
  const birth = parseCalendarDate(dateOfBirth);
  if (!birth) return null;
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - birth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < birth.getUTCDate())) age -= 1;
  return age;
}

export const dateOfBirthSchema = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const date = parseCalendarDate(value);
    if (!date) {
      ctx.addIssue({ code: 'custom', message: 'Enter your date of birth as YYYY-MM-DD' });
      return;
    }
    if (date.getUTCFullYear() < 1900) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid date of birth' });
      return;
    }
    const now = new Date();
    if (date.getTime() > now.getTime()) {
      ctx.addIssue({ code: 'custom', message: 'Date of birth cannot be in the future' });
      return;
    }
    const age = ageOnDate(value, now);
    if (age === null || age < ADULT_AGE_YEARS) {
      ctx.addIssue({
        code: 'custom',
        message: `Kismet is for adults only. You must be at least ${ADULT_AGE_YEARS} years old.`,
      });
    }
  });

const accepted = (message: string) => z.boolean().refine((value) => value === true, { message });

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema,
  displayName: displayNameSchema,
  dateOfBirth: dateOfBirthSchema,
  acceptTerms: accepted('You must accept the Terms of Service'),
  acceptAgePolicy: accepted(`You must confirm that you are ${ADULT_AGE_YEARS} or older`),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(LIMITS.passwordMax),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const emailOnlySchema = z.object({ email: emailSchema });
export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;

export const tokenSchema = z.string().trim().min(20, 'This link is not valid').max(200);

export const verifyEmailSchema = z.object({ token: tokenSchema });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const resetPasswordSchema = z.object({
  token: tokenSchema,
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password').max(LIMITS.passwordMax),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const socialLinkSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Add a label for the link')
    .max(
      LIMITS.socialLinkLabelMax,
      `Label must be at most ${LIMITS.socialLinkLabelMax} characters`,
    ),
  url: z
    .string()
    .trim()
    .max(LIMITS.socialLinkUrlMax, `Link must be at most ${LIMITS.socialLinkUrlMax} characters`)
    .refine((value) => {
      try {
        const url = new URL(value);
        return url.protocol === 'https:' || url.protocol === 'http:';
      } catch {
        return false;
      }
    }, 'Links must start with http:// or https://'),
});

export const languageCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/, 'Use a language code such as en, pt or ja');

const nullableShortText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable();

export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    bio: bioSchema.optional(),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, 'Use a two-letter country code such as PT')
      .transform((value) => value)
      .nullable()
      .optional(),
    city: nullableShortText(LIMITS.cityMax).optional(),
    timezone: nullableShortText(LIMITS.timezoneMax).optional(),
    socialLinks: z.array(socialLinkSchema).max(LIMITS.socialLinksMax).optional(),
    languages: z.array(languageCodeSchema).max(LIMITS.languagesMax).optional(),
    interests: z.array(z.uuid('Interest ids must be UUIDs')).max(LIMITS.interestsMax).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const updatePrivacySchema = z
  .object({
    visibility: z.enum(['public', 'members', 'friends', 'private']).optional(),
    discoverable: z.boolean().optional(),
    showOnlineStatus: z.boolean().optional(),
    showRecentlyMet: z.boolean().optional(),
    dmPolicy: z.enum(['everyone', 'friends', 'nobody']).optional(),
    friendRequestPolicy: z.enum(['everyone', 'mutual_friends', 'nobody']).optional(),
    roomInvitePolicy: z.enum(['everyone', 'mutual_friends', 'nobody']).optional(),
    allowDiscovery: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one setting to update',
  });
export type UpdatePrivacyInput = z.infer<typeof updatePrivacySchema>;

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password').max(LIMITS.passwordMax),
  confirm: z.string().refine((value) => value === 'DELETE', {
    message: 'Type DELETE to confirm account deletion',
  }),
});
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
