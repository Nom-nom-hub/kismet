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
