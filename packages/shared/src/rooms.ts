import type { PersonSummary } from './social.js';

export const ROOM_LIMITS = {
  defaultCapacity: 12,
  maxCapacity: 100,
  minCapacity: 2,
  defaultInviteHours: 72,
  maxInviteHours: 720,
  maxInviteUses: 100,
  inviteCreationsPerHour: 20,
  roomChatMessageMax: 2000,
  roomChatSendPer10s: 20,
  eventDefaultDurationMinutes: 60,
  eventReminderLeadMinutes: 15,
} as const;

export type RoomVisibility = 'public' | 'private' | 'invite_only';
export type RoomJoinPolicy = 'open' | 'approval' | 'invite_only';
export type RoomRole = 'host' | 'co_host' | 'moderator' | 'participant';
export type RoomMemberStatus = 'invited' | 'joined' | 'left' | 'removed' | 'kicked';
export type RsvpChoice = 'going' | 'interested' | 'not_going';
export type EventVisibility = 'public' | 'community' | 'invite_only';
export type EventStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
export type RoomInvitationStatus = 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
export type RoomJoinRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface RoomMemberDto {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  role: RoomRole;
  joinedAt: string | null;
}

export interface RoomJoinRequestDto {
  id: string;
  roomId: string;
  user: PersonSummary | null;
  message: string | null;
  status: RoomJoinRequestStatus;
  createdAt: string;
}

export interface EventSummary {
  id: string;
  title: string;
  description: string;
  roomId: string | null;
  room: { id: string; name: string; visibility: RoomVisibility } | null;
  host: PersonSummary | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  timezone: string;
  capacity: number | null;
  visibility: EventVisibility;
  status: EventStatus;
  isLive: boolean;
  goingCount: number;
  interestedCount: number;
  myRsvp: RsvpChoice | null;
  canManage: boolean;
  cancelledAt: string | null;
  createdAt: string;
}

export interface EventListResponse {
  events: EventSummary[];
  nextCursor: string | null;
}

export interface GroupVideoConfig {
  configured: boolean;
  /** Public WebSocket URL for LiveKit. Null when unconfigured. Never contains the API secret. */
  url: string | null;
}

export interface LiveKitTokenResponse {
  token: string;
  url: string;
  roomName: string;
  identity: string;
  expiresAt: string;
}

export interface RoomSummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  category: string | null;
  language: string | null;
  tags: string[];
  interests: string[];
  visibility: RoomVisibility;
  joinPolicy: RoomJoinPolicy;
  kind: string;
  status: string;
  isTemporary: boolean;
  isLocked: boolean;
  capacity: number;
  memberCount: number;
  owner: PersonSummary | null;
  host: PersonSummary | null;
  scheduledStartAt: string | null;
  scheduledEndAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  isMember: boolean;
  myRole: RoomRole | null;
  hasPendingRequest: boolean;
  upcomingEvent: EventSummary | null;
}

export interface RoomDetail extends RoomSummary {
  members: RoomMemberDto[];
  pendingRequests: RoomJoinRequestDto[];
  bannedUserIds: string[];
  groupVideo: GroupVideoConfig;
  serverTime: string;
}

export interface RoomListResponse {
  rooms: RoomSummary[];
  nextCursor: string | null;
  categories: string[];
  upcomingEvents: EventSummary[];
}

export interface RoomMessageDto {
  id: string;
  roomId: string;
  sender: PersonSummary | null;
  body: string;
  createdAt: string;
  clientId?: string;
}

export interface RoomMessagesResponse {
  messages: RoomMessageDto[];
  nextCursor: string | null;
}

export type RoomInviteKind = 'link' | 'username';

export interface RoomInviteDto {
  id: string;
  roomId: string;
  kind: RoomInviteKind;
  invitee: PersonSummary | null;
  status: RoomInvitationStatus;
  expiresAt: string;
  maxUses: number | null;
  useCount: number;
  createdAt: string;
  revokedAt: string | null;
  /** Raw token and app path are returned once, at creation time. */
  token?: string;
  url?: string;
}

export interface IncomingRoomInvite {
  id: string;
  room: {
    id: string;
    name: string;
    description: string;
    visibility: RoomVisibility;
    memberCount: number;
    capacity: number;
  };
  inviter: PersonSummary | null;
  expiresAt: string;
  createdAt: string;
}

export interface RoomInvitePreview {
  valid: boolean;
  reason: string | null;
  room: {
    id: string;
    name: string;
    description: string;
    category: string | null;
    visibility: RoomVisibility;
    memberCount: number;
    capacity: number;
  } | null;
  inviter: PersonSummary | null;
  expiresAt: string | null;
  remainingUses: number | null;
}

export type RoomModerationAction =
  'mute_request' | 'remove_participant' | 'lock' | 'unlock' | 'end_room';

export interface RoomStateEventPayload {
  roomId: string;
  room?: RoomDetail;
  at: string;
}

export interface RoomMemberEventPayload {
  roomId: string;
  user: PersonSummary | null;
  userId: string;
  reason?: string;
  at: string;
}

export interface RoomActionEventPayload {
  roomId: string;
  action: RoomModerationAction | 'kick' | 'ban' | 'unban' | 'promote' | 'demote';
  targetUserId?: string;
  actorId?: string;
  message?: string;
  at: string;
}

export interface RoomClosedEventPayload {
  roomId: string;
  reason: string;
  at: string;
}
