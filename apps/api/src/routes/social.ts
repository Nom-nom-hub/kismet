import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  blockUserSchema,
  discoveryPeopleQuerySchema,
  friendRequestSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { SocialService } from '../services/social-service.js';
import { requestMeta } from './auth.js';

export interface SocialRouteDeps {
  ctx: AppContext;
  socialService: SocialService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const userIdParamsSchema = z.object({ userId: uuidSchema });

export async function registerSocialRoutes(
  app: FastifyInstance,
  deps: SocialRouteDeps,
): Promise<void> {
  const { ctx, socialService } = deps;
  const prefix = `${API_PREFIX}`;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  // --- Friends ---------------------------------------------------------------
  app.get(`${prefix}/friends`, authed, async (request) => {
    return successEnvelope(await socialService.getFriendList(request.auth!.user.id));
  });

  app.get(`${prefix}/friends/suggestions`, authed, async (request) => {
    return successEnvelope({
      suggestions: await socialService.getSuggestions(request.auth!.user.id),
    });
  });

  app.get(`${prefix}/friends/status/:userId`, authed, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope(
      await socialService.getFriendStatus(request.auth!.user.id, params.userId),
    );
  });

  app.get(`${prefix}/friends/:userId/mutual`, authed, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope({
      mutualFriends: await socialService.listMutualFriends(request.auth!.user.id, params.userId),
    });
  });

  app.post(`${prefix}/friends/requests`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(friendRequestSchema, request.body);
    const result = await socialService.sendFriendRequest(
      request.auth!.user.id,
      input.username,
      requestMeta(request, ctx.config),
    );
    return reply.code(201).send(successEnvelope(result));
  });

  app.post(`${prefix}/friends/requests/:id/accept`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await socialService.acceptFriendRequest(
        request.auth!.user.id,
        params.id,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.post(`${prefix}/friends/requests/:id/decline`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await socialService.declineFriendRequest(
        request.auth!.user.id,
        params.id,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.delete(`${prefix}/friends/requests/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await socialService.cancelFriendRequest(
        request.auth!.user.id,
        params.id,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.delete(`${prefix}/friends/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope(
      await socialService.removeFriend(
        request.auth!.user.id,
        params.userId,
        requestMeta(request, ctx.config),
      ),
    );
  });

  // --- Blocks -----------------------------------------------------------------
  app.get(`${prefix}/blocks`, authed, async (request) => {
    return successEnvelope({ blocked: await socialService.listBlocks(request.auth!.user.id) });
  });

  app.post(`${prefix}/blocks`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(blockUserSchema, request.body);
    const result = await socialService.blockUser(
      request.auth!.user.id,
      input.userId,
      input.reason,
      requestMeta(request, ctx.config),
    );
    return reply.code(201).send(successEnvelope(result));
  });

  app.delete(`${prefix}/blocks/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope(
      await socialService.unblockUser(
        request.auth!.user.id,
        params.userId,
        requestMeta(request, ctx.config),
      ),
    );
  });

  // --- Discovery --------------------------------------------------------------
  app.get(`${prefix}/discover/people`, authed, async (request) => {
    const query = parseOrThrow(discoveryPeopleQuerySchema, request.query);
    return successEnvelope(await socialService.discoverPeople(request.auth!.user.id, query));
  });

  app.get(`${prefix}/discover/meta`, authed, async () => {
    return successEnvelope(await socialService.discoveryMeta());
  });

  // --- Recently met -----------------------------------------------------------
  app.get(`${prefix}/recently-met`, authed, async (request) => {
    return successEnvelope(await socialService.listRecentlyMet(request.auth!.user.id));
  });

  app.delete(`${prefix}/recently-met`, authedMutation, async (request) => {
    return successEnvelope(await socialService.clearRecentlyMet(request.auth!.user.id));
  });

  app.delete(`${prefix}/recently-met/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope(
      await socialService.removeRecentlyMet(request.auth!.user.id, params.userId),
    );
  });

  app.post(`${prefix}/recently-met/:userId/invite`, authedMutation, async (request) => {
    const params = parseOrThrow(userIdParamsSchema, request.params);
    return successEnvelope(
      await socialService.sendReconnectInvite(
        request.auth!.user.id,
        params.userId,
        requestMeta(request, ctx.config),
      ),
    );
  });
}
