import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  createRoomInviteSchema,
  createRoomSchema,
  roomBanSchema,
  roomInviteTokenParamsSchema,
  roomJoinRequestSchema,
  roomKickSchema,
  roomListQuerySchema,
  roomMessageSchema,
  roomMessagesQuerySchema,
  roomModerationSchema,
  roomRoleSchema,
  updateRoomSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { RoomsService } from '../services/rooms-service.js';

export interface RoomsRouteDeps {
  ctx: AppContext;
  roomsService: RoomsService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const requestParamsSchema = z.object({ id: uuidSchema, requestId: uuidSchema });
const memberParamsSchema = z.object({ id: uuidSchema, userId: uuidSchema });
const inviteParamsSchema = z.object({ id: uuidSchema, inviteId: uuidSchema });

export async function registerRoomsRoutes(
  app: FastifyInstance,
  deps: RoomsRouteDeps,
): Promise<void> {
  const { roomsService } = deps;
  const prefix = `${API_PREFIX}/rooms`;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(prefix, authed, async (request) => {
    const query = parseOrThrow(roomListQuerySchema, request.query);
    return successEnvelope(await roomsService.listRooms(request.auth!.user.id, query));
  });

  app.post(prefix, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createRoomSchema, request.body);
    const room = await roomsService.createRoom(request.auth!.user.id, input);
    return reply.code(201).send(successEnvelope(room));
  });

  // --- Incoming invites and invite links (static paths before /:id) ----------
  app.get(`${prefix}/invites`, authed, async (request) => {
    return successEnvelope({
      invites: await roomsService.listIncomingInvites(request.auth!.user.id),
    });
  });

  app.post(`${prefix}/invites/:id/accept`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.acceptInviteById(request.auth!.user.id, params.id));
  });

  app.post(`${prefix}/invites/:id/decline`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.declineInvite(request.auth!.user.id, params.id));
  });

  app.get(`${API_PREFIX}/room-invites/:token`, authed, async (request) => {
    const params = parseOrThrow(roomInviteTokenParamsSchema, request.params);
    return successEnvelope(await roomsService.previewInvite(params.token));
  });

  app.post(`${API_PREFIX}/room-invites/:token/accept`, authedMutation, async (request) => {
    const params = parseOrThrow(roomInviteTokenParamsSchema, request.params);
    return successEnvelope(
      await roomsService.acceptInviteToken(request.auth!.user.id, params.token),
    );
  });

  // --- Room CRUD -------------------------------------------------------------
  app.get(`${prefix}/:id`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.getRoom(request.auth!.user.id, params.id));
  });

  app.patch(`${prefix}/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(updateRoomSchema, request.body);
    return successEnvelope(await roomsService.updateRoom(request.auth!.user.id, params.id, input));
  });

  app.delete(`${prefix}/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.deleteRoom(request.auth!.user.id, params.id));
  });

  // --- Join / leave / requests ----------------------------------------------
  app.post(`${prefix}/:id/join`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(roomJoinRequestSchema, request.body ?? {});
    return successEnvelope(await roomsService.joinRoom(request.auth!.user.id, params.id, input));
  });

  app.post(`${prefix}/:id/leave`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.leaveRoom(request.auth!.user.id, params.id));
  });

  app.get(`${prefix}/:id/join-requests`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope({
      requests: await roomsService.listJoinRequests(request.auth!.user.id, params.id),
    });
  });

  app.post(`${prefix}/:id/join-requests/:requestId/approve`, authedMutation, async (request) => {
    const params = parseOrThrow(requestParamsSchema, request.params);
    return successEnvelope(
      await roomsService.approveJoinRequest(request.auth!.user.id, params.id, params.requestId),
    );
  });

  app.post(`${prefix}/:id/join-requests/:requestId/reject`, authedMutation, async (request) => {
    const params = parseOrThrow(requestParamsSchema, request.params);
    return successEnvelope(
      await roomsService.rejectJoinRequest(request.auth!.user.id, params.id, params.requestId),
    );
  });

  // --- Members, roles, bans -------------------------------------------------
  app.post(`${prefix}/:id/members/:userId/kick`, authedMutation, async (request) => {
    const params = parseOrThrow(memberParamsSchema, request.params);
    const input = parseOrThrow(roomKickSchema, request.body ?? {});
    return successEnvelope(
      await roomsService.kickMember(request.auth!.user.id, params.id, params.userId, input.reason),
    );
  });

  app.post(`${prefix}/:id/members/:userId/ban`, authedMutation, async (request) => {
    const params = parseOrThrow(memberParamsSchema, request.params);
    const input = parseOrThrow(roomBanSchema, request.body ?? {});
    return successEnvelope(
      await roomsService.banMember(request.auth!.user.id, params.id, params.userId, input),
    );
  });

  app.delete(`${prefix}/:id/bans/:userId`, authedMutation, async (request) => {
    const params = parseOrThrow(memberParamsSchema, request.params);
    return successEnvelope(
      await roomsService.unbanMember(request.auth!.user.id, params.id, params.userId),
    );
  });

  app.patch(`${prefix}/:id/members/:userId/role`, authedMutation, async (request) => {
    const params = parseOrThrow(memberParamsSchema, request.params);
    const input = parseOrThrow(roomRoleSchema, request.body);
    return successEnvelope(
      await roomsService.setRole(request.auth!.user.id, params.id, params.userId, input.role),
    );
  });

  // --- Invites --------------------------------------------------------------
  app.get(`${prefix}/:id/invites`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope({
      invites: await roomsService.listInvites(request.auth!.user.id, params.id),
    });
  });

  app.post(`${prefix}/:id/invites`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(createRoomInviteSchema, request.body ?? {});
    const invite = await roomsService.createInvite(request.auth!.user.id, params.id, input);
    return reply.code(201).send(successEnvelope(invite));
  });

  app.delete(`${prefix}/:id/invites/:inviteId`, authedMutation, async (request) => {
    const params = parseOrThrow(inviteParamsSchema, request.params);
    return successEnvelope(
      await roomsService.revokeInvite(request.auth!.user.id, params.id, params.inviteId),
    );
  });

  // --- Group video token and moderation -------------------------------------
  app.post(`${prefix}/:id/livekit-token`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await roomsService.livekitToken(request.auth!.user.id, params.id));
  });

  app.post(`${prefix}/:id/moderation`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(roomModerationSchema, request.body);
    return successEnvelope(await roomsService.moderation(request.auth!.user.id, params.id, input));
  });

  // --- Room chat (REST mirror of Socket.IO room chat) -----------------------
  app.get(`${prefix}/:id/messages`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const query = parseOrThrow(roomMessagesQuerySchema, request.query);
    return successEnvelope(
      await roomsService.listRoomMessages(request.auth!.user.id, params.id, query),
    );
  });

  app.post(`${prefix}/:id/messages`, authedMutation, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(roomMessageSchema, request.body);
    const message = await roomsService.sendRoomMessage(request.auth!.user.id, params.id, input);
    return reply.code(201).send(successEnvelope(message));
  });
}
