import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabasePool, createDb, type Database, type DatabasePool } from './index.js';

export const DEFAULT_MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Applies all pending SQL migrations from packages/database/drizzle. */
export async function runMigrations(
  pool: DatabasePool,
  migrationsFolder: string = process.env.MIGRATIONS_FOLDER || DEFAULT_MIGRATIONS_FOLDER,
): Promise<void> {
  const db = createDb(pool);
  await migrate(db, { migrationsFolder });
}

export type { Database };
export { createDatabasePool };
