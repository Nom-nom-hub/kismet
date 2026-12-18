import { loadServerConfig } from '@kismet/config';
import { createDatabasePool, defaultServerEnv, runMigrations } from './cli-env.js';

async function main(): Promise<void> {
  const config = loadServerConfig(defaultServerEnv());
  const pool = createDatabasePool({
    connectionString: config.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: config.DB_CONNECTION_TIMEOUT_MS,
  });
  try {
    await runMigrations(pool);
    console.info('[migrate] Migrations are up to date.');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('[migrate] Failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
