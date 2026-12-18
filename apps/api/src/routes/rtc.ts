import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { ERROR_CODES, successEnvelope } from '@kismet/shared';
import {
  buildIceServers,
  generateTurnCredentials,
  resolveIceTransportPolicy,
} from '@kismet/webrtc';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';
import { requireAuth } from '../plugins/auth.js';

export interface RtcRouteDeps {
  ctx: AppContext;
}

/**
 * `GET /api/v1/rtc/ice-servers` returns the ICE configuration for a call:
 * STUN URLs, short-lived coturn REST credentials and the transport policy.
 * Static TURN secrets never leave the server. Responses are not cacheable.
 */
export async function registerRtcRoutes(app: FastifyInstance, deps: RtcRouteDeps): Promise<void> {
  const { config } = deps.ctx;

  app.get('/api/v1/rtc/ice-servers', { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = request.auth!.user.id;
    const label = `u${createHash('sha256').update(userId).digest('hex').slice(0, 12)}`;
    const turn =
      config.TURN_URLS.length > 0 && config.TURN_STATIC_AUTH_SECRET
        ? generateTurnCredentials({
            secret: config.TURN_STATIC_AUTH_SECRET,
            ttlSeconds: config.TURN_CREDENTIAL_TTL_SECONDS,
            label,
          })
        : null;
    let iceServers;
    try {
      iceServers = buildIceServers({
        stunUrls: config.STUN_URLS,
        turnUrls: turn ? config.TURN_URLS : [],
        turnUsername: turn?.username,
        turnCredential: turn?.credential,
      });
    } catch (error) {
      request.log.error({ err: error }, 'ICE configuration could not be assembled');
      throw new AppError(
        ERROR_CODES.SERVICE_UNAVAILABLE,
        'Calling is not configured correctly. Try again later.',
      );
    }
    const iceTransportPolicy = resolveIceTransportPolicy(config.ICE_TRANSPORT_POLICY);
    reply.header('cache-control', 'no-store');
    return successEnvelope({
      iceServers,
      iceTransportPolicy,
      ttlSeconds: config.TURN_CREDENTIAL_TTL_SECONDS,
    });
  });
}
