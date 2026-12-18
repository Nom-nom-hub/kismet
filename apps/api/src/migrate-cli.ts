import { loadServerConfig } from '@kismet/config';
import { createDatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';

/**
 * Container-friendly migration runner (bundled into apps/api/dist/migrate-cli.js).
 * Uses MIGRATIONS_FOLDER when set (the API image copies SQL migrations to /app/migrations).
 */
async function main(): Promise<void> {
  const config = loadServerConfig(process.env);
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
