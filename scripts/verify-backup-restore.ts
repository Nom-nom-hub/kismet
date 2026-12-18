import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsxCommand } from '@kismet/config/local-commands';
import { createDatabasePool, createDb } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase } from '@kismet/database/testing';

/**
 * Real backup/restore drill for Phase 10: migrates and seeds an embedded PostgreSQL,
 * backs it up with scripts/db-backup.ts, restores into a fresh database with
 * scripts/db-restore.ts, then compares row counts and confirms the restored data is usable.
 * Run: npx tsx scripts/verify-backup-restore.ts
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function main(): Promise<void> {
  const embedded = await startEmbeddedDatabase();
  const backupDir = mkdtempSync(join(tmpdir(), 'kismet-backup-drill-'));
  const targetUrl = new URL(embedded.connectionString);
  targetUrl.pathname = '/kismet_restore';
  const tsx = tsxCommand(root, []);

  try {
    const sourcePool = createDatabasePool({ connectionString: embedded.connectionString, max: 2 });
    await runMigrations(sourcePool);
    await seedDatabase(createDb(sourcePool));
    const counts = async (pool: ReturnType<typeof createDatabasePool>) => {
      const result = await pool.query<{
        tables: number;
        users: number;
        messages: number;
        sessions: number;
      }>(
        `select
          (select count(*)::int from information_schema.tables where table_schema='public' and table_type='BASE TABLE') as tables,
          (select count(*)::int from users) as users,
          (select count(*)::int from messages) as messages,
          (select count(*)::int from sessions) as sessions`,
      );
      return result.rows[0];
    };
    const before = await counts(sourcePool);
    await sourcePool.end();

    execFileSync(tsx.command, [...tsx.args, 'scripts/db-backup.ts'], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: embedded.connectionString, BACKUP_DIR: backupDir },
      stdio: 'inherit',
    });

    // Fresh target database in the same embedded server (no schema, no rows).
    await embeddedCreateDatabase(embedded, 'kismet_restore');

    execFileSync(
      tsx.command,
      [...tsx.args, 'scripts/db-restore.ts', join(backupDir, 'kismet-latest.jsonl.gz')],
      {
        cwd: root,
        env: { ...process.env, TARGET_DATABASE_URL: targetUrl.toString() },
        stdio: 'inherit',
      },
    );

    const targetPool = createDatabasePool({ connectionString: targetUrl.toString(), max: 2 });
    const after = await counts(targetPool);
    // Prove the restored database accepts new writes and sequences were reset.
    const inserted = await targetPool.query<{ id: string }>(
      `insert into sessions (user_id, token_hash, expires_at)
       select id, 'post-restore-session-token', now() + interval '1 day' from users limit 1
       returning id`,
    );
    await targetPool.query('delete from sessions where id = $1', [inserted.rows[0]?.id]);
    await targetPool.end();

    process.stdout.write(`${JSON.stringify({ source: before, restored: after })}\n`);
    if (!before || !after) throw new Error('Missing counts');
    if (
      before.tables !== after.tables ||
      before.users !== after.users ||
      before.messages !== after.messages ||
      before.sessions !== after.sessions
    ) {
      throw new Error('Restored counts do not match the source database');
    }
    process.stdout.write('backup/restore drill passed\n');
  } finally {
    await embedded.stop();
    rmSync(backupDir, { recursive: true, force: true });
  }
}

async function embeddedCreateDatabase(
  embedded: Awaited<ReturnType<typeof startEmbeddedDatabase>>,
  name: string,
): Promise<void> {
  const pool = createDatabasePool({ connectionString: embedded.connectionString, max: 1 });
  try {
    await pool.query(`create database "${name}"`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
