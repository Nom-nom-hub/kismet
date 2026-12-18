import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import {
  ageAssuranceStartSchema,
  createAppealSchema,
  createReportSchema,
  setBirthdaySchema,
} from '@kismet/validation';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import { requireAuth, requireCsrf } from '../plugins/auth.js';
import type { AgeAssuranceService } from '../services/age-assurance.js';
import type { TrustService } from '../services/trust-service.js';
import { requestMeta } from './auth.js';

export interface SafetyRouteDeps {
  ctx: AppContext;
  trustService: TrustService;
  ageAssurance: AgeAssuranceService;
}

export async function registerSafetyRoutes(
  app: FastifyInstance,
  deps: SafetyRouteDeps,
): Promise<void> {
  const { ctx, trustService, ageAssurance } = deps;
  const prefix = `${API_PREFIX}`;
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(`${prefix}/me/safety`, authed, async (request) => {
    return successEnvelope(await trustService.getOverview(request.auth!.user.id));
  });

  // --- Reports ---------------------------------------------------------------
  app.post(`${prefix}/reports`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createReportSchema, request.body);
    const result = await trustService.createReport(
      request.auth!.user.id,
      input,
      requestMeta(request, ctx.config),
      request.auth!.user.role,
    );
    return reply.code(201).send(successEnvelope(result));
  });

  // --- Age assurance ---------------------------------------------------------
  app.get(`${prefix}/me/age-assurance`, authed, async (request) => {
    return successEnvelope(await ageAssurance.getOverview(request.auth!.user.id));
  });

  app.post(`${prefix}/me/age-assurance/birthday`, authedMutation, async (request) => {
    const input = parseOrThrow(setBirthdaySchema, request.body);
    return successEnvelope(
      await ageAssurance.setBirthday(
        request.auth!.user.id,
        input,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.post(`${prefix}/me/age-assurance/start`, authedMutation, async (request) => {
    const input = parseOrThrow(ageAssuranceStartSchema, request.body);
    return successEnvelope(
      await ageAssurance.startVerification(
        request.auth!.user.id,
        input,
        requestMeta(request, ctx.config),
      ),
    );
  });

  // --- Appeals ---------------------------------------------------------------
  app.get(`${prefix}/appeals/mine`, authed, async (request) => {
    return successEnvelope({ appeals: await trustService.listMyAppeals(request.auth!.user.id) });
  });

  app.post(`${prefix}/appeals`, authedMutation, async (request, reply) => {
    const input = parseOrThrow(createAppealSchema, request.body);
    const appeal = await trustService.createAppeal(
      request.auth!.user.id,
      input,
      requestMeta(request, ctx.config),
      request.auth!.user.role,
    );
    return reply.code(201).send(successEnvelope(appeal));
  });
}
