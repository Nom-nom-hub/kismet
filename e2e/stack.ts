import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsxCommand, viteCommand, type NodeCommand } from '@kismet/config/local-commands';
import { createDatabasePool, createDb } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const READY_TIMEOUT_MS = 60_000;
const CHILD_STOP_TIMEOUT_MS = 2_000;

export interface LocalStack {
  embedded: EmbeddedDatabase;
  children: ChildProcess[];
  uploadDir: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRunning(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

async function stopChildren(children: ChildProcess[]): Promise<void> {
  for (const child of children.filter(isRunning)) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Process may already have exited.
    }
  }
  const deadline = Date.now() + CHILD_STOP_TIMEOUT_MS;
  while (Date.now() < deadline && children.some(isRunning)) await sleep(50);
  for (const child of children.filter(isRunning)) {
    try {
      child.kill('SIGKILL');
    } catch {
      // Process may already have exited.
    }
  }
}

async function waitFor(
  url: string,
  label: string,
  getStartupError: () => Error | undefined,
  timeoutMs = READY_TIMEOUT_MS,
): Promise<void> {
  const started = Date.now();
  let lastError = '';
  while (Date.now() - started < timeoutMs) {
    const failure = getStartupError();
    if (failure) throw failure;
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(250);
  }
  throw new Error(`${label} did not become ready at ${url}: ${lastError}`);
}

/**
 * Boots a self-contained local stack: embedded PostgreSQL (migrated + seeded),
 * the API on :4000 with the console email transport, the member web dev server on :3000,
 * and the separate admin console on :3001 under /admin/.
 * Used by the Playwright global setup and by `npm run stack:local`.
 */
export async function startStack(): Promise<LocalStack> {
  const embedded = await startEmbeddedDatabase();
  const uploadDir = mkdtempSync(join(tmpdir(), 'kismet-local-uploads-'));
  const children: ChildProcess[] = [];
  let startupError: Error | undefined;
  let starting = true;

  const spawnService = (
    name: string,
    spec: NodeCommand,
    options: { cwd: string; env: NodeJS.ProcessEnv },
  ): ChildProcess => {
    const logFile = join(ROOT, `.local-${name}.log`);
    const child = spawn(spec.command, spec.args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    children.push(child);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (name === 'api' && /"level":"(error|fatal)"/.test(chunk.toString())) {
        process.stderr.write(chunk);
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      writeFileSync(logFile, chunk, { flag: 'a' });
    });
    // Without an error listener an ENOENT spawn error crashes Node with an unhandled event.
    child.once('error', (error) => {
      startupError ??= new Error(
        `${name} process failed to start (${error.message}). Log: ${logFile}`,
        { cause: error },
      );
    });
    child.once('exit', (code, signal) => {
      if (starting) {
        startupError ??= new Error(
          `${name} process exited during startup (code ${code ?? 'none'}, signal ${signal ?? 'none'}). Log: ${logFile}`,
        );
      }
    });
    return child;
  };

  try {
    const pool = createDatabasePool({ connectionString: embedded.connectionString, max: 2 });
    try {
      await runMigrations(pool);
      await seedDatabase(createDb(pool));
    } finally {
      await pool.end();
    }

    spawnService('api', tsxCommand(ROOT, ['src/server.ts']), {
      cwd: join(ROOT, 'apps/api'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_HOST: '0.0.0.0',
        API_PORT: '4000',
        LOG_LEVEL: 'warn',
        DATABASE_URL: embedded.connectionString,
        CORS_ORIGINS:
          process.env.E2E_CORS_ORIGINS ??
          'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001',
        APP_PUBLIC_URL: 'http://localhost:3000',
        EMAIL_TRANSPORT: 'console',
        UPLOAD_DIR: uploadDir,
        RATE_LIMIT_MAX: '10000',
        AUTH_RATE_LIMIT_MAX: '1000',
        IP_HASH_SECRET: 'local-dev-ip-hash-secret',
        // The local stack has no TURN server unless Compose is used. Direct host candidates
        // are allowed here so local calls and tests work; the product default is relay-only
        // (ICE_TRANSPORT_POLICY=relay) and Compose runs coturn for that mode.
        ICE_TRANSPORT_POLICY: process.env.ICE_TRANSPORT_POLICY ?? 'all',
        STUN_URLS: '',
        TURN_URLS: '',
      },
    });

    spawnService('web', viteCommand(ROOT, 3000), {
      cwd: join(ROOT, 'apps/web'),
      // Same-origin API calls go through the Vite dev proxy to the API on :4000.
      env: {
        ...process.env,
        VITE_API_URL: '',
        VITE_DEV_API_PROXY: 'http://127.0.0.1:4000',
      },
    });

    spawnService('admin', viteCommand(ROOT, 3001), {
      cwd: join(ROOT, 'apps/admin'),
      env: {
        ...process.env,
        VITE_API_URL: '',
        VITE_DEV_API_PROXY: 'http://127.0.0.1:4000',
      },
    });

    await waitFor('http://127.0.0.1:4000/healthz', 'API', () => startupError);
    await waitFor('http://localhost:3000/', 'Web app', () => startupError);
    await waitFor('http://localhost:3001/admin/', 'Admin app', () => startupError);
    starting = false;

    // Lets browser tests seed safety fixtures (for example a restriction to appeal) in the
    // same throwaway database. The file is inside gitignored test-results/ and removed on stop.
    mkdirSync(join(ROOT, 'test-results'), { recursive: true });
    writeFileSync(join(ROOT, 'test-results/e2e-db-url.txt'), embedded.connectionString);

    return { embedded, children, uploadDir };
  } catch (error) {
    starting = false;
    await stopChildren(children);
    try {
      await embedded.stop();
    } catch {
      // The embedded server may already be stopped.
    }
    rmSync(uploadDir, { recursive: true, force: true });
    throw error;
  }
}

export async function stopStack(stack: LocalStack): Promise<void> {
  await stopChildren(stack.children);
  try {
    rmSync(join(ROOT, 'test-results/e2e-db-url.txt'), { force: true });
  } catch {
    // Fixture file cleanup is best effort.
  }
  try {
    await stack.embedded.stop();
  } catch {
    // The embedded server may already be stopped.
  }
}
