import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

/**
 * Test-only helper: boots a real, throwaway PostgreSQL server with the embedded
 * binaries installed as a dev dependency. No Docker and no system Postgres needed.
 * Used by the database tests and the API readiness test.
 */
export interface EmbeddedDatabase {
  connectionString: string;
  port: number;
  databaseDir: string;
  stop: () => Promise<void>;
}

export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const port = address.port;
        server.close(() => resolve(port));
      } else {
        server.close();
        reject(new Error('Could not determine a free port'));
      }
    });
  });
}

export async function startEmbeddedDatabase(): Promise<EmbeddedDatabase> {
  const port = await findFreePort();
  const databaseDir = mkdtempSync(join(tmpdir(), 'kismet-pg-'));
  const user = 'kismet';
  const password = 'kismet_test_password';
  const database = 'kismet_test';

  const pg = new EmbeddedPostgres({
    databaseDir,
    user,
    password,
    port,
    persistent: false,
    // Force UTF8 with the portable C locale. On Windows, initdb otherwise picks the
    // system ANSI code page (for example WIN1252), which cannot store the emoji in seed data.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
    onError: () => undefined,
  });

  await pg.initialise();
  await pg.start();
  await pg.createDatabase(database);

  let stopped = false;
  return {
    port,
    databaseDir,
    connectionString: `postgresql://${user}:${password}@127.0.0.1:${port}/${database}`,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      try {
        await pg.stop();
      } catch {
        // Process may already be gone (the library also registers an exit hook).
      } finally {
        rmSync(databaseDir, { recursive: true, force: true });
      }
    },
  };
}
