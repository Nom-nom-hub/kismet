import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  activityListQuerySchema,
  advancedMatchingPreferenceSchema,
  circleInviteSchema,
  circleJoinRequestSchema,
  circleLinkSchema,
  circleListQuerySchema,
  circlePostSchema,
  circlePostsQuerySchema,
  circleReplySchema,
  circleRoleSchema,
  conversationFeedbackSchema,
  conversationPreferencesSchema,
  createCircleSchema,
  interestDiscoveryQuerySchema,
  interestSlugParamsSchema,
  languageExchangePreferenceSchema,
  promptDecksQuerySchema,
  updateCircleSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { AdvancedService } from '../services/advanced-service.js';
import type { ReputationService } from '../services/reputation-service.js';

export interface AdvancedRouteDeps {
  ctx: AppContext;
  advancedService: AdvancedService;
  reputationService: ReputationService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const circleRequestParamsSchema = z.object({ id: uuidSchema, requestId: uuidSchema });
const circleMemberParamsSchema = z.object({ id: uuidSchema, userId: uuidSchema });
const circlePostParamsSchema = z.object({ id: uuidSchema, postId: uuidSchema });
const invitationParamsSchema = z.object({ id: uuidSchema });
const activityParamsSchema = z.object({ id: uuidSchema });

export async function registerAdvancedRoutes(
  app: FastifyInstance,
  deps: AdvancedRouteDeps,
): Promise<void> {
  const { advancedService, reputationService } = deps;
  const prefix = API_PREFIX;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  // --- Circles ---------------------------------------------------------------

  app.get(`${prefix}/circles`, authed, async (request) => {
    const query = parseOrThrow(circleListQuerySchema, request.query);
    return successEnvelope(await advancedService.listCircles(request.auth!.user.id, query));
  });

  app.get(`${prefix}/circles/mine`, authed, async (request) => {
    return successEnvelope(await advancedService.getMyCircles(request.auth!.user.id));
  });

  app.post(`${prefix}/circles`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createCircleSchema, request.body);
    const circle = await advancedService.createCircle(request.auth!.user.id, input);
    return reply.code(201).send(successEnvelope(circle));
  });

  app.post(`${prefix}/circle-invitations/:id/accept`, authedMutation, async (request) => {
    const params = parseOrThrow(invitationParamsSchema, request.params);
    return successEnvelope(
      await advancedService.respondInvitation(request.auth!.user.id, params.id, true),
    );
  });

  app.post(`${prefix}/circle-invitations/:id/decline`, authedMutation, async (request) => {
    const params = parseOrThrow(invitationParamsSchema, request.params);
    return successEnvelope(
      await advancedService.respondInvitation(request.auth!.user.id, params.id, false),
    );
  });

  app.get(`${prefix}/circles/:id`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await advancedService.getCircle(request.auth!.user.id, params.id));
  });

  app.patch(`${prefix}/circles/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(updateCircleSchema, request.body);
    return successEnvelope(
      await advancedService.updateCircle(request.auth!.user.id, params.id, input),
    );
  });

  app.post(`${prefix}/circles/:id/close`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await advancedService.closeCircle(request.auth!.user.id, params.id));
  });

  app.post(`${prefix}/circles/:id/join`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(circleJoinRequestSchema, request.body ?? {});
    return successEnvelope(
      await advancedService.joinCircle(request.auth!.user.id, params.id, input),
    );
  });

  app.delete(`${prefix}/circles/:id/requests/mine`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await advancedService.cancelJoinRequest(request.auth!.user.id, params.id),
    );
  });

  app.post(`${prefix}/circles/:id/requests/:requestId/approve`, authedMutation, async (request) => {
    const params = parseOrThrow(circleRequestParamsSchema, request.params);
    return successEnvelope(
      await advancedService.respondJoinRequest(
        request.auth!.user.id,
        params.id,
        params.requestId,
        true,
      ),
    );
  });

  app.post(`${prefix}/circles/:id/requests/:requestId/reject`, authedMutation, async (request) => {
    const params = parseOrThrow(circleRequestParamsSchema, request.params);
    return successEnvelope(
      await advancedService.respondJoinRequest(
        request.auth!.user.id,
        params.id,
        params.requestId,
        false,
      ),
    );
  });

  app.post(`${prefix}/circles/:id/invitations`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(circleInviteSchema, request.body);
    const result = await advancedService.inviteToCircle(request.auth!.user.id, params.id, input);
    return reply.code(201).send(successEnvelope(result));
  });

  app.post(`${prefix}/circles/:id/leave`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await advancedService.leaveCircle(request.auth!.user.id, params.id));
  });

  app.delete(`${prefix}/circles/:id/members/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(circleMemberParamsSchema, request.params);
    return successEnvelope(
      await advancedService.removeMember(request.auth!.user.id, params.id, params.userId),
    );
  });

  app.patch(`${prefix}/circles/:id/members/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(circleMemberParamsSchema, request.params);
    const input = parseOrThrow(circleRoleSchema, request.body);
    return successEnvelope(
      await advancedService.setMemberRole(request.auth!.user.id, params.id, params.userId, input),
    );
  });

  app.post(`${prefix}/circles/:id/links`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(circleLinkSchema, request.body);
    return successEnvelope(
      await advancedService.linkToCircle(request.auth!.user.id, params.id, input),
    );
  });

  app.get(`${prefix}/circles/:id/posts`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    parseOrThrow(circlePostsQuerySchema, request.query);
    return successEnvelope(await advancedService.listPosts(request.auth!.user.id, params.id));
  });

  app.post(`${prefix}/circles/:id/posts`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(circlePostSchema, request.body);
    const post = await advancedService.createPost(request.auth!.user.id, params.id, input);
    return reply.code(201).send(successEnvelope(post));
  });

  app.delete(`${prefix}/circles/:id/posts/:postId`, authedMutation, async (request) => {
    const params = parseOrThrow(circlePostParamsSchema, request.params);
    return successEnvelope(
      await advancedService.deletePost(request.auth!.user.id, params.id, params.postId),
    );
  });

  app.post(
    `${prefix}/circles/:id/posts/:postId/replies`,
    authedMutation,
    async (request, reply) => {
      const params = parseOrThrow(circlePostParamsSchema, request.params);
      const input = parseOrThrow(circleReplySchema, request.body);
      const created = await advancedService.createReply(
        request.auth!.user.id,
        params.id,
        params.postId,
        input,
      );
      return reply.code(201).send(successEnvelope(created));
    },
  );

  // --- Interest discovery ----------------------------------------------------

  app.get(`${prefix}/discovery/interests`, authed, async (request) => {
    const query = parseOrThrow(interestDiscoveryQuerySchema, request.query);
    return successEnvelope(await advancedService.discoverInterests(request.auth!.user.id, query));
  });

  app.get(`${prefix}/discovery/interests/:slug`, authed, async (request) => {
    const params = parseOrThrow(interestSlugParamsSchema, request.params);
    return successEnvelope(
      await advancedService.getInterestDetail(request.auth!.user.id, params.slug),
    );
  });

  app.get(`${prefix}/discovery/suggestions`, authed, async (request) => {
    return successEnvelope(await advancedService.suggestByInterests(request.auth!.user.id));
  });

  // --- Reputation ------------------------------------------------------------

  app.get(`${prefix}/me/reputation`, authed, async (request) => {
    return successEnvelope(await reputationService.getSummary(request.auth!.user.id));
  });

  app.get(`${prefix}/reputation/matches`, authed, async (request) => {
    return successEnvelope(await reputationService.listRateableMatches(request.auth!.user.id));
  });

  app.post(`${prefix}/reputation/feedback`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(conversationFeedbackSchema, request.body);
    const result = await reputationService.submitFeedback(request.auth!.user.id, input);
    return reply.code(201).send(successEnvelope(result));
  });

  // --- Conversation prompts and preferences ---------------------------------

  app.get(`${prefix}/prompts/daily`, authed, async () => {
    return successEnvelope(await advancedService.getDailyPrompt());
  });

  app.get(`${prefix}/prompts/decks`, authed, async (request) => {
    const query = parseOrThrow(promptDecksQuerySchema, request.query);
    return successEnvelope(await advancedService.getPromptDecks(request.auth!.user.id, query));
  });

  app.get(`${prefix}/me/conversation-preferences`, authed, async (request) => {
    return successEnvelope(await advancedService.getConversationPreferences(request.auth!.user.id));
  });

  app.put(`${prefix}/me/conversation-preferences`, authedMutation, async (request) => {
    const input = parseOrThrow(conversationPreferencesSchema, request.body);
    return successEnvelope(
      await advancedService.updateConversationPreferences(request.auth!.user.id, input),
    );
  });

  // --- Community activities -------------------------------------------------

  app.get(`${prefix}/activities`, authed, async (request) => {
    const query = parseOrThrow(activityListQuerySchema, request.query);
    return successEnvelope(await advancedService.listActivities(request.auth!.user.id, query));
  });

  app.get(`${prefix}/activities/daily`, authed, async (request) => {
    return successEnvelope(await advancedService.getDailyActivity(request.auth!.user.id));
  });

  app.post(`${prefix}/activities/:id/favorite`, authedMutation, async (request) => {
    const params = parseOrThrow(activityParamsSchema, request.params);
    return successEnvelope(
      await advancedService.setActivityFavorite(request.auth!.user.id, params.id, true),
    );
  });

  app.delete(`${prefix}/activities/:id/favorite`, authedMutation, async (request) => {
    const params = parseOrThrow(activityParamsSchema, request.params);
    return successEnvelope(
      await advancedService.setActivityFavorite(request.auth!.user.id, params.id, false),
    );
  });

  app.get(`${prefix}/me/language-exchange`, authed, async (request) => {
    return successEnvelope(await advancedService.getLanguageExchange(request.auth!.user.id));
  });

  app.put(`${prefix}/me/language-exchange`, authedMutation, async (request) => {
    const input = parseOrThrow(languageExchangePreferenceSchema, request.body);
    return successEnvelope(
      await advancedService.updateLanguageExchange(request.auth!.user.id, input),
    );
  });

  // --- Advanced matching preference -----------------------------------------

  app.get(`${prefix}/me/matching/advanced`, authed, async (request) => {
    return successEnvelope(await advancedService.getAdvancedMatching(request.auth!.user.id));
  });

  app.put(`${prefix}/me/matching/advanced`, authedMutation, async (request) => {
    const input = parseOrThrow(advancedMatchingPreferenceSchema, request.body);
    return successEnvelope(await advancedService.setAdvancedMatching(request.auth!.user.id, input));
  });
}
