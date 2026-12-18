import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  createConversationSchema,
  messageReactionSchema,
  paginationQuerySchema,
  reportMessageSchema,
  sendMessageSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { MessagingService } from '../services/messaging-service.js';
import { requestMeta } from './auth.js';

export interface MessagingRouteDeps {
  ctx: AppContext;
  messagingService: MessagingService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const messageParamsSchema = z.object({ id: uuidSchema });
const messageReadBodySchema = z.object({ messageId: uuidSchema.optional() });
const emojiParamsSchema = z.object({ id: uuidSchema, emoji: z.string().min(1).max(16) });
const messageListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().min(1).max(512).optional(),
});
const conversationListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).max(512).optional(),
});

export async function registerMessagingRoutes(
  app: FastifyInstance,
  deps: MessagingRouteDeps,
): Promise<void> {
  const { ctx, messagingService } = deps;
  const prefix = API_PREFIX;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(`${prefix}/conversations`, authed, async (request) => {
    const query = parseOrThrow(conversationListQuerySchema, request.query);
    return successEnvelope(await messagingService.listConversations(request.auth!.user.id, query));
  });

  app.post(`${prefix}/conversations`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createConversationSchema, request.body);
    const conversation = await messagingService.createConversation(
      request.auth!.user.id,
      input.username,
    );
    return reply.code(201).send(successEnvelope(conversation));
  });

  app.get(`${prefix}/conversations/:id`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await messagingService.getConversation(request.auth!.user.id, params.id),
    );
  });

  app.get(`${prefix}/conversations/:id/messages`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const query = parseOrThrow(messageListQuerySchema, request.query);
    return successEnvelope(
      await messagingService.listMessages(request.auth!.user.id, params.id, query),
    );
  });

  app.post(`${prefix}/conversations/:id/messages`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(sendMessageSchema, request.body);
    const message = await messagingService.sendMessage(
      request.auth!.user.id,
      params.id,
      {
        body: input.body,
        ...(input.clientId ? { clientId: input.clientId } : {}),
      },
      requestMeta(request, ctx.config),
    );
    return reply.code(201).send(successEnvelope(message));
  });

  app.post(`${prefix}/conversations/:id/read`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const body = parseOrThrow(messageReadBodySchema, request.body ?? {});
    return successEnvelope(
      await messagingService.markRead(request.auth!.user.id, params.id, body.messageId),
    );
  });

  app.post(`${prefix}/conversations/:id/block`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(
      await messagingService.blockFromConversation(
        request.auth!.user.id,
        params.id,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.post(`${prefix}/messages/:id/reactions`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(messageParamsSchema, request.params);
    const input = parseOrThrow(messageReactionSchema, request.body);
    const reactions = await messagingService.addReaction(
      request.auth!.user.id,
      params.id,
      input.emoji,
    );
    return reply.code(201).send(successEnvelope({ reactions }));
  });

  app.delete(`${prefix}/messages/:id/reactions/:emoji`, authedMutation, async (request) => {
    const params = parseOrThrow(emojiParamsSchema, request.params);
    let emoji = params.emoji;
    try {
      emoji = decodeURIComponent(params.emoji);
    } catch {
      // Use the raw value when it is not valid percent-encoding.
    }
    const reactions = await messagingService.removeReaction(
      request.auth!.user.id,
      params.id,
      emoji,
    );
    return successEnvelope({ reactions });
  });

  app.delete(`${prefix}/messages/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(messageParamsSchema, request.params);
    return successEnvelope(
      await messagingService.deleteMessage(
        request.auth!.user.id,
        params.id,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.post(`${prefix}/messages/:id/report`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(messageParamsSchema, request.params);
    const input = parseOrThrow(reportMessageSchema, request.body);
    const result = await messagingService.reportMessage(
      request.auth!.user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
    );
    return reply.code(201).send(successEnvelope(result));
  });

  void paginationQuerySchema;
}
