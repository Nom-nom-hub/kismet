import type { FastifyBaseLogger } from 'fastify';
import type { ServerConfig } from '@kismet/config';
import type { Database, DatabasePool } from '@kismet/database';
import type { EmailSender } from './services/email.js';
import type { AvatarStorage } from './services/storage.js';

/** Everything a service needs, created once per app instance. */
export interface AppContext {
  config: ServerConfig;
  db: Database;
  pool: DatabasePool;
  email: EmailSender;
  storage: AvatarStorage;
  log: FastifyBaseLogger;
}

/** Per-request metadata recorded in sessions and audit rows. */
export interface RequestMeta {
  ipHash: string | null;
  userAgent: string | null;
}
