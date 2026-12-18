import { loadServerConfig } from '@kismet/config';
import { createDatabasePool } from '@kismet/database';
import { runCleanup } from './services/cleanup-service.js';

/**
 * Container/cron-friendly retention cleanup runner (bundled into dist/cleanup-cli.js).
 * Deletes expired sessions, tokens, notifications, stale login attempts and elapsed
 * invitations. Prints only counts, never member data.
 */
async function main(): Promise<void> {
  const config = loadServerConfig(process.env);
  const pool = createDatabasePool({
    connectionString: config.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: config.DB_CONNECTION_TIMEOUT_MS,
  });
  try {
    const result = await runCleanup(pool);
    console.info(JSON.stringify({ message: '[cleanup] done', ...result }));
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('[cleanup] Failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
