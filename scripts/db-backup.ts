import {
  createWriteStream,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';

/**
 * Logical PostgreSQL backup for Kismet without external client tools (pg_dump).
 *
 * Writes a gzip-compressed JSON Lines archive with a header and one row per line:
 *   {"kind":"kismet-backup","version":1,"createdAt":"...","tables":["users",...]}
 *   {"table":"users","row":{...}}
 *
 * Usage:
 *   DATABASE_URL=postgresql://... npx tsx scripts/db-backup.ts [output-file]
 * Options (env):
 *   BACKUP_DIR              default ./backups
 *   BACKUP_RETENTION_DAYS   default 14 (prunes kismet-*.jsonl.gz in BACKUP_DIR)
 *
 * The backup is taken in a single REPEATABLE READ transaction so all tables are
 * consistent. Connection strings and row data are never printed.
 */
export interface BackupHeader {
  kind: 'kismet-backup';
  version: 1;
  createdAt: string;
  tables: string[];
  rowCounts: Record<string, number>;
}

export async function createBackup(options: {
  databaseUrl: string;
  outputFile: string;
  log?: (line: string) => void;
}): Promise<{ file: string; bytes: number; header: BackupHeader }> {
  const log = options.log ?? ((line: string) => process.stdout.write(`${line}\n`));
  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tableRows = await client.query<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'
       order by table_name`,
    );
    const tables = tableRows.rows.map((row) => row.table_name);
    const rowCounts: Record<string, number> = {};
    for (const table of tables) {
      const count = await client.query<{ count: number }>(
        `select count(*)::int as count from "${table}"`,
      );
      rowCounts[table] = count.rows[0]?.count ?? 0;
    }
    const header: BackupHeader = {
      kind: 'kismet-backup',
      version: 1,
      createdAt: new Date().toISOString(),
      tables,
      rowCounts,
    };

    const gzip = createGzip({ level: 6 });
    const out = createWriteStream(options.outputFile, { mode: 0o600 });
    const writer = pipeline(gzip, out);
    let writeError: Error | null = null;
    gzip.on('error', (error: Error) => {
      writeError = error;
    });
    const write = (line: string) =>
      new Promise<void>((resolveWrite, rejectWrite) => {
        if (writeError) {
          rejectWrite(writeError);
          return;
        }
        if (gzip.write(`${line}\n`)) resolveWrite();
        else gzip.once('drain', resolveWrite);
      });

    await write(JSON.stringify(header));
    for (const table of tables) {
      const result = await client.query<{ row: string }>(
        `select row_to_json(t)::text as row from "${table}" t`,
      );
      for (const record of result.rows) {
        await write(`{"table":${JSON.stringify(table)},"row":${record.row}}`);
      }
    }
    gzip.end();
    await writer;
    await client.query('COMMIT');
    const bytes = statSync(options.outputFile).size;
    log(`backup: ${options.outputFile} (${bytes} bytes, ${tables.length} tables)`);
    return { file: options.outputFile, bytes, header };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure after connection loss
    }
    throw error;
  } finally {
    await client.end();
  }
}

export function pruneBackups(backupDir: string, retentionDays: number, now = Date.now()): string[] {
  const removed: string[] = [];
  if (!existsSync(backupDir)) return removed;
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  for (const name of readdirSync(backupDir)) {
    if (!/^kismet-.*\.jsonl\.gz$/.test(name)) continue;
    const file = join(backupDir, name);
    const info = statSync(file);
    if (info.isFile() && info.mtimeMs < cutoff) {
      unlinkSync(file);
      removed.push(file);
    }
  }
  return removed;
}

async function readHeader(file: string): Promise<BackupHeader> {
  const stream = createInterface({
    input: (await import('node:fs'))
      .createReadStream(file)
      .pipe((await import('node:zlib')).createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of stream) {
    stream.close();
    const parsed = JSON.parse(line) as BackupHeader;
    if (parsed.kind !== 'kismet-backup') throw new Error('Not a Kismet backup file');
    return parsed;
  }
  throw new Error('Empty backup file');
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const backupDir = resolve(process.env.BACKUP_DIR ?? './backups');
  const retention = Number(process.env.BACKUP_RETENTION_DAYS ?? '14');
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = process.argv[2] ?? join(backupDir, `kismet-${stamp}.jsonl.gz`);
  await createBackup({ databaseUrl, outputFile: file });
  const latest = join(backupDir, 'kismet-latest.jsonl.gz');
  if (file.startsWith(backupDir)) {
    const { symlinkSync } = await import('node:fs');
    try {
      unlinkSync(latest);
    } catch {
      // no existing symlink
    }
    symlinkSync(file.slice(backupDir.length + 1), latest);
  }
  const removed = pruneBackups(backupDir, retention);
  if (removed.length > 0)
    process.stdout.write(`backup: pruned ${removed.length} expired file(s)\n`);
  const header = await readHeader(file);
  process.stdout.write(
    `backup: verified header (${header.tables.length} tables, ${Object.values(header.rowCounts).reduce((a, b) => a + b, 0)} rows)\n`,
  );
}

if (process.argv[1]?.endsWith('db-backup.ts')) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
