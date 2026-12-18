import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  ageAssuranceStatusEnum,
  contactPolicyEnum,
  dmPolicyEnum,
  profileVisibilityEnum,
  regionPreferenceEnum,
  themePreferenceEnum,
  userRoleEnum,
  userStatusEnum,
} from './enums.js';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export interface SocialLink {
  label: string;
  url: string;
}

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    username: text('username').notNull(),
    /** Argon2id PHC string. Null only for accounts without a password (passkey-only). */
    passwordHash: text('password_hash'),
    role: userRoleEnum('role').notNull().default('member'),
    status: userStatusEnum('status').notNull().default('active'),
    /** Adult-only launch: DOB is collected and checked at registration; it is not proof of age. */
    dateOfBirth: date('date_of_birth', { mode: 'string' }).notNull(),
    ageAssuranceStatus: ageAssuranceStatusEnum('age_assurance_status')
      .notNull()
      .default('self_declared'),
    ageAssuredAt: timestamp('age_assured_at', { withTimezone: true }),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    /** Consent record: when the member accepted the Terms and the adult-only age policy. */
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    termsVersion: text('terms_version'),
    agePolicyAcceptedAt: timestamp('age_policy_accepted_at', { withTimezone: true }),
    agePolicyVersion: text('age_policy_version'),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
    ...timestamps,
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    uniqueIndex('users_username_unique').on(t.username),
    index('users_status_idx').on(t.status),
    index('users_role_idx').on(t.role),
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('users_username_lowercase', sql`${t.username} = lower(${t.username})`),
    check('users_username_format', sql`${t.username} ~ '^[a-z][a-z0-9_]{2,23}$'`),
    check(
      'users_email_format',
      sql`char_length(${t.email}) <= 254 and position('@' in ${t.email}) > 1`,
    ),
  ],
);

export const profiles = pgTable(
  'profiles',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    bio: text('bio').notNull().default(''),
    avatarUrl: text('avatar_url'),
    bannerUrl: text('banner_url'),
    countryCode: text('country_code'),
    city: text('city'),
    timezone: text('timezone'),
    socialLinks: jsonb('social_links')
      .$type<SocialLink[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    visibility: profileVisibilityEnum('visibility').notNull().default('members'),
    discoverable: boolean('discoverable').notNull().default(true),
    showOnlineStatus: boolean('show_online_status').notNull().default(true),
    showRecentlyMet: boolean('show_recently_met').notNull().default(true),
    profileCompletedAt: timestamp('profile_completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('profiles_discoverable_idx').on(t.discoverable, t.visibility),
    index('profiles_country_idx').on(t.countryCode),
    check('profiles_display_name_length', sql`char_length(${t.displayName}) between 2 and 40`),
    check('profiles_bio_length', sql`char_length(${t.bio}) <= 280`),
    check(
      'profiles_country_code_format',
      sql`${t.countryCode} is null or ${t.countryCode} ~ '^[A-Z]{2}$'`,
    ),
    check('profiles_social_links_array', sql`jsonb_typeof(${t.socialLinks}) = 'array'`),
  ],
);

export const userLanguages = pgTable(
  'user_languages',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    languageCode: text('language_code').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.languageCode] }),
    check('user_languages_code_format', sql`${t.languageCode} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8})*$'`),
  ],
);

export const userPreferences = pgTable(
  'user_preferences',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    theme: themePreferenceEnum('theme').notNull().default('dark'),
    locale: text('locale').notNull().default('en'),
    notifyFriendRequests: boolean('notify_friend_requests').notNull().default(true),
    notifyMessages: boolean('notify_messages').notNull().default(true),
    notifyRoomInvites: boolean('notify_room_invites').notNull().default(true),
    notifyEventReminders: boolean('notify_event_reminders').notNull().default(true),
    notifyModeration: boolean('notify_moderation').notNull().default(true),
    notifySecurity: boolean('notify_security').notNull().default(true),
    notifyReconnects: boolean('notify_reconnects').notNull().default(true),
    notifyProductUpdates: boolean('notify_product_updates').notNull().default(false),
    dmPolicy: dmPolicyEnum('dm_policy').notNull().default('friends'),
    friendRequestPolicy: contactPolicyEnum('friend_request_policy').notNull().default('everyone'),
    roomInvitePolicy: contactPolicyEnum('room_invite_policy').notNull().default('everyone'),
    allowDiscovery: boolean('allow_discovery').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('user_preferences_locale_length', sql`char_length(${t.locale}) between 2 and 16`)],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    fingerprintHash: text('fingerprint_hash').notNull(),
    label: text('label'),
    platform: text('platform'),
    browser: text('browser'),
    trusted: boolean('trusted').notNull().default(false),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('devices_user_fingerprint_unique').on(t.userId, t.fingerprintHash),
    index('devices_user_idx').on(t.userId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the opaque session token. The raw token is never stored. */
    tokenHash: text('token_hash').notNull(),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    userAgent: text('user_agent'),
    /** HMAC-hashed client IP (see @kismet/security hashIp). */
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokeReason: text('revoke_reason'),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
    index('sessions_user_expires_idx').on(t.userId, t.expiresAt),
    index('sessions_expires_idx').on(t.expiresAt),
    check('sessions_expiry_after_creation', sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('email_verification_tokens_hash_unique').on(t.tokenHash),
    index('email_verification_tokens_user_idx').on(t.userId),
    index('email_verification_tokens_expires_idx').on(t.expiresAt),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    requestedIpHash: text('requested_ip_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('password_reset_tokens_hash_unique').on(t.tokenHash),
    index('password_reset_tokens_user_idx').on(t.userId),
    index('password_reset_tokens_expires_idx').on(t.expiresAt),
  ],
);

/** Passkeys (optional, Phase 2). */
export const webauthnCredentials = pgTable(
  'webauthn_credentials',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: text('credential_id').notNull(),
    publicKey: text('public_key').notNull(),
    counter: bigint('counter', { mode: 'number' }).notNull().default(0),
    transports: text('transports')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    name: text('name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('webauthn_credentials_credential_id_unique').on(t.credentialId),
    index('webauthn_credentials_user_idx').on(t.userId),
    check('webauthn_credentials_counter_nonnegative', sql`${t.counter} >= 0`),
  ],
);

/** Persistent matchmaking preferences (separate from privacy/notification preferences). */
export const matchmakingPreferences = pgTable(
  'matchmaking_preferences',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    allowRandom: boolean('allow_random').notNull().default(true),
    allowInterestMatching: boolean('allow_interest_matching').notNull().default(true),
    allowLanguageMatching: boolean('allow_language_matching').notNull().default(true),
    regionPreference: regionPreferenceEnum('region_preference').notNull().default('any'),
    /** Opt-in advanced matching weights (Phase 9). Off by default; both members must opt in. */
    advancedMatchingEnabled: boolean('advanced_matching_enabled').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('matchmaking_preferences_region_idx').on(t.regionPreference)],
);
