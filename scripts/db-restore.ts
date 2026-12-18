import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import pg from 'pg';
import { runMigrations } from '@kismet/database/migrator';
import type { BackupHeader } from './db-backup.js';

/**
 * Restores a Kismet logical backup (scripts/db-backup.ts) into a target database.
 *
 * Usage:
 *   TARGET_DATABASE_URL=postgresql://... npx tsx scripts/db-restore.ts <backup-file>
 *
 * Procedure (single transaction; any failure leaves the target unchanged):
 *   1. Apply forward-only migrations to the target.
 *   2. Truncate all public tables and load rows with session_replication_role=replica.
 *   3. Reset serial/identity sequences and compare row counts with the backup header.
 *
 * Requires a database role allowed to set session_replication_role (superuser, or
 * rds_superuser on RDS-style managed databases). For point-in-time recovery on managed
 * Postgres, use the provider's restore tooling instead.
 */
export async function restoreBackup(options: {
  targetDatabaseUrl: string;
  file: string;
  log?: (line: string) => void;
}): Promise<{ tables: number; rows: number }> {
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const client = new pg.Client({ connectionString: options.targetDatabaseUrl });
  await client.connect();
  try {
    await runMigrations(client as unknown as pg.Pool);

    let header: BackupHeader | null = null;
    let currentTable: string | null = null;
    let batch: string[] = [];
    const restoredCounts: Record<string, number> = {};
    const stream = createInterface({
      input: createReadStream(options.file).pipe(createGunzip()),
      crlfDelay: Infinity,
    });

    const flush = async () => {
      if (!currentTable || batch.length === 0) return;
      const sql = `insert into "${currentTable}" select * from json_populate_recordset(null::"${currentTable}", $1::json)`;
      await client.query(sql, [`[${batch.join(',')}]`]);
      restoredCounts[currentTable] = (restoredCounts[currentTable] ?? 0) + batch.length;
      batch = [];
    };

    // Read the header first so we can prepare the transaction before loading rows.
    let started = false;
    const startRestore = async (parsedHeader: BackupHeader) => {
      header = parsedHeader;
      await client.query('BEGIN');
      const tables = parsedHeader.tables
        .map((table) => `"${table.replace(/"/g, '""')}"`)
        .join(', ');
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(`truncate table ${tables} restart identity cascade`);
      started = true;
    };

    for await (const line of stream) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line) as
        BackupHeader | { table: string; row: Record<string, unknown> };
      if (!header) {
        const parsedHeader = entry as BackupHeader;
        if (parsedHeader.kind !== 'kismet-backup' || parsedHeader.version !== 1) {
          throw new Error('Unsupported backup format or version');
        }
        await startRestore(parsedHeader);
        continue;
      }
      const { table, row } = entry as { table: string; row: Record<string, unknown> };
      if (!(header as BackupHeader).tables.includes(table)) {
        throw new Error(`Backup row references unknown table: ${table}`);
      }
      if (currentTable && table !== currentTable) {
        await flush();
      }
      currentTable = table;
      batch.push(JSON.stringify(row));
      if (batch.length >= 250) await flush();
    }
    if (!started || !header) throw new Error('Backup file has no header');
    await flush();
    await client.query('SET LOCAL session_replication_role = origin');

    // Reset sequences for serial / identity columns so new inserts do not collide.
    const sequenceRows = await client.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
       where table_schema = 'public' and (column_default like 'nextval(%' or is_identity = 'YES')`,
    );
    for (const seq of sequenceRows.rows) {
      await client.query(
        `select setval(pg_get_serial_sequence($1, $2),
           coalesce((select max("${seq.column_name}") from "${seq.table_name}"), 1),
           (select count(*) > 0 from "${seq.table_name}"))`,
        [seq.table_name, seq.column_name],
      );
    }

    const restoredHeader = header as BackupHeader;
    const mismatches: string[] = [];
    for (const table of restoredHeader.tables) {
      const expected = restoredHeader.rowCounts[table] ?? 0;
      const actual = restoredCounts[table] ?? 0;
      if (expected !== actual) mismatches.push(`${table}: expected ${expected}, got ${actual}`);
    }
    if (mismatches.length > 0) {
      throw new Error(`Row count mismatch: ${mismatches.join('; ')}`);
    }
    await client.query('COMMIT');
    const tables = restoredHeader.tables.length;
    const rows = Object.values(restoredCounts).reduce((sum, count) => sum + count, 0);
    log(`restore: ok (${tables} tables, ${rows} rows, sequences reset)`);
    return { tables, rows };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw error;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const targetDatabaseUrl = process.env.TARGET_DATABASE_URL;
  const file = process.argv[2];
  if (!targetDatabaseUrl) throw new Error('TARGET_DATABASE_URL is required');
  if (!file) throw new Error('Usage: db-restore.ts <backup-file>');
  await restoreBackup({ targetDatabaseUrl, file });
}

if (process.argv[1]?.endsWith('db-restore.ts')) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
