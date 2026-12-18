import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { API_PREFIX, ERROR_CODES, successEnvelope } from '@kismet/shared';
import {
  appealDecisionSchema,
  auditLogQuerySchema,
  caseAssignSchema,
  caseNoteSchema,
  caseQueueQuerySchema,
  caseTransitionSchema,
  enforceRestrictionSchema,
  uuidSchema,
} from '@kismet/validation';
import type { AppContext } from '../context.js';
import { AppError, parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { TrustService } from '../services/trust-service.js';
import { requestMeta } from './auth.js';

export interface ModerationRouteDeps {
  ctx: AppContext;
  trustService: TrustService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const appealParamsSchema = z.object({ id: uuidSchema });
const liftBodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export async function registerModerationRoutes(
  app: FastifyInstance,
  deps: ModerationRouteDeps,
): Promise<void> {
  const { ctx, trustService } = deps;
  const prefix = `${API_PREFIX}`;

  const requireModerator = async (request: Parameters<typeof requireAuth>[0]): Promise<void> => {
    await requireAuth(request);
    const user = request.auth?.user;
    if (!user) throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Sign in to continue.');
    if (!['moderator', 'admin', 'super_admin'].includes(user.role)) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'Moderator access is required.');
    }
  };
  const modRead = { preHandler: [requireModerator] };
  const modWrite = { preHandler: [requireAuth, requireCsrf, requireModerator] };

  // --- Cases -----------------------------------------------------------------
  app.get(`${prefix}/moderation/cases`, modRead, async (request) => {
    const query = parseOrThrow(caseQueueQuerySchema, request.query);
    return successEnvelope({
      cases: await trustService.listCases(query, request.auth!.user.id),
    });
  });

  app.get(`${prefix}/moderation/cases/:id`, modRead, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await trustService.getCaseDetail(params.id));
  });

  app.post(`${prefix}/moderation/cases/:id/assign`, modWrite, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseAssignSchema, request.body ?? {});
    return successEnvelope(
      await trustService.assignCase(
        request.auth!.user.id,
        params.id,
        input.moderatorId,
        requestMeta(request, ctx.config),
        request.auth!.user.role,
      ),
    );
  });

  app.post(`${prefix}/moderation/cases/:id/notes`, modWrite, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseNoteSchema, request.body);
    const detail = await trustService.addCaseNote(
      request.auth!.user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
      request.auth!.user.role,
    );
    return reply.code(201).send(successEnvelope(detail));
  });

  app.patch(`${prefix}/moderation/cases/:id`, modWrite, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseTransitionSchema, request.body);
    return successEnvelope(
      await trustService.transitionCase(
        request.auth!.user.id,
        params.id,
        input,
        requestMeta(request, ctx.config),
        request.auth!.user.role,
      ),
    );
  });

  app.post(`${prefix}/moderation/cases/:id/enforce`, modWrite, async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(enforceRestrictionSchema, request.body);
    const result = await trustService.enforceRestriction(
      request.auth!.user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
      request.auth!.user.role,
    );
    return reply.code(201).send(successEnvelope(result));
  });

  // --- Restrictions ----------------------------------------------------------
  app.post(`${prefix}/moderation/restrictions/:id/lift`, modWrite, async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(liftBodySchema, request.body);
    return successEnvelope(
      await trustService.liftRestriction(
        request.auth!.user.id,
        params.id,
        input.reason,
        requestMeta(request, ctx.config),
        request.auth!.user.role,
      ),
    );
  });

  // --- Appeals ---------------------------------------------------------------
  app.get(`${prefix}/moderation/appeals`, modRead, async (request) => {
    const query = parseOrThrow(
      z.object({
        status: z
          .enum(['submitted', 'under_review', 'upheld', 'overturned', 'withdrawn'])
          .optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      }),
      request.query,
    );
    return successEnvelope({ appeals: await trustService.listAppealsForModeration(query) });
  });

  app.post(`${prefix}/moderation/appeals/:id/decide`, modWrite, async (request) => {
    const params = parseOrThrow(appealParamsSchema, request.params);
    const input = parseOrThrow(appealDecisionSchema, request.body);
    return successEnvelope(
      await trustService.decideAppeal(
        request.auth!.user.id,
        params.id,
        input,
        requestMeta(request, ctx.config),
        request.auth!.user.role,
      ),
    );
  });

  // --- Audit logs ------------------------------------------------------------
  app.get(`${prefix}/moderation/audit-logs`, modRead, async (request) => {
    const query = parseOrThrow(auditLogQuerySchema, request.query);
    return successEnvelope({ logs: await trustService.listAuditLogs(query) });
  });
}
