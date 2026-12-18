import type { FastifyInstance } from 'fastify';
import { API_PREFIX, successEnvelope } from '@kismet/shared';
import { usernameSchema } from '@kismet/validation';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { parseOrThrow } from '../errors.js';
import type { ProfileService } from '../services/profile-service.js';

export interface ProfileRouteDeps {
  ctx: AppContext;
  profileService: ProfileService;
}

const usernameParamsSchema = z.object({ username: usernameSchema });

export async function registerProfileRoutes(
  app: FastifyInstance,
  deps: ProfileRouteDeps,
): Promise<void> {
  const { profileService } = deps;

  app.get(`${API_PREFIX}/interests`, async () => {
    return successEnvelope({ interests: await profileService.listInterests() });
  });

  // Public profile: guests may view `public` profiles; members see `members` and
  // `friends` profiles when the visibility rules allow it. Everything else is 404.
  app.get(`${API_PREFIX}/profiles/:username`, async (request) => {
    const params = parseOrThrow(usernameParamsSchema, request.params);
    const viewerId = request.auth?.user.id ?? null;
    const profile = await profileService.getPublicProfile(params.username, viewerId);
    return successEnvelope(profile);
  });
}
