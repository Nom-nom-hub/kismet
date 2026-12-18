import { Redis } from 'ioredis';
import type { HealthCheckResult } from '@kismet/shared';

/**
 * Redis holds ephemeral state only (queues, presence, rate-limit buckets, caches).
 * It is optional in Phase 1: when REDIS_URL is absent the API reports it as skipped.
 */
export function createRedisClient(url: string): Redis {
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 2000,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  });
  // Prevent unhandled 'error' events from crashing the process while Redis is down.
  client.on('error', () => undefined);
  return client;
}

export async function checkRedisHealth(
  redis: Redis | null | undefined,
  timeoutMs = 2000,
): Promise<HealthCheckResult> {
  if (!redis) return { status: 'skipped', message: 'REDIS_URL is not configured' };

  const startedAt = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ping = (async () => {
      if (redis.status === 'wait' || redis.status === 'end') {
        await redis.connect();
      }
      return redis.ping();
    })();
    await Promise.race([
      ping,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Redis check timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
    return { status: 'ok', latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: 'fail',
      latencyMs: Math.round(performance.now() - startedAt),
      message: error instanceof Error ? error.message : 'Redis check failed',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
