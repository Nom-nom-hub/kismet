import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  notificationPreferencesSchema,
  paginationQuerySchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { NotificationService } from '../services/notification-service.js';

export interface NotificationRouteDeps {
  notificationService: NotificationService;
}

const idParamsSchema = z.object({ id: uuidSchema });

export async function registerNotificationRoutes(
  app: FastifyInstance,
  deps: NotificationRouteDeps,
): Promise<void> {
  const { notificationService } = deps;
  const prefix = `${API_PREFIX}/notifications`;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(prefix, authed, async (request) => {
    const query = parseOrThrow(paginationQuerySchema, request.query);
    return successEnvelope(await notificationService.list(request.auth!.user.id, query));
  });

  app.get(`${prefix}/unread-count`, authed, async (request) => {
    return successEnvelope({ count: await notificationService.unreadCount(request.auth!.user.id) });
  });

  app.post(`${prefix}/read-all`, authedMutation, async (request) => {
    return successEnvelope(await notificationService.markAllRead(request.auth!.user.id));
  });

  app.post(`${prefix}/:id/read`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await notificationService.markRead(request.auth!.user.id, params.id));
  });

  app.patch(`${API_PREFIX}/me/notifications`, authedMutation, async (request) => {
    const input = parseOrThrow(notificationPreferencesSchema, request.body);
    const preferences = await notificationService.updatePreferences(request.auth!.user.id, input);
    return successEnvelope({ preferences });
  });
}
