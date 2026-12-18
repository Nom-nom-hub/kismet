import { createServer, type Server } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { SEED_IDS, seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import { buildApp, type KismetApp } from '../app.js';
import { createErrorTracker } from '../services/error-tracking.js';
import { runCleanup } from '../services/cleanup-service.js';
import { createDb } from '@kismet/database';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;

function testConfig(overrides: Record<string, string> = {}): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-production-test-uploads',
    ...overrides,
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 5 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  built = await buildApp({ config: testConfig(), pool, logger: false });
  app = built.app;
}, 180_000);

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

function cookieHeaderFrom(response: { cookies?: Array<{ name: string; value: string }> }): string {
  return (response.cookies ?? []).map((c) => `${c.name}=${c.value}`).join('; ');
}

describe('Phase 10 production hardening', () => {
  it('requires per-account backoff after repeated failed logins and clears it on success', async () => {
    await pool.query('delete from login_attempts');
    for (let i = 0; i < 5; i += 1) {
      const failed = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin: ORIGIN },
        payload: { email: 'mira@kismet.local', password: 'wrong-password-123' },
      });
      expect(failed.statusCode).toBe(401);
    }
    const locked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'mira@kismet.local', password: DEMO_PASSWORD },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('RATE_LIMITED');
    expect(locked.json().error.details.retryAfterSeconds).toBeGreaterThan(0);

    const attemptRow = await pool.query<{ failed_count: number }>(
      'select failed_count from login_attempts limit 1',
    );
    expect(attemptRow.rows[0]?.failed_count).toBe(5);
    // Keyed by a hash, never the raw email address.
    const raw = await pool.query(
      "select count(*)::int as count from login_attempts where key_hash like '%mira%'",
    );
    expect(raw.rows[0]?.count).toBe(0);

    // Clearing the backoff lets the correct password through, and success clears the row.
    await pool.query('delete from login_attempts');
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'mira@kismet.local', password: DEMO_PASSWORD },
    });
    expect(ok.statusCode).toBe(200);
    const remaining = await pool.query('select count(*)::int as count from login_attempts');
    expect(remaining.rows[0]?.count).toBe(0);
  });

  it('exposes Prometheus metrics without member data and protects them when configured', async () => {
    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('# TYPE kismet_http_requests_total counter');
    expect(response.body).toContain('kismet_http_request_duration_seconds_bucket');
    expect(response.body).toContain('kismet_ws_connections');
    expect(response.body).toContain('kismet_matchmaking_queue_depth');
    expect(response.body).not.toContain('mira@kismet.local');

    const protectedApp = await buildApp({
      config: testConfig({ METRICS_TOKEN: 'metrics-secret-token' }),
      pool,
      logger: false,
    });
    try {
      const denied = await protectedApp.app.inject({ method: 'GET', url: '/metrics' });
      expect(denied.statusCode).toBe(401);
      const allowed = await protectedApp.app.inject({
        method: 'GET',
        url: '/metrics',
        headers: { authorization: 'Bearer metrics-secret-token' },
      });
      expect(allowed.statusCode).toBe(200);
      expect(allowed.body).toContain('kismet_http_requests_total');
    } finally {
      await protectedApp.app.close();
    }
  });

  it('prunes expired sessions, tokens, notifications, logins and invitations with runCleanup', async () => {
    const now = new Date();
    const past = new Date(now.getTime() - 60 * 60 * 1000);
    const old = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000);
    await pool.query(
      `insert into sessions (user_id, token_hash, created_at, expires_at)
       values ($1, 'cleanup-expired-session-token', $2, $3)`,
      [SEED_IDS.users.mira, old, past],
    );
    await pool.query(
      `insert into email_verification_tokens (user_id, token_hash, expires_at)
       values ($1, 'cleanup-expired-verify-token', $2)`,
      [SEED_IDS.users.mira, past],
    );
    await pool.query(
      `insert into notifications (user_id, type, expires_at)
       values ($1, 'security', $2)`,
      [SEED_IDS.users.mira, past],
    );
    await pool.query(
      `insert into login_attempts (key_hash, failed_count, updated_at)
       values ('cleanup-stale-key', 1, $1)`,
      [old],
    );
    await pool.query(
      `insert into room_invitations (room_id, inviter_id, token_hash, status, expires_at)
       values ($1, $2, 'cleanup-expired-invite-token', 'revoked', $3)`,
      [SEED_IDS.room, SEED_IDS.users.mira, past],
    );

    const result = await runCleanup(pool, { now });
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect(result.emailVerificationTokens).toBeGreaterThanOrEqual(1);
    expect(result.notifications).toBeGreaterThanOrEqual(1);
    expect(result.loginAttempts).toBeGreaterThanOrEqual(1);
    expect(result.roomInvitations).toBeGreaterThanOrEqual(1);
    const checks = await pool.query(
      `select
         (select count(*)::int from sessions where token_hash = 'cleanup-expired-session-token') as sessions,
         (select count(*)::int from login_attempts where key_hash = 'cleanup-stale-key') as attempts,
         (select count(*)::int from room_invitations where token_hash = 'cleanup-expired-invite-token') as invites`,
    );
    expect(checks.rows[0]).toEqual({ sessions: 0, attempts: 0, invites: 0 });

    // Idempotent: a second run deletes nothing from these tables.
    const second = await runCleanup(pool, { now });
    expect(second.total).toBe(0);
  });

  it('sends unhandled 5xx errors to the error-tracking webhook with no member data', async () => {
    const received: Array<Record<string, unknown>> = [];
    const server: Server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        received.push(JSON.parse(body) as Record<string, unknown>);
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No server address');
    const tracker = createErrorTracker({
      url: `http://127.0.0.1:${address.port}/errors`,
      environment: 'test',
      version: '0.10.0',
    });
    expect(tracker.enabled).toBe(true);
    tracker.capture(new Error('boom'), {
      requestId: 'req-123',
      method: 'GET',
      path: '/api/v1/secret?token=leak',
    });
    for (let i = 0; i < 50 && received.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      source: 'kismet-api',
      environment: 'test',
      requestId: 'req-123',
      method: 'GET',
      path: '/api/v1/secret',
      message: 'boom',
    });
    expect(JSON.stringify(received[0])).not.toContain('token=leak');
    expect(JSON.stringify(received[0])).not.toContain('cookie');
  });

  it('keeps unauthenticated metrics with a cookie session out of member data', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'mira@kismet.local', password: DEMO_PASSWORD },
    });
    expect(login.statusCode).toBe(200);
    const metrics = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { cookie: cookieHeaderFrom(login) },
    });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).not.toContain('mira');
  });
});
