import type { FastifyInstance } from 'fastify';
import { ERROR_CODES, LIMITS, successEnvelope } from '@kismet/shared';
import {
  deleteAccountSchema,
  updatePrivacySchema,
  updateProfileSchema,
  uuidSchema,
} from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { AppError, parseOrThrow } from '../errors.js';
import { clearAuthCookies, requireAuth, requireCsrf } from '../plugins/auth.js';
import type { AccountService } from '../services/account-service.js';
import type { AuthService } from '../services/auth-service.js';
import type { ProfileService } from '../services/profile-service.js';
import { AvatarValidationError } from '../services/storage.js';
import { requestMeta } from './auth.js';

export interface MeRouteDeps {
  ctx: AppContext;
  authService: AuthService;
  profileService: ProfileService;
  accountService: AccountService;
}

const sessionParamsSchema = z.object({ id: uuidSchema });

export async function registerMeRoutes(app: FastifyInstance, deps: MeRouteDeps): Promise<void> {
  const { ctx, authService, profileService, accountService } = deps;
  const { config, storage } = ctx;
  const prefix = '/api/v1/me';
  const authed = { preHandler: [requireAuth] };
  const authedMutation = { preHandler: [requireAuth, requireCsrf] };

  app.get(prefix, authed, async (request) => {
    return successEnvelope(await profileService.getMe(request.auth!.user.id));
  });

  app.patch(`${prefix}/profile`, authedMutation, async (request) => {
    const input = parseOrThrow(updateProfileSchema, request.body);
    const me = await profileService.updateProfile(
      request.auth!.user.id,
      input,
      requestMeta(request, config),
    );
    return successEnvelope(me);
  });

  app.patch(`${prefix}/privacy`, authedMutation, async (request) => {
    const input = parseOrThrow(updatePrivacySchema, request.body);
    const me = await profileService.updatePrivacy(
      request.auth!.user.id,
      input,
      requestMeta(request, config),
    );
    return successEnvelope(me);
  });

  app.post(`${prefix}/avatar`, authedMutation, async (request) => {
    let file;
    try {
      file = await request.file();
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 413) {
        throw new AppError(ERROR_CODES.PAYLOAD_TOO_LARGE, 'Images must be 2 MB or smaller.');
      }
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Upload an image file in the avatar field.');
    }
    if (!file) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
        { path: 'avatar', message: 'Choose an image to upload' },
      ]);
    }
    if (!file.mimetype.startsWith('image/')) {
      throw new AppError(
        ERROR_CODES.UNSUPPORTED_MEDIA_TYPE,
        'Upload a JPEG, PNG, WebP or GIF image.',
      );
    }
    let buffer: Buffer;
    try {
      buffer = await file.toBuffer();
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 413) {
        throw new AppError(ERROR_CODES.PAYLOAD_TOO_LARGE, 'Images must be 2 MB or smaller.');
      }
      throw error;
    }

    const userId = request.auth!.user.id;
    const previous = await profileService.getMe(userId);
    let stored;
    try {
      stored = await storage.save(userId, buffer);
    } catch (error) {
      if (error instanceof AvatarValidationError) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'The request contains invalid input.', [
          { path: 'avatar', message: error.message },
        ]);
      }
      throw error;
    }
    const me = await profileService.setAvatar(userId, stored.url, requestMeta(request, config));
    if (previous.profile.avatarUrl && previous.profile.avatarUrl !== stored.url) {
      await storage.remove(previous.profile.avatarUrl);
    }
    return successEnvelope(me);
  });

  app.delete(`${prefix}/avatar`, authedMutation, async (request) => {
    const userId = request.auth!.user.id;
    const previous = await profileService.getMe(userId);
    const me = await profileService.setAvatar(userId, null, requestMeta(request, config));
    if (previous.profile.avatarUrl) await storage.remove(previous.profile.avatarUrl);
    return successEnvelope(me);
  });

  app.get(`${prefix}/sessions`, authed, async (request) => {
    const sessions = await authService.listSessions(
      request.auth!.user.id,
      request.auth!.session.id,
    );
    return successEnvelope({ sessions });
  });

  app.delete(`${prefix}/sessions/:id`, authedMutation, async (request) => {
    const params = parseOrThrow(sessionParamsSchema, request.params);
    const result = await authService.revokeSession(
      request.auth!.user.id,
      params.id,
      requestMeta(request, config),
    );
    return successEnvelope(result);
  });

  app.post(`${prefix}/sessions/revoke-all`, authedMutation, async (request) => {
    const result = await authService.revokeAllSessions(
      request.auth!.user.id,
      request.auth!.session.id,
      requestMeta(request, config),
    );
    return successEnvelope(result);
  });

  app.get(`${prefix}/export`, authed, async (request, reply) => {
    const data = await accountService.exportAccount(request.auth!.user.id);
    reply.header('cache-control', 'no-store');
    return successEnvelope(data);
  });

  app.delete(prefix, authedMutation, async (request, reply) => {
    const input = parseOrThrow(deleteAccountSchema, request.body);
    await accountService.deleteAccount(
      request.auth!.user.id,
      input.password,
      requestMeta(request, config),
    );
    clearAuthCookies(reply, config);
    return successEnvelope({ deleted: true });
  });
}

export { LIMITS };
