import { pgEnum } from 'drizzle-orm/pg-core';

/**
 * PostgreSQL enums. Values mirror the TypeScript unions in @kismet/shared and
 * @kismet/moderation. Adding a value later uses `ALTER TYPE ... ADD VALUE`.
 */
export const userStatusEnum = pgEnum('user_status', [
  'active',
  'suspended',
  'deactivated',
  'pending_deletion',
  'deleted',
]);

export const userRoleEnum = pgEnum('user_role', ['member', 'moderator', 'admin', 'super_admin']);

export const ageAssuranceStatusEnum = pgEnum('age_assurance_status', [
  'self_declared',
  'provider_verified',
  'exempt',
]);

export const profileVisibilityEnum = pgEnum('profile_visibility', [
  'public',
  'members',
  'friends',
  'private',
]);

export const contactPolicyEnum = pgEnum('contact_policy', ['everyone', 'mutual_friends', 'nobody']);

export const dmPolicyEnum = pgEnum('dm_policy', ['everyone', 'friends', 'nobody']);

export const themePreferenceEnum = pgEnum('theme_preference', ['dark', 'light', 'system']);

export const friendshipStatusEnum = pgEnum('friendship_status', [
  'pending',
  'accepted',
  'declined',
  'cancelled',
]);

export const matchKindEnum = pgEnum('match_kind', [
  'random',
  'interest',
  'language',
  'topic',
  'region',
  'community',
  'event',
]);

export const matchStatusEnum = pgEnum('match_status', [
  'active',
  'ended',
  'skipped',
  'disconnected',
  'expired',
]);

export const regionPreferenceEnum = pgEnum('region_preference', [
  'any',
  'same_country',
  'same_timezone',
]);

export const conversationKindEnum = pgEnum('conversation_kind', ['direct', 'group']);

export const messageKindEnum = pgEnum('message_kind', ['text', 'system']);

export const reportCategoryEnum = pgEnum('report_category', [
  'harassment',
  'impersonation',
  'spam',
  'suspicious_behavior',
  'sexual_content',
  'hate_speech',
  'violence_threats',
  'other',
]);

export const reportStatusEnum = pgEnum('report_status', [
  'open',
  'triaged',
  'under_review',
  'resolved',
  'dismissed',
  'duplicate',
]);

export const moderationPriorityEnum = pgEnum('moderation_priority', [
  'low',
  'medium',
  'high',
  'urgent',
]);

export const moderationContextTypeEnum = pgEnum('moderation_context_type', [
  'video_match',
  'message',
  'profile',
  'room',
  'event',
  'community',
  'other',
]);

export const caseStatusEnum = pgEnum('case_status', [
  'open',
  'triaged',
  'investigating',
  'actioned',
  'closed',
  'escalated',
]);

export const moderationActionTypeEnum = pgEnum('moderation_action_type', [
  'warn',
  'content_remove',
  'restrict',
  'suspend',
  'ban',
  'unban',
  'lift_restriction',
  'dismiss',
  'escalate',
  'note',
]);

export const appealStatusEnum = pgEnum('appeal_status', [
  'submitted',
  'under_review',
  'upheld',
  'overturned',
  'withdrawn',
]);

export const ageAssuranceCheckStatusEnum = pgEnum('age_assurance_check_status', [
  'pending',
  'verified',
  'failed',
]);

export const restrictionTypeEnum = pgEnum('restriction_type', [
  'warning',
  'feature_restriction',
  'suspension',
  'ban',
]);

export const communityVisibilityEnum = pgEnum('community_visibility', ['public', 'private']);

export const communityMemberRoleEnum = pgEnum('community_member_role', [
  'owner',
  'moderator',
  'member',
]);

export const roomVisibilityEnum = pgEnum('room_visibility', ['public', 'private', 'invite_only']);

export const roomKindEnum = pgEnum('room_kind', [
  'open',
  'interest',
  'topic',
  'temporary',
  'scheduled',
  'community',
]);

export const roomStatusEnum = pgEnum('room_status', [
  'draft',
  'scheduled',
  'live',
  'ended',
  'archived',
  'cancelled',
]);

export const roomMemberRoleEnum = pgEnum('room_member_role', [
  'host',
  'co_host',
  'moderator',
  'participant',
]);

export const roomMemberStatusEnum = pgEnum('room_member_status', [
  'invited',
  'joined',
  'left',
  'removed',
  'kicked',
]);

export const roomJoinPolicyEnum = pgEnum('room_join_policy', ['open', 'approval', 'invite_only']);

export const roomJoinRequestStatusEnum = pgEnum('room_join_request_status', [
  'pending',
  'approved',
  'rejected',
  'cancelled',
]);

export const invitationStatusEnum = pgEnum('invitation_status', [
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
]);

export const eventVisibilityEnum = pgEnum('event_visibility', [
  'public',
  'community',
  'invite_only',
]);

export const eventStatusEnum = pgEnum('event_status', ['scheduled', 'live', 'ended', 'cancelled']);

export const rsvpStatusEnum = pgEnum('rsvp_status', [
  'going',
  'interested',
  'waitlisted',
  'not_going',
  'cancelled',
]);

export const circleJoinPolicyEnum = pgEnum('circle_join_policy', ['open', 'request', 'invite']);

export const circleMemberRoleEnum = pgEnum('circle_member_role', ['owner', 'moderator', 'member']);

export const circleStatusEnum = pgEnum('circle_status', ['active', 'closed']);

export const circleJoinRequestStatusEnum = pgEnum('circle_join_request_status', [
  'pending',
  'approved',
  'rejected',
  'cancelled',
]);

export const circleInvitationStatusEnum = pgEnum('circle_invitation_status', [
  'pending',
  'accepted',
  'declined',
  'revoked',
]);

export const promptDepthEnum = pgEnum('prompt_depth', ['light', 'medium', 'deep']);

export const communityActivityKindEnum = pgEnum('community_activity_kind', [
  'themed_room',
  'group_activity',
  'language_exchange',
  'event',
]);

export const reputationEventKindEnum = pgEnum('reputation_event_kind', [
  'conversation_completed',
  'positive_feedback',
  'good_standing',
  'helpful_report',
]);

export const notificationTypeEnum = pgEnum('notification_type', [
  'friend_request',
  'friend_accepted',
  'message',
  'matchmaking_reconnect',
  'room_invite',
  'event_reminder',
  'event_cancelled',
  'security',
  'moderation',
  'account',
  'system',
]);
