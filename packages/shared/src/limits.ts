/**
 * Product-wide numeric limits. Validation schemas, the database and UI hints read from here
 * so a rule only ever changes in one place.
 */
export const LIMITS = {
  usernameMin: 3,
  usernameMax: 24,
  displayNameMin: 2,
  displayNameMax: 40,
  bioMax: 280,
  socialLinksMax: 5,
  interestsMax: 12,
  languagesMax: 8,
  passwordMin: 10,
  passwordMax: 128,
  messageBodyMax: 2000,
  reportDescriptionMax: 2000,
  moderationNoteMax: 4000,
  roomNameMax: 60,
  roomDescriptionMax: 500,
  roomCapacityMin: 2,
  roomCapacityMax: 500,
  roomTagsMax: 8,
  eventTitleMax: 100,
  eventDescriptionMax: 2000,
  communityNameMax: 60,
  communityDescriptionMax: 500,
  blockReasonMax: 280,
  searchQueryMax: 80,
  avatarMaxBytes: 2 * 1024 * 1024,
  avatarMinDimension: 64,
  avatarMaxDimension: 4096,
  avatarOutputSize: 512,
  socialLinkLabelMax: 30,
  socialLinkUrlMax: 200,
  cityMax: 80,
  timezoneMax: 64,
} as const;

export const PAGINATION = {
  defaultLimit: 20,
  maxLimit: 100,
  cursorMaxLength: 512,
} as const;

/** Adult-only launch policy. Accounts below this age must not be created. */
export const ADULT_AGE_YEARS = 18;

export const USERNAME_PATTERN = /^[a-z][a-z0-9_]{2,23}$/;

/** Usernames that would confuse users or impersonate Kismet staff/system routes. */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'api',
  'auth',
  'help',
  'kismet',
  'login',
  'logout',
  'mod',
  'moderator',
  'official',
  'root',
  'security',
  'settings',
  'signup',
  'staff',
  'support',
  'system',
  'trust',
  'www',
]);
