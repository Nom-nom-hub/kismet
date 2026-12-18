import type { FastifyInstance } from 'fastify';
import {
  ERROR_CODES,
  HEALTH_PATHS,
  errorEnvelope,
  successEnvelope,
  type HealthCheckResult,
  type HealthReport,
} from '@kismet/shared';
import { checkDatabaseHealth, type DatabasePool } from '@kismet/database';
import type { Redis } from 'ioredis';
import { parseOrThrow } from '../errors.js';
import { healthQuerySchema } from '@kismet/validation';
import { checkRedisHealth } from '../redis.js';
import type { ServerConfig } from '@kismet/config';

export interface HealthRouteDeps {
  config: ServerConfig;
  pool: DatabasePool;
  redis: Redis | null;
}

const SERVICE_NAME = 'kismet-api';

export async function registerHealthRoutes(
  app: FastifyInstance,
  deps: HealthRouteDeps,
): Promise<void> {
  const { config, pool, redis } = deps;
  const base = {
    service: SERVICE_NAME,
    version: config.APP_VERSION,
    environment: config.NODE_ENV,
  };
  const uptimeSeconds = (): number => Math.round(process.uptime());

  // Liveness: the process is up. No dependency checks.
  app.get(HEALTH_PATHS.liveness, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return successEnvelope({ status: 'ok', ...base, uptimeSeconds: uptimeSeconds() });
  });

  // Readiness: can this instance serve traffic? Checks PostgreSQL and (if configured) Redis.
  app.get(HEALTH_PATHS.readiness, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const [database, redisResult] = await Promise.all([
      checkDatabaseHealth(pool, 3000),
      checkRedisHealth(redis, 2000),
    ]);
    const checks: Record<string, HealthCheckResult> = { database, redis: redisResult };
    const ready = database.status === 'ok' && redisResult.status !== 'fail';
    if (!ready) {
      return reply.code(503).send(
        errorEnvelope({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Service is not ready.',
          details: { checks },
          requestId: request.id,
        }),
      );
    }
    return successEnvelope({ status: 'ok', ...base, uptimeSeconds: uptimeSeconds(), checks });
  });

  // Public API health document. `?verbose=true` includes dependency checks.
  app.get(HEALTH_PATHS.api, async (request) => {
    const query = parseOrThrow(healthQuerySchema, request.query);
    const report: HealthReport = {
      status: 'ok',
      ...base,
      timestamp: new Date().toISOString(),
      uptimeSeconds: uptimeSeconds(),
    };
    if (query.verbose) {
      const [database, redisResult] = await Promise.all([
        checkDatabaseHealth(pool, 3000),
        checkRedisHealth(redis, 2000),
      ]);
      report.checks = { database, redis: redisResult };
      report.status = database.status === 'ok' && redisResult.status !== 'fail' ? 'ok' : 'degraded';
    }
    return successEnvelope(report);
  });
}
