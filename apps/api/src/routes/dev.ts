import type { FastifyInstance } from 'fastify';
import { API_PREFIX, ERROR_CODES, successEnvelope } from '@kismet/shared';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';

export interface DevRouteDeps {
  ctx: AppContext;
}

/**
 * Development inbox for the console email transport. It exists only outside
 * production and only when EMAIL_TRANSPORT=console; everywhere else it is a 404.
 */
export async function registerDevRoutes(app: FastifyInstance, deps: DevRouteDeps): Promise<void> {
  const { config, email } = deps.ctx;

  app.get(`${API_PREFIX}/dev/inbox`, async () => {
    if (config.NODE_ENV === 'production' || email.transport !== 'console') {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Route GET /api/v1/dev/inbox was not found.');
    }
    return successEnvelope({
      transport: 'console',
      delivered: false,
      messages: email.getDevInbox(),
    });
  });
}
