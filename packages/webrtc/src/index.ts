import { createHmac } from 'node:crypto';

/**
 * WebRTC configuration primitives.
 *
 * Full peer-connection lifecycle management lives in Phase 3. This module owns the
 * configuration boundary so STUN/TURN servers and relay policy come from validated
 * environment config, never from hard-coded values or the browser alone.
 */
export type IceTransportPolicy = 'all' | 'relay';

export const DEFAULT_ICE_TRANSPORT_POLICY: IceTransportPolicy = 'relay';

export interface IceServerConfig {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface IceServersInput {
  stunUrls?: readonly string[];
  turnUrls?: readonly string[];
  turnUsername?: string;
  turnCredential?: string;
}

function cleanUrls(urls: readonly string[] | undefined): string[] {
  if (!urls) return [];
  const seen = new Set<string>();
  for (const url of urls) {
    const trimmed = url.trim();
    if (trimmed) seen.add(trimmed);
  }
  return [...seen];
}

/**
 * Builds the `iceServers` array passed to RTCPeerConnection.
 * STUN entries come first, then one TURN entry with its credentials.
 * Throws when TURN URLs are configured without a username/credential pair.
 */
export function buildIceServers(input: IceServersInput): IceServerConfig[] {
  const servers: IceServerConfig[] = [];

  const stun = cleanUrls(input.stunUrls);
  if (stun.length > 0) servers.push({ urls: stun });

  const turn = cleanUrls(input.turnUrls);
  if (turn.length > 0) {
    if (!input.turnUsername || !input.turnCredential) {
      throw new Error('TURN servers require both a username and a credential');
    }
    servers.push({
      urls: turn,
      username: input.turnUsername,
      credential: input.turnCredential,
    });
  }

  return servers;
}

/**
 * Relay-first privacy default: only relay candidates are gathered, so peers never learn each
 * other's IP address. Operators can explicitly opt down with ICE_TRANSPORT_POLICY=all.
 */
export function resolveIceTransportPolicy(value: string | undefined): IceTransportPolicy {
  return value === 'all' ? 'all' : DEFAULT_ICE_TRANSPORT_POLICY;
}

export interface TurnCredentialOptions {
  /** Shared secret from coturn's `static-auth-secret`. */
  secret: string;
  /** Lifetime in seconds. Keep short (default 1 hour) so leaked credentials expire. */
  ttlSeconds?: number;
  /** Optional user label embedded in the username. */
  label?: string;
  now?: Date;
}

export interface TurnCredentials {
  username: string;
  credential: string;
  expiresAt: Date;
}

/**
 * coturn time-limited credential (REST API format):
 *   username   = "<unix-expiry>:<label>"
 *   credential = base64(HMAC-SHA1(secret, username))
 * The TURN server recomputes the HMAC and rejects expired usernames.
 */
export function generateTurnCredentials(options: TurnCredentialOptions): TurnCredentials {
  if (!options.secret) throw new Error('TURN static auth secret is required');
  const ttl = options.ttlSeconds ?? 3600;
  if (!Number.isInteger(ttl) || ttl <= 0 || ttl > 86400) {
    throw new Error('TURN credential TTL must be an integer between 1 and 86400 seconds');
  }
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + ttl * 1000);
  const unixExpiry = Math.floor(expiresAt.getTime() / 1000);
  const label = (options.label ?? 'kismet').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'kismet';
  const username = `${unixExpiry}:${label}`;
  const credential = createHmac('sha1', options.secret).update(username).digest('base64');
  return { username, credential, expiresAt };
}

/** Media constraints used for 1:1 video: 720p ideal, 16:9, echo cancellation on. */
export const DEFAULT_MEDIA_CONSTRAINTS = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
  video: {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 30, max: 30 },
    facingMode: 'user',
  },
} as const;
