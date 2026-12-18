import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  API_PREFIX,
  successEnvelope,
  type AdminAppealDecisionResult,
  type AdminPermission,
} from '@kismet/shared';
import {
  adminAuditLogQuerySchema,
  adminCasesQuerySchema,
  adminLoginSchema,
  adminOversightListQuerySchema,
  adminReasonSchema,
  adminRoomParamsSchema,
  adminUserIdParamsSchema,
  adminUsersQuerySchema,
  appealDecisionSchema,
  appealQueueQuerySchema,
  caseAssignSchema,
  caseNoteSchema,
  caseTransitionSchema,
  enforceRestrictionSchema,
  uuidSchema,
} from '@kismet/validation';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import {
  clearAdminCookies,
  requireAdmin,
  requireAdminCsrf,
  requirePermission,
  setAdminCookies,
} from '../plugins/admin-auth.js';
import type { AdminAuthService } from '../services/admin-auth-service.js';
import type { AdminService } from '../services/admin-service.js';
import type { TrustService } from '../services/trust-service.js';
import { authRateLimit, requestMeta } from './auth.js';

export interface AdminRouteDeps {
  ctx: AppContext;
  adminAuthService: AdminAuthService;
  adminService: AdminService;
  trustService: TrustService;
}

const idParamsSchema = z.object({ id: uuidSchema });
const read = (permission: AdminPermission) => ({ preHandler: [requirePermission(permission)] });
const write = (permission: AdminPermission) => ({
  preHandler: [requirePermission(permission), requireAdminCsrf],
});

export async function registerAdminRoutes(
  app: FastifyInstance,
  deps: AdminRouteDeps,
): Promise<void> {
  const { ctx, adminAuthService, adminService, trustService } = deps;
  const prefix = `${API_PREFIX}/admin`;

  // --- Admin auth (separate cookie session) ----------------------------------
  app.post(
    `${prefix}/auth/login`,
    { config: authRateLimit(ctx.config) },
    async (request, reply) => {
      const input = parseOrThrow(adminLoginSchema, request.body);
      const result = await adminAuthService.login(
        input.email,
        input.password,
        requestMeta(request, ctx.config),
      );
      setAdminCookies(reply, ctx.config, result.token, result.csrfToken, result.expiresAt);
      return successEnvelope({ user: result.user });
    },
  );

  app.get(`${prefix}/auth/me`, { preHandler: [requireAdmin] }, async (request) => {
    return successEnvelope({
      user: adminAuthService.toSessionUser(request.adminAuth!.user),
    });
  });

  app.post(
    `${prefix}/auth/logout`,
    { preHandler: [requireAdmin, requireAdminCsrf] },
    async (request, reply) => {
      await adminAuthService.logout(request.adminAuth!, requestMeta(request, ctx.config));
      clearAdminCookies(reply, ctx.config);
      return successEnvelope({ loggedOut: true });
    },
  );

  // --- Moderation cases ------------------------------------------------------
  app.get(`${prefix}/cases`, read('moderation:read'), async (request) => {
    const query = parseOrThrow(adminCasesQuerySchema, request.query);
    return successEnvelope({
      cases: await trustService.listCases(query, request.adminAuth!.user.id),
    });
  });

  app.get(`${prefix}/cases/:id`, read('moderation:read'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await trustService.getCaseDetail(params.id));
  });

  app.post(`${prefix}/cases/:id/assign`, write('moderation:write'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseAssignSchema, request.body ?? {});
    const user = request.adminAuth!.user;
    return successEnvelope(
      await trustService.assignCase(
        user.id,
        params.id,
        input.moderatorId,
        requestMeta(request, ctx.config),
        user.role,
      ),
    );
  });

  app.post(`${prefix}/cases/:id/notes`, write('moderation:write'), async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseNoteSchema, request.body);
    const user = request.adminAuth!.user;
    const detail = await trustService.addCaseNote(
      user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
      user.role,
    );
    return reply.code(201).send(successEnvelope(detail));
  });

  app.patch(`${prefix}/cases/:id`, write('moderation:write'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(caseTransitionSchema, request.body);
    const user = request.adminAuth!.user;
    return successEnvelope(
      await trustService.transitionCase(
        user.id,
        params.id,
        input,
        requestMeta(request, ctx.config),
        user.role,
      ),
    );
  });

  app.post(`${prefix}/cases/:id/enforce`, write('moderation:write'), async (request, reply) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(enforceRestrictionSchema, request.body);
    const user = request.adminAuth!.user;
    const result = await trustService.enforceRestriction(
      user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
      user.role,
    );
    return reply.code(201).send(successEnvelope(result));
  });

  app.post(`${prefix}/restrictions/:id/lift`, write('moderation:write'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(adminReasonSchema, request.body);
    const user = request.adminAuth!.user;
    return successEnvelope(
      await trustService.liftRestriction(
        user.id,
        params.id,
        input.reason,
        requestMeta(request, ctx.config),
        user.role,
      ),
    );
  });

  // --- Appeals ---------------------------------------------------------------
  app.get(`${prefix}/appeals`, read('appeals:read'), async (request) => {
    const query = parseOrThrow(appealQueueQuerySchema, request.query);
    return successEnvelope({
      appeals: await trustService.listAppealsForModeration(query),
    });
  });

  app.get(`${prefix}/appeals/:id`, read('appeals:read'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await trustService.getAppealDetailForAdmin(params.id));
  });

  app.post(`${prefix}/appeals/:id/decide`, write('appeals:write'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(appealDecisionSchema, request.body);
    const user = request.adminAuth!.user;
    await trustService.decideAppeal(
      user.id,
      params.id,
      input,
      requestMeta(request, ctx.config),
      user.role,
    );
    const detail = await trustService.getAppealDetailForAdmin(params.id);
    const restriction = detail.appeal.restriction ?? null;
    const result: AdminAppealDecisionResult = {
      appeal: detail.appeal,
      restored: {
        restrictionLifted: input.decision === 'overturn' && Boolean(restriction?.liftedAt),
        restrictionLiftedAt: restriction?.liftedAt ?? null,
        accountStatus: detail.subject?.status ?? null,
      },
    };
    return successEnvelope(result);
  });

  // --- User management (read + restriction lift through moderation action) ----
  app.get(`${prefix}/users`, read('users:read'), async (request) => {
    const query = parseOrThrow(adminUsersQuerySchema, request.query);
    return successEnvelope({ users: await adminService.listUsers(query) });
  });

  app.get(`${prefix}/users/:id`, read('users:read'), async (request) => {
    const params = parseOrThrow(adminUserIdParamsSchema, request.params);
    return successEnvelope(await adminService.getUserDetail(params.id));
  });

  // --- Rooms and events oversight --------------------------------------------
  app.get(`${prefix}/rooms`, read('oversight:read'), async (request) => {
    const query = parseOrThrow(adminOversightListQuerySchema, request.query);
    return successEnvelope({ rooms: await adminService.listRooms(query) });
  });

  app.get(`${prefix}/rooms/:id`, read('oversight:read'), async (request) => {
    const params = parseOrThrow(adminRoomParamsSchema, request.params);
    return successEnvelope(await adminService.getRoomDetail(params.id));
  });

  app.post(`${prefix}/rooms/:id/close`, write('oversight:write'), async (request) => {
    const params = parseOrThrow(adminRoomParamsSchema, request.params);
    const input = parseOrThrow(adminReasonSchema, request.body);
    const user = request.adminAuth!.user;
    return successEnvelope(
      await adminService.closeRoom(
        user.id,
        user.role,
        params.id,
        input.reason,
        requestMeta(request, ctx.config),
      ),
    );
  });

  app.get(`${prefix}/events`, read('oversight:read'), async (request) => {
    const query = parseOrThrow(adminOversightListQuerySchema, request.query);
    return successEnvelope({ events: await adminService.listEvents(query) });
  });

  app.get(`${prefix}/events/:id`, read('oversight:read'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    return successEnvelope(await adminService.getEventDetail(params.id));
  });

  app.post(`${prefix}/events/:id/cancel`, write('oversight:write'), async (request) => {
    const params = parseOrThrow(idParamsSchema, request.params);
    const input = parseOrThrow(adminReasonSchema, request.body);
    const user = request.adminAuth!.user;
    return successEnvelope(
      await adminService.cancelEvent(
        user.id,
        user.role,
        params.id,
        input.reason,
        requestMeta(request, ctx.config),
      ),
    );
  });

  // --- Metrics and service health --------------------------------------------
  app.get(`${prefix}/metrics`, read('metrics:read'), async () => {
    return successEnvelope(await adminService.getMetrics());
  });

  // --- Audit log viewer -------------------------------------------------------
  app.get(`${prefix}/audit-logs`, read('audit:read'), async (request) => {
    const query = parseOrThrow(adminAuditLogQuerySchema, request.query);
    return successEnvelope({ logs: await trustService.listAuditLogs(query) });
  });
}
