import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import {
  accountRestrictions,
  auditLogs,
  createDatabasePool,
  createDb,
  sessions,
  users,
  type DatabasePool,
} from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct-horse-battery-9';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;
let uploadDir: string;
let baseUrl: string;

function testConfig(overrides: Record<string, string> = {}): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: uploadDir,
    ...overrides,
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 5 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  uploadDir = mkdtempSync(join(tmpdir(), 'kismet-uploads-'));
  built = await buildApp({ config: testConfig(), pool, logger: false });
  app = built.app;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('No listen address');
  baseUrl = `http://127.0.0.1:${address.port}`;
}, 180_000);

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
  rmSync(uploadDir, { recursive: true, force: true });
}, 60_000);

interface SessionCookies {
  session: string;
  csrf: string;
  cookieHeader: string;
}

function cookiesFrom(response: LightMyRequestResponse): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) out[cookie.name] = cookie.value;
  return out;
}

function headersFor(cookies: SessionCookies, extra: Record<string, string> = {}) {
  return {
    origin: ORIGIN,
    cookie: cookies.cookieHeader,
    'x-csrf-token': cookies.csrf,
    ...extra,
  };
}

async function register(name: string, overrides: Record<string, unknown> = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: { origin: ORIGIN },
    payload: {
      email: `${name}@example.test`,
      password: PASSWORD,
      username: name,
      displayName: `${name} tester`,
      dateOfBirth: '1990-05-05',
      acceptTerms: true,
      acceptAgePolicy: true,
      ...overrides,
    },
  });
}

function tokenFromLink(link: string): string {
  const token = new URL(link).searchParams.get('token');
  if (!token) throw new Error(`No token in link: ${link}`);
  return token;
}

async function verify(name: string): Promise<string> {
  const registered = await register(name);
  expect(registered.statusCode).toBe(201);
  const link = registered.json().data.devLink as string;
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify-email',
    headers: { origin: ORIGIN },
    payload: { token: tokenFromLink(link) },
  });
  expect(verified.statusCode).toBe(200);
  return link;
}

async function login(name: string, password = PASSWORD): Promise<SessionCookies> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'KismetTest/1.0 (Chrome on Linux)' },
    payload: { email: `${name}@example.test`, password },
  });
  expect(response.statusCode).toBe(200);
  const cookies = cookiesFrom(response);
  const session = cookies.kismet_session ?? '';
  const csrf = cookies.kismet_csrf ?? '';
  return { session, csrf, cookieHeader: `kismet_session=${session}; kismet_csrf=${csrf}` };
}

async function createMember(name: string): Promise<SessionCookies> {
  await verify(name);
  return login(name);
}

describe('registration and verification', () => {
  it('rejects underage, missing consent and weak passwords', async () => {
    const underage = await register('kiduser', { dateOfBirth: '2015-01-01' });
    expect(underage.statusCode).toBe(400);
    expect(underage.json().error.code).toBe('VALIDATION_ERROR');
    expect(
      underage.json().error.details.some((d: { path: string }) => d.path === 'dateOfBirth'),
    ).toBe(true);

    const noConsent = await register('noconsent', { acceptTerms: false });
    expect(noConsent.statusCode).toBe(400);
    expect(
      noConsent.json().error.details.some((d: { path: string }) => d.path === 'acceptTerms'),
    ).toBe(true);

    const common = await register('commonpw', { password: 'password123' });
    expect(common.statusCode).toBe(400);
    expect(common.json().error.details[0].path).toBe('password');

    const reserved = await register('admin');
    expect(reserved.statusCode).toBe(400);
  });

  it('registers, sends a dev verification link, blocks login until verified, then logs in', async () => {
    const registered = await register('alice');
    expect(registered.statusCode).toBe(201);
    const body = registered.json().data;
    expect(body.status).toBe('verification_sent');
    expect(body.devLink).toContain('/verify-email?token=');

    const early = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'alice@example.test', password: PASSWORD },
    });
    expect(early.statusCode).toBe(403);
    expect(early.json().error.code).toBe('EMAIL_NOT_VERIFIED');

    const token = tokenFromLink(body.devLink);
    const verified = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      headers: { origin: ORIGIN },
      payload: { token },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().data).toEqual({ verified: true, username: 'alice' });

    const reused = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      headers: { origin: ORIGIN },
      payload: { token },
    });
    expect(reused.statusCode).toBe(400);
    expect(reused.json().error.code).toBe('INVALID_TOKEN');

    const loginResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'alice@example.test', password: PASSWORD },
    });
    expect(loginResponse.statusCode).toBe(200);
    const setCookieHeader = loginResponse.headers['set-cookie'];
    const setCookieText = Array.isArray(setCookieHeader)
      ? setCookieHeader.join('\n')
      : String(setCookieHeader ?? '');
    const sessionLine = setCookieText
      .split('\n')
      .find((line) => line.startsWith('kismet_session='));
    const csrfLine = setCookieText.split('\n').find((line) => line.startsWith('kismet_csrf='));
    expect(sessionLine).toContain('HttpOnly');
    expect(sessionLine).toContain('SameSite=Lax');
    expect(sessionLine).toContain('Path=/');
    expect(csrfLine).toBeDefined();
    expect(csrfLine).not.toContain('HttpOnly');
    expect(loginResponse.json().data.user.email).toBe('alice@example.test');
    expect(loginResponse.json().data.user.emailVerified).toBe(true);
    expect(loginResponse.json().data.user).not.toHaveProperty('passwordHash');
  });

  it('does not reveal whether an email is registered and rejects duplicate usernames', async () => {
    const first = await register('bob');
    expect(first.statusCode).toBe(201);
    const duplicateEmail = await register('bob', { username: 'bobtwo' });
    expect(duplicateEmail.statusCode).toBe(201);
    expect(duplicateEmail.json().data.devLink).toBeUndefined();
    const duplicateUsername = await register('bob', { email: 'other@example.test' });
    expect(duplicateUsername.statusCode).toBe(409);
    expect(duplicateUsername.json().error.code).toBe('CONFLICT');
  });

  it('records consent, age policy and audit entries at registration', async () => {
    await register('audituser');
    const db = built.ctx.db;
    const [row] = await db.select().from(users).where(eq(users.username, 'audituser')).limit(1);
    expect(row?.termsVersion).toBe('2026-01');
    expect(row?.agePolicyVersion).toBe('2026-01');
    expect(row?.termsAcceptedAt).toBeInstanceOf(Date);
    expect(row?.agePolicyAcceptedAt).toBeInstanceOf(Date);
    expect(row?.ageAssuranceStatus).toBe('self_declared');
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.actorId, row!.id));
    expect(logs.some((log) => log.action === 'auth.register')).toBe(true);
  });
});

describe('sessions, CSRF and origin checks', () => {
  it('rejects state-changing requests without an allowed Origin', async () => {
    const missing = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'alice@example.test', password: PASSWORD },
    });
    expect(missing.statusCode).toBe(403);
    expect(missing.json().error.code).toBe('ORIGIN_NOT_ALLOWED');

    const evil = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { email: 'alice@example.test', password: PASSWORD },
    });
    expect(evil.statusCode).toBe(403);
    expect(evil.json().error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('requires the double-submit CSRF token on authenticated mutations', async () => {
    const cookies = await createMember('csrfuser');
    const noToken = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: { origin: ORIGIN, cookie: cookies.cookieHeader },
      payload: { bio: 'hello' },
    });
    expect(noToken.statusCode).toBe(403);
    expect(noToken.json().error.code).toBe('CSRF_FAILED');

    const wrongToken = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: { ...headersFor(cookies), 'x-csrf-token': 'not-the-right-token-value' },
      payload: { bio: 'hello' },
    });
    expect(wrongToken.statusCode).toBe(403);

    const ok = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: headersFor(cookies),
      payload: { bio: 'hello' },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('logs out, revokes the session and rejects the old cookie', async () => {
    const cookies = await createMember('logoutuser');
    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: headersFor(cookies),
    });
    expect(me.statusCode).toBe(200);

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: headersFor(cookies),
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json().data.loggedOut).toBe(true);

    const after = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: headersFor(cookies),
    });
    expect(after.statusCode).toBe(401);
    expect(after.json().error.code).toBe('UNAUTHENTICATED');
  });

  it('lists sessions, revokes one and revokes all others', async () => {
    const first = await createMember('sessionuser');
    const second = await login('sessionuser');

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/me/sessions',
      headers: headersFor(first),
    });
    expect(list.statusCode).toBe(200);
    const items = list.json().data.sessions as Array<{ id: string; current: boolean }>;
    expect(items.length).toBe(2);
    expect(items.filter((s) => s.current).length).toBe(1);

    const secondId = items.find((s) => !s.current)!.id;
    const revoke = await app.inject({
      method: 'DELETE',
      url: `/api/v1/me/sessions/${secondId}`,
      headers: headersFor(first),
    });
    expect(revoke.statusCode).toBe(200);

    const revokedMe = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: headersFor(second),
    });
    expect(revokedMe.statusCode).toBe(401);

    const third = await login('sessionuser');
    const revokeAll = await app.inject({
      method: 'POST',
      url: '/api/v1/me/sessions/revoke-all',
      headers: headersFor(first),
    });
    expect(revokeAll.statusCode).toBe(200);
    expect(revokeAll.json().data.revoked).toBe(1);

    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(third) }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(first) }))
        .statusCode,
    ).toBe(200);
  });

  it('rejects idle-expired sessions', async () => {
    const cookies = await createMember('idleuser');
    const db = built.ctx.db;
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, hashOf(cookies.session)));
    expect(row).toBeDefined();
    const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await db.update(sessions).set({ lastSeenAt: old }).where(eq(sessions.id, row!.id));
    const me = await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(cookies) });
    expect(me.statusCode).toBe(401);
    const [after] = await db.select().from(sessions).where(eq(sessions.id, row!.id));
    expect(after?.revokeReason).toBe('idle_timeout');
  });

  it('rate limits auth routes with the shared error envelope', async () => {
    const limited = await buildApp({
      config: testConfig({ AUTH_RATE_LIMIT_MAX: '2', AUTH_RATE_LIMIT_WINDOW: '1 minute' }),
      pool,
      logger: false,
    });
    try {
      const attempt = () =>
        limited.app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          headers: { origin: ORIGIN },
          payload: { email: 'nobody@example.test', password: 'wrong-password-123' },
        });
      expect((await attempt()).statusCode).toBe(401);
      expect((await attempt()).statusCode).toBe(401);
      const blocked = await attempt();
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.app.close();
    }
  });
});

import { createHash } from 'node:crypto';
function hashOf(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

describe('password reset and change', () => {
  it('resets a password with a single-use token and revokes sessions', async () => {
    const cookies = await createMember('resetuser');
    const forgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      headers: { origin: ORIGIN },
      payload: { email: 'resetuser@example.test' },
    });
    expect(forgot.statusCode).toBe(202);
    const link = forgot.json().data.devLink as string;
    expect(link).toContain('/reset-password?token=');

    const unknown = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      headers: { origin: ORIGIN },
      payload: { email: 'nobody@example.test' },
    });
    expect(unknown.statusCode).toBe(202);
    expect(unknown.json().data.devLink).toBeUndefined();

    const token = tokenFromLink(link);
    const reset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      headers: { origin: ORIGIN },
      payload: { token, password: 'brand-new-password-42' },
    });
    expect(reset.statusCode).toBe(200);

    const reuse = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      headers: { origin: ORIGIN },
      payload: { token, password: 'another-new-password-43' },
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().error.code).toBe('INVALID_TOKEN');

    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(cookies) }))
        .statusCode,
    ).toBe(401);

    const oldLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'resetuser@example.test', password: PASSWORD },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'resetuser@example.test', password: 'brand-new-password-42' },
    });
    expect(newLogin.statusCode).toBe(200);
  });

  it('changes a password and revokes other sessions', async () => {
    const current = await createMember('changepw');
    const other = await login('changepw');
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: headersFor(current),
      payload: { currentPassword: 'wrong-password-123', newPassword: 'changed-password-77' },
    });
    expect(wrong.statusCode).toBe(400);

    const changed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: headersFor(current),
      payload: { currentPassword: PASSWORD, newPassword: 'changed-password-77' },
    });
    expect(changed.statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(other) }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(current) }))
        .statusCode,
    ).toBe(200);
  });
});

describe('profiles and privacy', () => {
  it('validates and updates profile fields, interests and languages', async () => {
    const cookies = await createMember('profileuser');
    const interestsResponse = await app.inject({ method: 'GET', url: '/api/v1/interests' });
    expect(interestsResponse.statusCode).toBe(200);
    const allInterests = interestsResponse.json().data.interests as Array<{
      id: string;
      slug: string;
    }>;
    expect(allInterests.length).toBeGreaterThanOrEqual(16);
    const film = allInterests.find((i) => i.slug === 'film')!;
    const music = allInterests.find((i) => i.slug === 'music')!;

    const badInterest = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: headersFor(cookies),
      payload: { interests: ['00000000-0000-4000-8000-000000000999'] },
    });
    expect(badInterest.statusCode).toBe(400);
    expect(badInterest.json().error.details[0].path).toBe('interests');

    const badLink = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: headersFor(cookies),
      payload: { socialLinks: [{ label: 'Site', url: 'javascript:alert(1)' }] },
    });
    expect(badLink.statusCode).toBe(400);

    const tooMany = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: headersFor(cookies),
      payload: {
        languages: Array.from({ length: 9 }, (_, i) => `l${String.fromCharCode(97 + i)}`),
      },
    });
    expect(tooMany.statusCode).toBe(400);

    const updated = await app.inject({
      method: 'PATCH',
      url: '/api/v1/me/profile',
      headers: headersFor(cookies),
      payload: {
        displayName: 'Profile Tester',
        bio: 'Here for the film club.',
        countryCode: 'pt',
        city: 'Lisbon',
        languages: ['en', 'pt'],
        interests: [film.id, music.id],
        socialLinks: [{ label: 'Site', url: 'https://example.test/profileuser' }],
      },
    });
    expect(updated.statusCode).toBe(200);
    const me = updated.json().data;
    expect(me.profile.displayName).toBe('Profile Tester');
    expect(me.profile.countryCode).toBe('PT');
    expect(me.profile.languages).toEqual(['en', 'pt']);
    expect(me.profile.interests.map((i: { slug: string }) => i.slug).sort()).toEqual([
      'film',
      'music',
    ]);
    expect(me.onboardingComplete).toBe(true);
  });

  it('applies visibility rules, hides private fields and respects blocks', async () => {
    const owner = await createMember('privacyowner');
    const viewer = await createMember('privacyviewer');
    const db = built.ctx.db;

    const setVisibility = (visibility: string, extra: Record<string, unknown> = {}) =>
      app.inject({
        method: 'PATCH',
        url: '/api/v1/me/privacy',
        headers: headersFor(owner),
        payload: { visibility, ...extra },
      });

    // Default visibility is `members`: guests get 404, members get 200.
    const guestDefault = await app.inject({ method: 'GET', url: '/api/v1/profiles/privacyowner' });
    expect(guestDefault.statusCode).toBe(404);
    const memberDefault = await app.inject({
      method: 'GET',
      url: '/api/v1/profiles/privacyowner',
      headers: headersFor(viewer),
    });
    expect(memberDefault.statusCode).toBe(200);
    const publicBody = memberDefault.json().data;
    expect(publicBody).not.toHaveProperty('email');
    expect(publicBody).not.toHaveProperty('dateOfBirth');
    expect(publicBody).not.toHaveProperty('preferences');
    expect(publicBody).not.toHaveProperty('role');
    expect(JSON.stringify(publicBody)).not.toContain('privacyowner@example.test');

    // Private: nobody but the owner.
    expect((await setVisibility('private')).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/profiles/privacyowner',
          headers: headersFor(viewer),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/profiles/privacyowner',
          headers: headersFor(owner),
        })
      ).statusCode,
    ).toBe(200);

    // Friends only: viewer is not a friend yet.
    expect((await setVisibility('friends')).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/profiles/privacyowner',
          headers: headersFor(viewer),
        })
      ).statusCode,
    ).toBe(404);

    const [ownerRow] = await db.select().from(users).where(eq(users.username, 'privacyowner'));
    const [viewerRow] = await db.select().from(users).where(eq(users.username, 'privacyviewer'));
    await db.insert((await import('@kismet/database')).friendships).values({
      requesterId: viewerRow!.id,
      addresseeId: ownerRow!.id,
      status: 'accepted',
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/profiles/privacyowner',
          headers: headersFor(viewer),
        })
      ).statusCode,
    ).toBe(200);

    // Public: guests can view; online status hidden when the member turns it off.
    expect((await setVisibility('public', { showOnlineStatus: false })).statusCode).toBe(200);
    const guestPublic = await app.inject({ method: 'GET', url: '/api/v1/profiles/privacyowner' });
    expect(guestPublic.statusCode).toBe(200);
    expect(guestPublic.json().data.onlineStatus).toBeNull();

    // Block: the blocked member can no longer see the profile.
    await db.insert((await import('@kismet/database')).blocks).values({
      blockerId: ownerRow!.id,
      blockedId: viewerRow!.id,
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/profiles/privacyowner',
          headers: headersFor(viewer),
        })
      ).statusCode,
    ).toBe(404);
  });

  it('uploads, serves and removes an avatar through the local storage adapter', async () => {
    const cookies = await createMember('avataruser');
    const png = await sharp({
      create: { width: 128, height: 128, channels: 3, background: { r: 200, g: 100, b: 50 } },
    })
      .png()
      .toBuffer();

    const upload = (buffer: Buffer, filename: string, type: string) => {
      const boundary = `----kismet${Date.now()}`;
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="avatar"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      return app.inject({
        method: 'POST',
        url: '/api/v1/me/avatar',
        headers: headersFor(cookies, {
          'content-type': `multipart/form-data; boundary=${boundary}`,
        }),
        payload: Buffer.concat([head, buffer, tail]),
      });
    };

    const ok = await upload(png, 'avatar.png', 'image/png');
    expect(ok.statusCode).toBe(200);
    const avatarUrl = ok.json().data.profile.avatarUrl as string;
    expect(avatarUrl).toMatch(/^\/api\/v1\/files\/avatars\/.+\.webp$/);

    const served = await app.inject({ method: 'GET', url: avatarUrl });
    expect(served.statusCode).toBe(200);
    expect(served.headers['content-type']).toBe('image/webp');
    const meta = await sharp(served.rawPayload).metadata();
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(512);

    const notImage = await upload(Buffer.from('not an image at all'), 'note.txt', 'image/png');
    expect(notImage.statusCode).toBe(400);

    const wrongType = await upload(png, 'avatar.png', 'text/plain');
    expect(wrongType.statusCode).toBe(415);

    const tiny = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const tooSmall = await upload(tiny, 'tiny.png', 'image/png');
    expect(tooSmall.statusCode).toBe(400);

    const removed = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me/avatar',
      headers: headersFor(cookies),
    });
    expect(removed.statusCode).toBe(200);
    expect(removed.json().data.profile.avatarUrl).toBeNull();
    expect((await app.inject({ method: 'GET', url: avatarUrl })).statusCode).toBe(404);
  });
});

describe('restrictions, export and deletion', () => {
  it('lets suspended and banned accounts keep a session for safety and appeal access', async () => {
    const cookies = await createMember('restricted');
    const db = built.ctx.db;
    const [row] = await db.select().from(users).where(eq(users.username, 'restricted'));
    const [moderator] = await db.select().from(users).where(eq(users.username, 'alice'));

    await db.insert(accountRestrictions).values({
      userId: row!.id,
      type: 'suspension',
      reason: 'Test suspension',
      issuedById: moderator!.id,
    });

    // The session stays usable so the member can read the restriction notice and appeal.
    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: headersFor(cookies),
    });
    expect(meAfter.statusCode).toBe(200);
    const safety = await app.inject({
      method: 'GET',
      url: '/api/v1/me/safety',
      headers: headersFor(cookies),
    });
    expect(safety.statusCode).toBe(200);
    expect(safety.json().data.restrictions).toHaveLength(1);

    const suspendedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'restricted@example.test', password: PASSWORD },
    });
    expect(suspendedLogin.statusCode).toBe(200);
    expect(suspendedLogin.json().data.user.id).toBe(row!.id);

    await db
      .update(accountRestrictions)
      .set({ type: 'ban' })
      .where(eq(accountRestrictions.userId, row!.id));
    const bannedLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'restricted@example.test', password: PASSWORD },
    });
    expect(bannedLogin.statusCode).toBe(200);

    await db
      .update(accountRestrictions)
      .set({ liftedAt: new Date() })
      .where(eq(accountRestrictions.userId, row!.id));
    await db.update(users).set({ status: 'suspended' }).where(eq(users.id, row!.id));
    const statusLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'restricted@example.test', password: PASSWORD },
    });
    expect(statusLogin.statusCode).toBe(200);
  });

  it('exports own data as JSON without secrets', async () => {
    const cookies = await createMember('exportuser');
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me/export',
      headers: headersFor(cookies),
    });
    expect(response.statusCode).toBe(200);
    const data = response.json().data;
    expect(data.user.email).toBe('exportuser@example.test');
    expect(data.profile).toBeDefined();
    expect(Array.isArray(data.sessions)).toBe(true);
    expect(data.sessions.length).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(data.auditLog)).toBe(true);
    expect(response.body).not.toContain('passwordHash');
    expect(response.body).not.toContain('tokenHash');
  });

  it('soft-deletes and anonymises the account, revoking sessions', async () => {
    const cookies = await createMember('deleteuser');
    const db = built.ctx.db;
    const wrong = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: headersFor(cookies),
      payload: { password: PASSWORD, confirm: 'delete' },
    });
    expect(wrong.statusCode).toBe(400);

    const deleted = await app.inject({
      method: 'DELETE',
      url: '/api/v1/me',
      headers: headersFor(cookies),
      payload: { password: PASSWORD, confirm: 'DELETE' },
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().data.deleted).toBe(true);

    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/me', headers: headersFor(cookies) }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url: '/api/v1/profiles/deleteuser' })).statusCode,
    ).toBe(404);
    const loginAfter = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'deleteuser@example.test', password: PASSWORD },
    });
    expect(loginAfter.statusCode).toBe(401);

    const [row] = await db
      .select()
      .from(users)
      .where(
        eq(users.id, (await db.select().from(users).where(eq(users.username, 'alice')))[0]!.id),
      );
    expect(row).toBeDefined();
    const deletedRows = await db.select().from(users).where(eq(users.status, 'deleted'));
    const deletedRow = deletedRows.find((u) => u.email.startsWith('deleted+'));
    expect(deletedRow).toBeDefined();
    expect(deletedRow?.username.startsWith('deleted_')).toBe(true);
    expect(deletedRow?.passwordHash).toBeNull();
    expect(deletedRow?.deletedAt).toBeInstanceOf(Date);
  });
});

describe('socket handshake authentication', () => {
  async function socketHandshake(cookie?: string): Promise<string> {
    const headers: Record<string, string> = cookie ? { cookie } : {};
    const open = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`, { headers });
    const openBody = await open.text();
    const sid = (JSON.parse(openBody.slice(1)) as { sid: string }).sid;
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'text/plain;charset=UTF-8' },
      body: '40',
    });
    let collected = '';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const poll = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
        headers,
      });
      collected += await poll.text();
      if (collected.includes('hello') || collected.includes('unauthorized')) break;
    }
    return collected;
  }

  it('rejects unauthenticated sockets and accepts a valid session cookie', async () => {
    const anonymous = await socketHandshake();
    expect(anonymous).toContain('unauthorized');
    expect(anonymous).not.toContain('hello');

    const cookies = await createMember('socketuser');
    const authenticated = await socketHandshake(`kismet_session=${cookies.session}`);
    expect(authenticated).toContain('hello');
    expect(authenticated).toContain('socketuser');
  });
});
