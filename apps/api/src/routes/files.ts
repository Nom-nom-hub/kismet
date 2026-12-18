import type { FastifyInstance } from 'fastify';
import { API_PREFIX, ERROR_CODES } from '@kismet/shared';
import type { AppContext } from '../context.js';
import { AppError } from '../errors.js';

export interface FileRouteDeps {
  ctx: AppContext;
}

export async function registerFileRoutes(app: FastifyInstance, deps: FileRouteDeps): Promise<void> {
  const { storage } = deps.ctx;

  app.get(`${API_PREFIX}/files/avatars/:filename`, async (request, reply) => {
    const { filename } = request.params as { filename?: string };
    const file = filename ? await storage.read(filename) : null;
    if (!file) throw new AppError(ERROR_CODES.NOT_FOUND, 'File not found.');
    return reply
      .header('content-type', file.contentType)
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(file.data);
  });
}
