import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ServerConfig } from '@kismet/config';
import type { DatabasePool } from '@kismet/database';
import { ERROR_CODES } from '@kismet/shared';
import { AppError } from '../errors.js';
import type { MetricsRegistry } from '../metrics.js';

export interface MetricsRouteDeps {
  config: ServerConfig;
  pool: DatabasePool;
  registry: MetricsRegistry;
  getWsConnections: () => number;
}

function tokenMatches(header: string | undefined, expected: string): boolean {
  if (!header) return false;
  const value = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(value, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Prometheus text metrics endpoint. When METRICS_TOKEN is configured the request must
 * carry `Authorization: Bearer <token>`; otherwise the route is open and should be
 * restricted to the internal network or proxy. No member data or labels are exposed.
 */
export async function registerMetricsRoute(
  app: FastifyInstance,
  deps: MetricsRouteDeps,
): Promise<void> {
  const { config, pool, registry, getWsConnections } = deps;
  app.get('/metrics', async (request, reply) => {
    if (
      config.METRICS_TOKEN &&
      !tokenMatches(request.headers.authorization, config.METRICS_TOKEN)
    ) {
      throw new AppError(ERROR_CODES.UNAUTHENTICATED, 'Metrics authentication is required.');
    }
    let matchmakingQueueDepth = 0;
    let activeRooms = 0;
    try {
      const queue = await pool.query<{ count: string }>(
        'select count(*)::text as count from matchmaking_queue',
      );
      matchmakingQueueDepth = Number(queue.rows[0]?.count ?? 0);
      const rooms = await pool.query<{ count: string }>(
        "select count(*)::text as count from rooms where status = 'live'",
      );
      activeRooms = Number(rooms.rows[0]?.count ?? 0);
    } catch (error) {
      request.log.warn({ err: error }, 'Metrics database gauges unavailable');
    }
    reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8');
    reply.header('cache-control', 'no-store');
    return registry.render({
      wsConnections: getWsConnections(),
      matchmakingQueueDepth,
      activeRooms,
      errors5xx: 0,
    });
  });
}
