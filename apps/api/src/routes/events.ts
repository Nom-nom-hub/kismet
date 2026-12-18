import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  createEventSchema,
  eventListQuerySchema,
  eventRsvpSchema,
  updateEventSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { EventsService } from '../services/events-service.js';

export interface EventsRouteDeps {
  ctx: AppContext;
  eventsService: EventsService;
}

const idParamsSchema = z.object({ id: uuidSchema });

export async function registerEventsRoutes(
  app: FastifyInstance,
  deps: EventsRouteDeps,
): Promise<void> {
  const { eventsService } = deps;
  const prefix = `${API_PREFIX}/events`;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(prefix, authed, async (request) => {
    const query = parseOrThrow(eventListQuerySchema, request.query);
    return successEnvelope(await eventsService.listEvents(request.auth!.user.id, query));
  });

  app.post(prefix, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createEventSchema, request.body);
    const event = await eventsService.createEvent(request.auth!.user.id, input);
    return reply.code(201).send(successEnvelope(event));
  });

  app.get(`${prefix}/:id`, authed, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await eventsService.getEvent(request.auth!.user.id, params.id));
  });

  app.patch(`${prefix}/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(updateEventSchema, request.body);
    return successEnvelope(
      await eventsService.updateEvent(request.auth!.user.id, params.id, input),
    );
  });

  app.post(`${prefix}/:id/rsvp`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(eventRsvpSchema, request.body);
    return successEnvelope(await eventsService.rsvp(request.auth!.user.id, params.id, input));
  });

  app.post(`${prefix}/:id/cancel`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await eventsService.cancelEvent(request.auth!.user.id, params.id));
  });

  app.delete(`${prefix}/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await eventsService.cancelEvent(request.auth!.user.id, params.id));
  });
}
