import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import type { GroupVideoConfig, LiveKitTokenResponse, RoomRole } from '@kismet/shared';

/**
 * Adapter boundary for the SFU. Route code and room services only depend on this
 * interface, so a real LiveKit server (or a different adapter in tests) can be
 * swapped in without touching HTTP handlers.
 *
 * Security contract:
 * - The API secret is held only inside this adapter and is never returned by
 *   `getPublicConfig` or embedded in anything except the signed JWT.
 * - Tokens are scoped to one namespaced LiveKit room, identity = Kismet user id.
 * - Hosts/co-hosts/moderators get `roomAdmin`; participants only publish/subscribe.
 */
export interface LiveKitAdapter {
  readonly configured: boolean;
  getPublicConfig(): GroupVideoConfig;
  /** Namespaced LiveKit room name for a Kismet room. */
  roomNameFor(roomId: string): string;
  /** Returns null when LiveKit is not configured. */
  mintToken(input: {
    roomId: string;
    userId: string;
    displayName: string;
    role: RoomRole;
  }): Promise<LiveKitTokenResponse | null>;
  /** Best-effort SFU cleanup. Returns true when a configured server was called. */
  removeParticipant(roomName: string, userId: string): Promise<boolean>;
  endRoom(roomName: string): Promise<boolean>;
  /** Test hook that checks the grant set for a known key; never exposed over HTTP. */
  verifyToken?(token: string): Promise<Record<string, unknown>>;
}

interface LiveKitAdapterOptions {
  enabled: boolean;
  url?: string | undefined;
  apiKey?: string | undefined;
  apiSecret?: string | undefined;
  log?: { warn(obj: unknown, msg: string): void };
  /** Clock override for tests. */
  now?: () => number;
}

const TOKEN_TTL_SECONDS = 2 * 60 * 60;

export function namespacedRoomName(roomId: string): string {
  return `kismet_room_${roomId.replace(/-/g, '').toLowerCase()}`;
}

function toHttpUrl(wsUrl: string): string {
  if (wsUrl.startsWith('wss://')) return `https://${wsUrl.slice('wss://'.length)}`;
  if (wsUrl.startsWith('ws://')) return `http://${wsUrl.slice('ws://'.length)}`;
  return wsUrl;
}

export function createLiveKitAdapter(options: LiveKitAdapterOptions): LiveKitAdapter {
  const { enabled, url, apiKey, apiSecret, log } = options;
  const configured = Boolean(enabled && url && apiKey && apiSecret);
  const now = options.now ?? (() => Date.now());
  let roomService: RoomServiceClient | null = null;

  function service(): RoomServiceClient | null {
    if (!configured || !url || !apiKey || !apiSecret) return null;
    if (!roomService) roomService = new RoomServiceClient(toHttpUrl(url), apiKey, apiSecret);
    return roomService;
  }

  return {
    configured,
    getPublicConfig(): GroupVideoConfig {
      return configured && url ? { configured: true, url } : { configured: false, url: null };
    },
    roomNameFor(roomId: string): string {
      return namespacedRoomName(roomId);
    },
    async mintToken(input): Promise<LiveKitTokenResponse | null> {
      if (!configured || !url || !apiKey || !apiSecret) return null;
      const roomName = namespacedRoomName(input.roomId);
      const canModerate =
        input.role === 'host' || input.role === 'co_host' || input.role === 'moderator';
      const token = new AccessToken(apiKey, apiSecret, {
        identity: input.userId,
        name: input.displayName,
        ttl: TOKEN_TTL_SECONDS,
        metadata: JSON.stringify({ role: input.role, roomId: input.roomId }),
      });
      token.addGrant({
        roomJoin: true,
        room: roomName,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
        hidden: false,
        ...(canModerate ? { roomAdmin: true } : {}),
      });
      const jwt = await token.toJwt();
      return {
        token: jwt,
        url,
        roomName,
        identity: input.userId,
        expiresAt: new Date(now() + TOKEN_TTL_SECONDS * 1000).toISOString(),
      };
    },
    async removeParticipant(roomName: string, userId: string): Promise<boolean> {
      const client = service();
      if (!client) return false;
      try {
        await client.removeParticipant(roomName, userId);
        return true;
      } catch (error) {
        log?.warn({ err: error, roomName }, 'LiveKit removeParticipant failed (best effort)');
        return false;
      }
    },
    async endRoom(roomName: string): Promise<boolean> {
      const client = service();
      if (!client) return false;
      try {
        await client.deleteRoom(roomName);
        return true;
      } catch (error) {
        log?.warn({ err: error, roomName }, 'LiveKit deleteRoom failed (best effort)');
        return false;
      }
    },
    ...(configured && apiKey && apiSecret
      ? {
          async verifyToken(token: string): Promise<Record<string, unknown>> {
            const { TokenVerifier } = await import('livekit-server-sdk');
            const verifier = new TokenVerifier(apiKey, apiSecret);
            const claims = await verifier.verify(token);
            return claims as unknown as Record<string, unknown>;
          },
        }
      : {}),
  };
}
