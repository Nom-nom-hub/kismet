import { z } from 'zod';

/**
 * Realtime contracts shared by the API gateway and browser clients.
 *
 * Phase 1 defines the wire contract and channel naming only. The authenticated
 * Socket.IO gateway (handshake auth, rate limits, presence, rooms) lands in Phase 3.
 */
export const SOCKET_PATH = '/socket.io';

export const REALTIME_NAMESPACES = {
  app: '/',
  admin: '/admin',
} as const;

/**
 * Envelope for every client -> server event. Handlers validate against this
 * before touching domain logic. Payloads are validated per event.
 */
export const realtimeEnvelopeSchema = z.object({
  event: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,2}$/, 'Invalid event name'),
  id: z.string().min(8).max(64).optional(),
  payload: z.unknown().optional(),
});

export type RealtimeEnvelope = z.infer<typeof realtimeEnvelopeSchema>;

export type RealtimeEnvelopeResult =
  { ok: true; value: RealtimeEnvelope } | { ok: false; issues: string[] };

export function parseRealtimeEnvelope(raw: unknown): RealtimeEnvelopeResult {
  const parsed = realtimeEnvelopeSchema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'envelope'}: ${issue.message}`,
    ),
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(value: string, label: string): void {
  if (!UUID_PATTERN.test(value)) throw new Error(`Invalid ${label}: expected a UUID`);
}

/** Per-user channel. Only the user themselves and trusted server code may publish to it. */
export function userChannel(userId: string): string {
  assertUuid(userId, 'userId');
  return `user:${userId.toLowerCase()}`;
}

/** Per-conversation channel for DM delivery and typing/read receipts. */
export function conversationChannel(conversationId: string): string {
  assertUuid(conversationId, 'conversationId');
  return `conversation:${conversationId.toLowerCase()}`;
}

/** Per-room channel for group video rooms (membership is checked on join). */
export function roomChannel(roomId: string): string {
  assertUuid(roomId, 'roomId');
  return `room:${roomId.toLowerCase()}`;
}

/** Per-match channel for 1:1 signaling and chat during a random video match. */
export function matchChannel(matchId: string): string {
  assertUuid(matchId, 'matchId');
  return `match:${matchId.toLowerCase()}`;
}

/** Client -> server signaling events for 1:1 calls. Every payload is validated by the server. */
export const CALL_CLIENT_EVENTS = {
  invite: 'call.invite',
  accept: 'call.accept',
  reject: 'call.reject',
  cancel: 'call.cancel',
  offer: 'call.offer',
  answer: 'call.answer',
  ice: 'call.ice',
  rejoin: 'call.rejoin',
  hangup: 'call.hangup',
} as const;

/** Server -> client signaling events for 1:1 calls. */
export const CALL_SERVER_EVENTS = {
  incoming: 'call.incoming',
  accepted: 'call.accepted',
  rejected: 'call.rejected',
  cancelled: 'call.cancelled',
  offer: 'call.offer',
  answer: 'call.answer',
  ice: 'call.ice',
  ended: 'call.ended',
  active: 'call.active',
  peerRejoined: 'call.peer_rejoined',
  /** Sent to the caller when matchmaking starts a call automatically. */
  ringing: 'call.ringing',
} as const;

export type CallClientEvent = (typeof CALL_CLIENT_EVENTS)[keyof typeof CALL_CLIENT_EVENTS];
export type CallServerEvent = (typeof CALL_SERVER_EVENTS)[keyof typeof CALL_SERVER_EVENTS];

export const CALL_END_REASONS = [
  'hangup',
  'rejected',
  'cancelled',
  'no_answer',
  'peer_left',
  'session_ended',
  'session_expired',
  'replaced',
  'skipped',
  'expired',
] as const;
export type CallEndReason = (typeof CALL_END_REASONS)[number];

export interface CallPeerSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface SignalingError {
  code: string;
  message: string;
}

export type SignalingAck = { ok: true; callId?: string } | { ok: false; error: SignalingError };

/** Per-user sliding-window limits for signaling events. */
export const SIGNALING_RATE_LIMITS = {
  eventsPerWindow: 120,
  eventsWindowMs: 10_000,
  invitesPerWindow: 10,
  invitesWindowMs: 60_000,
  icePerWindow: 80,
  iceWindowMs: 10_000,
} as const;

export interface SignalingRateLimits {
  eventsPerWindow: number;
  eventsWindowMs: number;
  invitesPerWindow: number;
  invitesWindowMs: number;
  icePerWindow: number;
  iceWindowMs: number;
}

/** Client -> server matchmaking events on the authenticated Socket.IO connection. */
export const MATCHMAKING_CLIENT_EVENTS = {
  join: 'matchmaking:join',
  leave: 'matchmaking:leave',
  status: 'matchmaking:status',
  skip: 'matchmaking:skip',
  widen: 'matchmaking:widen',
} as const;

/** Server -> client matchmaking events. Payloads never contain emails or private fields. */
export const MATCHMAKING_SERVER_EVENTS = {
  queued: 'matchmaking:queued',
  status: 'matchmaking:status',
  matched: 'matchmaking:matched',
  noMatch: 'matchmaking:no_match',
  timeout: 'matchmaking:timeout',
  left: 'matchmaking:left',
  ended: 'matchmaking:ended',
} as const;

export type MatchmakingClientEvent =
  (typeof MATCHMAKING_CLIENT_EVENTS)[keyof typeof MATCHMAKING_CLIENT_EVENTS];
export type MatchmakingServerEvent =
  (typeof MATCHMAKING_SERVER_EVENTS)[keyof typeof MATCHMAKING_SERVER_EVENTS];

export type MatchRegionPreference = 'any' | 'same_country' | 'same_timezone';

export interface MatchmakingFiltersPayload {
  sharedInterests: boolean;
  language: string | null;
  topic: string | null;
  region: MatchRegionPreference;
  widenIfWaiting: boolean;
}

export type MatchmakingQueueState = 'idle' | 'queued' | 'matched';

export interface MatchmakingStatusPayload {
  state: MatchmakingQueueState;
  position?: number;
  estimatedWaitSeconds?: number;
  waitingSince?: string;
  filters?: MatchmakingFiltersPayload;
  widenAvailable?: boolean;
  widened?: boolean;
  noMatch?: boolean;
  /** Present when state is `matched` (for example after a reconnect). */
  matchId?: string;
  callId?: string;
}

export interface MatchmakingMatchedPayload {
  matchId: string;
  callId: string;
  role: 'caller' | 'callee';
  mode: 'random' | 'interest' | 'language' | 'topic' | 'region' | 'community' | 'event';
  peer: CallPeerSummary;
  /** Shared interest names only; no ids, emails or private profile fields. */
  sharedInterests: string[];
  /** First common language code, or null when there is none. */
  commonLanguage: string | null;
  filters: MatchmakingFiltersPayload;
  expiresAt: string;
}

export type MatchmakingAck =
  | {
      ok: true;
      state?: MatchmakingStatusPayload;
      requeued?: boolean;
      skippedToday?: number;
      skipLimit?: number;
    }
  | { ok: false; error: SignalingError };

/** Per-user sliding-window limits for matchmaking events. */
export const MATCHMAKING_RATE_LIMITS = {
  eventsPerWindow: 30,
  eventsWindowMs: 10_000,
} as const;

/** Client -> server direct message events on the authenticated Socket.IO connection. */
export const MESSAGE_CLIENT_EVENTS = {
  send: 'message:send',
  typing: 'message:typing',
  read: 'message:read',
} as const;

/** Server -> client messaging and notification events. Only conversation participants receive them. */
export const MESSAGE_SERVER_EVENTS = {
  new: 'message:new',
  reaction: 'message:reaction',
  deleted: 'message:deleted',
  read: 'message:read',
  typing: 'typing',
  notification: 'notification:new',
} as const;

export type MessageAck =
  { ok: true; message?: unknown; lastReadAt?: string } | { ok: false; error: SignalingError };

/** Per-user sliding-window limits for messaging socket events. */
export const MESSAGING_RATE_LIMITS = {
  eventsPerWindow: 60,
  eventsWindowMs: 10_000,
  sendsPerWindow: 20,
  sendsWindowMs: 10_000,
} as const;

/** Client -> server room events on the authenticated Socket.IO connection. */
export const ROOM_CLIENT_EVENTS = {
  subscribe: 'room:subscribe',
  unsubscribe: 'room:unsubscribe',
  messageSend: 'room:message:send',
} as const;

/** Server -> client room state sync events. Published only to the room channel (and target user). */
export const ROOM_SERVER_EVENTS = {
  state: 'room:state',
  updated: 'room:updated',
  memberJoined: 'room:member_joined',
  memberLeft: 'room:member_left',
  closed: 'room:closed',
  messageNew: 'room:message:new',
  action: 'room:action',
} as const;

export type RoomClientEvent = (typeof ROOM_CLIENT_EVENTS)[keyof typeof ROOM_CLIENT_EVENTS];
export type RoomServerEvent = (typeof ROOM_SERVER_EVENTS)[keyof typeof ROOM_SERVER_EVENTS];

export type RoomAck =
  | { ok: true; roomId?: string; message?: unknown; room?: unknown }
  | { ok: false; error: SignalingError };

export const ROOM_RATE_LIMITS = {
  eventsPerWindow: 60,
  eventsWindowMs: 10_000,
  sendsPerWindow: 20,
  sendsWindowMs: 10_000,
} as const;
