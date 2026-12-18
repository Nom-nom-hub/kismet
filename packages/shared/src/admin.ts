import type { CasePriority, CaseStatus, RestrictionType } from '@kismet/moderation';
import type { AgeAssuranceStatus, ProfileVisibility, UserRole, UserStatus } from './identity.js';
import type {
  ActiveRestriction,
  AuditLogItem,
  ModerationCaseDetail,
  ModerationCaseListItem,
  SafetyAppeal,
} from './safety.js';
import type { HealthCheckResult } from './http.js';

/**
 * Admin roles and permissions shared by the API and the admin app.
 * The server always checks the role from the database; the client uses the same
 * matrix only to hide controls and show role-denied screens.
 */
export const STAFF_ROLES = ['moderator', 'admin', 'super_admin'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(role: UserRole | string | null | undefined): role is StaffRole {
  return role === 'moderator' || role === 'admin' || role === 'super_admin';
}

export const ADMIN_PERMISSIONS = [
  'moderation:read',
  'moderation:write',
  'appeals:read',
  'appeals:write',
  'users:read',
  'oversight:read',
  'oversight:write',
  'audit:read',
  'metrics:read',
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

const MODERATOR_PERMISSIONS: readonly AdminPermission[] = [
  'moderation:read',
  'moderation:write',
  'appeals:read',
  'appeals:write',
  'users:read',
  'oversight:read',
  'audit:read',
];

export const ADMIN_ROLE_PERMISSIONS: Record<StaffRole, readonly AdminPermission[]> = {
  moderator: MODERATOR_PERMISSIONS,
  admin: [...MODERATOR_PERMISSIONS, 'oversight:write', 'metrics:read'],
  super_admin: [...MODERATOR_PERMISSIONS, 'oversight:write', 'metrics:read'],
};

export function permissionsForRole(role: UserRole | string | null | undefined): AdminPermission[] {
  if (!isStaffRole(role)) return [];
  return [...ADMIN_ROLE_PERMISSIONS[role]];
}

export function hasAdminPermission(
  role: UserRole | string | null | undefined,
  permission: AdminPermission,
): boolean {
  return isStaffRole(role) && ADMIN_ROLE_PERMISSIONS[role].includes(permission);
}

export interface AdminSessionUser {
  id: string;
  email: string;
  username: string;
  role: StaffRole;
  permissions: AdminPermission[];
  lastActiveAt: string | null;
}

export interface AdminUserListItem {
  id: string;
  username: string;
  displayName: string | null;
  email: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl: string | null;
  activeRestrictions: number;
  openCases: number;
  createdAt: string;
  lastActiveAt: string | null;
}

export type RestrictionHistoryStatus = 'active' | 'scheduled' | 'expired' | 'lifted';

export interface AdminRestrictionHistoryItem extends ActiveRestriction {
  liftedAt: string | null;
  issuedByUsername: string | null;
  historyStatus: RestrictionHistoryStatus;
}

export interface AdminUserDetail {
  user: {
    id: string;
    email: string;
    username: string;
    role: UserRole;
    status: UserStatus;
    emailVerifiedAt: string | null;
    dateOfBirth: string;
    ageAssuranceStatus: AgeAssuranceStatus;
    createdAt: string;
    lastActiveAt: string | null;
    termsVersion: string | null;
    agePolicyVersion: string | null;
  };
  profile: {
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    countryCode: string | null;
    city: string | null;
    timezone: string | null;
    visibility: ProfileVisibility;
    discoverable: boolean;
    createdAt: string;
  } | null;
  restrictions: AdminRestrictionHistoryItem[];
  cases: ModerationCaseListItem[];
  audits: AuditLogItem[];
  activeSessions: number;
}

export interface AdminRoomListItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  visibility: string;
  kind: string;
  isLocked: boolean;
  capacity: number;
  memberCount: number;
  ownerUsername: string | null;
  hostUsername: string | null;
  scheduledStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface AdminRoomMember {
  userId: string;
  username: string;
  displayName: string | null;
  role: string;
  status: string;
  joinedAt: string | null;
  leftAt: string | null;
}

export interface AdminRoomDetail extends AdminRoomListItem {
  description: string;
  category: string | null;
  language: string | null;
  tags: string[];
  joinPolicy: string;
  expiresAt: string | null;
  scheduledEndAt: string | null;
  members: AdminRoomMember[];
}

export interface AdminEventListItem {
  id: string;
  title: string;
  status: string;
  visibility: string;
  roomId: string | null;
  roomName: string | null;
  createdByUsername: string | null;
  startsAt: string;
  endsAt: string;
  timezone: string;
  capacity: number | null;
  goingCount: number;
  interestedCount: number;
  cancelledAt: string | null;
  createdAt: string;
}

export interface AdminEventRsvp {
  userId: string;
  username: string;
  displayName: string | null;
  status: string;
  updatedAt: string;
}

export interface AdminEventDetail extends AdminEventListItem {
  description: string;
  cancelledByUsername: string | null;
  rsvps: AdminEventRsvp[];
}

export interface AdminMetrics {
  counts: {
    users: { total: number; active: number; suspended: number; newLast7Days: number };
    activeSessions: number;
    matches: { total: number; active: number };
    calls: { total: number; active: number };
    rooms: { total: number; live: number; scheduled: number };
    events: { total: number; upcoming: number };
    reports: { total: number; open: number };
    cases: { total: number; open: number };
    appealsBacklog: number;
    activeRestrictions: number;
  };
  health: {
    status: 'ok' | 'degraded';
    service: {
      name: string;
      version: string;
      environment: string;
      uptimeSeconds: number;
      timestamp: string;
    };
    checks: {
      database: HealthCheckResult;
      redis: HealthCheckResult;
    };
    configuration: {
      ageAssuranceProvider: 'none' | 'test';
      liveKitEnabled: boolean;
      redisConfigured: boolean;
    };
  };
}

export interface AdminAppealDetail {
  appeal: SafetyAppeal;
  case: ModerationCaseDetail | null;
  subject: {
    id: string;
    username: string;
    displayName: string | null;
    email: string;
    status: UserStatus;
  } | null;
}

export interface AdminAppealDecisionResult {
  appeal: SafetyAppeal;
  restored: {
    restrictionLifted: boolean;
    restrictionLiftedAt: string | null;
    accountStatus: UserStatus | null;
  };
}

export interface AdminCaseQueueFilters {
  status?: CaseStatus;
  priority?: CasePriority;
  category?: string;
  assigned?: 'any' | 'me' | 'unassigned';
}

export type AdminRestrictionType = RestrictionType;
