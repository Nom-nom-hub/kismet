import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { HealthCheckResult } from '@kismet/shared';
import * as schema from './schema/index.js';

export { schema };
export * from './schema/index.js';
export { formatDatabaseError, redactSensitiveText } from './error-format.js';

export type DatabasePool = pg.Pool;
export type Database = ReturnType<typeof createDb>;

export interface DatabasePoolOptions {
  connectionString: string;
  max?: number;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
}

export function createDatabasePool(options: DatabasePoolOptions): DatabasePool {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5000,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30000,
  });
  // Without a listener, an idle-client error (for example a database restart) crashes the process.
  pool.on('error', (error) => {
    console.error(
      JSON.stringify({
        level: 'error',
        component: 'database-pool',
        message: 'Idle PostgreSQL client error',
        error: error.message,
      }),
    );
  });
  return pool;
}

export function createDb(pool: DatabasePool): ReturnType<typeof drizzle<typeof schema>> {
  return drizzle(pool, { schema });
}

/** Runs `SELECT 1` with a hard timeout. Never throws; returns a health check result. */
export async function checkDatabaseHealth(
  pool: DatabasePool,
  timeoutMs = 3000,
): Promise<HealthCheckResult> {
  const startedAt = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      pool.query('select 1'),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Database check timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
    return { status: 'ok', latencyMs: Math.round(performance.now() - startedAt) };
  } catch (error) {
    return {
      status: 'fail',
      latencyMs: Math.round(performance.now() - startedAt),
      message: error instanceof Error ? error.message : 'Database check failed',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function closeDatabasePool(pool: DatabasePool): Promise<void> {
  await pool.end();
}
