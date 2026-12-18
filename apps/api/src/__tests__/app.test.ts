import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import { buildApp } from '../app.js';
import { createRedisClient } from '../redis.js';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 2 });
  await runMigrations(pool);
}, 120_000);

afterAll(async () => {
  await pool.end();
  await embedded.stop();
}, 60_000);

function config(overrides: Record<string, string> = {}): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '1000',
    ...overrides,
  });
}

describe('API bootstrap', () => {
  it('serves liveness, API health and readiness with the success envelope', async () => {
    const { app } = await buildApp({ config: config(), pool, logger: false });
    try {
      const live = await app.inject({ method: 'GET', url: '/healthz' });
      expect(live.statusCode).toBe(200);
      expect(live.json()).toMatchObject({
        data: { status: 'ok', service: 'kismet-api', environment: 'test' },
      });
      expect(typeof live.json().data.uptimeSeconds).toBe('number');

      const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
      expect(health.statusCode).toBe(200);
      const body = health.json();
      expect(body.data).toMatchObject({ status: 'ok', service: 'kismet-api', environment: 'test' });
      expect(body.data.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(body.data.checks).toBeUndefined();

      const verbose = await app.inject({ method: 'GET', url: '/api/v1/health?verbose=true' });
      expect(verbose.statusCode).toBe(200);
      expect(verbose.json().data.checks.database.status).toBe('ok');
      expect(verbose.json().data.checks.redis.status).toBe('skipped');

      const ready = await app.inject({ method: 'GET', url: '/readyz' });
      expect(ready.statusCode).toBe(200);
      expect(ready.json().data.checks.database.status).toBe('ok');
      expect(ready.json().data.checks.redis.status).toBe('skipped');
    } finally {
      await app.close();
    }
  });

  it('validates query input and returns the validation error envelope with the request id', async () => {
    const { app } = await buildApp({ config: config(), pool, logger: false });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/health?verbose=maybe',
        headers: { 'x-request-id': 'test-request-0001' },
      });
      expect(response.statusCode).toBe(400);
      expect(response.headers['x-request-id']).toBe('test-request-0001');
      const body = response.json();
      expect(body.error).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'The request contains invalid input.',
        requestId: 'test-request-0001',
      });
      expect(body.error.details[0].path).toBe('verbose');
    } finally {
      await app.close();
    }
  });

  it('ignores unsafe incoming request ids and generates its own', async () => {
    const { app } = await buildApp({ config: config(), pool, logger: false });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/healthz',
        headers: { 'x-request-id': '<script>alert(1)</script>' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers['x-request-id']).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      );
    } finally {
      await app.close();
    }
  });

  it('returns the not-found envelope for unknown routes', async () => {
    const { app } = await buildApp({ config: config(), pool, logger: false });
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist?x=1' });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({
        error: { code: 'NOT_FOUND', message: 'Route GET /api/v1/does-not-exist was not found.' },
      });
      expect(response.json().error.requestId).toBe(response.headers['x-request-id']);
    } finally {
      await app.close();
    }
  });

  it('sets security headers and CORS allowlist behaviour', async () => {
    const { app } = await buildApp({ config: config(), pool, logger: false });
    try {
      const allowed = await app.inject({
        method: 'GET',
        url: '/healthz',
        headers: { origin: 'http://localhost:3000' },
      });
      expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(allowed.headers['x-content-type-options']).toBe('nosniff');
      expect(allowed.headers['x-powered-by']).toBeUndefined();
      expect(allowed.headers['permissions-policy']).toContain('camera=(self)');
      expect(allowed.headers['content-security-policy']).toContain("default-src 'none'");
      expect(allowed.headers['referrer-policy']).toBe('no-referrer');
      expect(allowed.headers['cache-control']).toBe('no-store');

      const denied = await app.inject({
        method: 'GET',
        url: '/healthz',
        headers: { origin: 'https://evil.example' },
      });
      expect(denied.headers['access-control-allow-origin']).toBeUndefined();

      const preflight = await app.inject({
        method: 'OPTIONS',
        url: '/healthz',
        headers: {
          origin: 'http://localhost:3000',
          'access-control-request-method': 'GET',
        },
      });
      expect(preflight.statusCode).toBeLessThan(300);
    } finally {
      await app.close();
    }
  });

  it('rate limits with the shared error envelope', async () => {
    const { app } = await buildApp({
      config: config({ RATE_LIMIT_MAX: '2', RATE_LIMIT_WINDOW: '1 minute' }),
      pool,
      logger: false,
    });
    try {
      expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
      const limited = await app.inject({ method: 'GET', url: '/healthz' });
      expect(limited.statusCode).toBe(429);
      expect(limited.json().error.code).toBe('RATE_LIMITED');
      expect(limited.json().error.requestId).toBeDefined();
    } finally {
      await app.close();
    }
  });

  it('answers 503 on readiness when the database is unreachable', async () => {
    const deadPool = createDatabasePool({
      connectionString: 'postgresql://nobody:nobody@127.0.0.1:1/none',
      connectionTimeoutMillis: 500,
      max: 1,
    });
    const { app } = await buildApp({
      config: config({ DATABASE_URL: 'postgresql://nobody:nobody@127.0.0.1:1/none' }),
      pool: deadPool,
      logger: false,
    });
    try {
      const ready = await app.inject({ method: 'GET', url: '/readyz' });
      expect(ready.statusCode).toBe(503);
      const body = ready.json();
      expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(body.error.details.checks.database.status).toBe('fail');
      expect(body.error.details.checks.redis.status).toBe('skipped');

      const live = await app.inject({ method: 'GET', url: '/healthz' });
      expect(live.statusCode).toBe(200);
    } finally {
      await app.close();
      await deadPool.end();
    }
  });

  it('answers 503 on readiness when Redis is configured but unreachable', async () => {
    const redis = createRedisClient('redis://127.0.0.1:1');
    const { app } = await buildApp({
      config: config({ REDIS_URL: 'redis://127.0.0.1:1' }),
      pool,
      redis,
      logger: false,
    });
    try {
      const ready = await app.inject({ method: 'GET', url: '/readyz' });
      expect(ready.statusCode).toBe(503);
      const body = ready.json();
      expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(body.error.details.checks.database.status).toBe('ok');
      expect(body.error.details.checks.redis.status).toBe('fail');
    } finally {
      await app.close();
      redis.disconnect();
    }
  });
});
