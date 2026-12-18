import { createDatabasePool } from './index.js';
import { defaultServerEnv } from './cli-env.js';

async function main(): Promise<void> {
  const env = defaultServerEnv();
  const connectionString = env.DATABASE_URL ?? env.DATABASE_URL_HOST;
  if (!connectionString) throw new Error('DATABASE_URL (or DATABASE_URL_HOST) must be set.');

  const pool = createDatabasePool({ connectionString, max: 1, connectionTimeoutMillis: 5000 });
  try {
    const version = await pool.query<{ version: string }>('select version()');
    const tables = await pool.query<{ count: string }>(
      "select count(*)::text as count from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'",
    );
    const migrations = await pool.query<{ count: string }>(
      "select count(*)::text as count from information_schema.tables where table_schema = 'drizzle' and table_name = '__drizzle_migrations'",
    );
    const applied =
      migrations.rows[0]?.count === '1'
        ? await pool.query<{ count: string }>(
            'select count(*)::text as count from drizzle.__drizzle_migrations',
          )
        : { rows: [{ count: '0' }] };
    console.info(`[verify] ${version.rows[0]?.version ?? 'unknown server'}`);
    console.info(`[verify] public tables: ${tables.rows[0]?.count ?? '0'}`);
    console.info(`[verify] applied migrations: ${applied.rows[0]?.count ?? '0'}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('[verify] Failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
