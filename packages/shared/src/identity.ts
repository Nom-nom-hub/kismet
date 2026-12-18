/**
 * Identity, profile and session contracts shared by the API and the web apps.
 * These are the shapes that cross the wire; database rows never leave the API.
 */
export const AGE_POLICY_VERSION = '2026-01';
export const TERMS_VERSION = '2026-01';

export type UserRole = 'member' | 'moderator' | 'admin' | 'super_admin';
export type UserStatus = 'active' | 'suspended' | 'deactivated' | 'pending_deletion' | 'deleted';
export type ProfileVisibility = 'public' | 'members' | 'friends' | 'private';
export type DmPolicy = 'everyone' | 'friends' | 'nobody';
export type ContactPolicy = 'everyone' | 'mutual_friends' | 'nobody';
export type AgeAssuranceStatus = 'self_declared' | 'provider_verified' | 'exempt';

export interface SocialLink {
  label: string;
  url: string;
}

export interface InterestOption {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
}

/** The signed-in account as the owner sees it. Never includes password hashes or tokens. */
export interface SessionUser {
  id: string;
  email: string;
  username: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  dateOfBirth: string;
  ageAssuranceStatus: AgeAssuranceStatus;
  createdAt: string;
  termsVersion: string | null;
  agePolicyVersion: string | null;
}

export interface OwnProfile {
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  countryCode: string | null;
  city: string | null;
  timezone: string | null;
  socialLinks: SocialLink[];
  visibility: ProfileVisibility;
  discoverable: boolean;
  showOnlineStatus: boolean;
  showRecentlyMet: boolean;
  profileCompletedAt: string | null;
  languages: string[];
  interests: InterestOption[];
}

export interface OwnPreferences {
  theme: string;
  locale: string;
  dmPolicy: DmPolicy;
  friendRequestPolicy: ContactPolicy;
  roomInvitePolicy: ContactPolicy;
  allowDiscovery: boolean;
  notifyFriendRequests: boolean;
  notifyMessages: boolean;
  notifyRoomInvites: boolean;
  notifyEventReminders: boolean;
  notifyModeration: boolean;
  notifySecurity: boolean;
  notifyReconnects: boolean;
  notifyProductUpdates: boolean;
}

export interface MeResponse {
  user: SessionUser;
  profile: OwnProfile;
  preferences: OwnPreferences;
  onboardingComplete: boolean;
}

/** What any other member (or a guest, for public profiles) may see. No email, DOB or settings. */
export interface PublicProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  countryCode: string | null;
  city: string | null;
  socialLinks: SocialLink[];
  languages: string[];
  interests: InterestOption[];
  /** Interests the signed-in viewer also has. Empty for guests and for your own profile. */
  sharedInterests?: InterestOption[];
  memberSince: string;
  onlineStatus: 'online' | 'offline' | null;
  visibility: ProfileVisibility;
}

export interface SessionSummary {
  id: string;
  current: boolean;
  userAgent: string | null;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface AuthResponse {
  user: SessionUser;
  csrfToken: string;
}

export interface RegisterResponse {
  status: 'verification_sent';
  email: string;
  /** Present only outside production when the console email transport is active. */
  devLink?: string;
}

export interface DevInboxMessage {
  id: string;
  to: string;
  subject: string;
  text: string;
  createdAt: string;
}

export interface AccountExport {
  exportedAt: string;
  user: SessionUser;
  profile: OwnProfile;
  preferences: OwnPreferences;
  sessions: Array<{
    id: string;
    userAgent: string | null;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: string;
    revokedAt: string | null;
    revokeReason: string | null;
  }>;
  restrictions: Array<{
    type: string;
    scopes: string[];
    reason: string;
    startsAt: string;
    expiresAt: string | null;
    liftedAt: string | null;
  }>;
  auditLog: Array<{
    action: string;
    entityType: string | null;
    entityId: string | null;
    createdAt: string;
    metadata: Record<string, unknown>;
  }>;
}
