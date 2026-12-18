import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabasePool } from './index.js';
import { runMigrations } from './migrator.js';

export { createDatabasePool, runMigrations };

/**
 * CLI helper: loads the repository root `.env` when present (Node's built-in
 * loadEnvFile, no dotenv dependency). Real environment variables win.
 */
export function defaultServerEnv(): Record<string, string | undefined> {
  const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(rootEnv)) {
    try {
      process.loadEnvFile(rootEnv);
    } catch {
      // A malformed or unreadable .env should not hide the real config error below.
    }
  }
  return process.env;
}
