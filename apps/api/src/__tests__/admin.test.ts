import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { SEED_IDS, seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3001';
const DEMO_PASSWORD = 'kismet-demo-password';
const KAI_ID = SEED_IDS.users.kai;
const NOAH_ID = SEED_IDS.users.noah;

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;

interface Session {
  cookieHeader: string;
  csrf: string;
  userId: string;
}

function testConfig(overrides: Record<string, string> = {}): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-admin-test-uploads',
    CORS_ORIGINS: 'http://localhost:3000,http://localhost:3001',
    ...overrides,
  });
}

function sessionFrom(response: LightMyRequestResponse, prefix = ''): Session {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  return {
    cookieHeader: Object.entries(cookies)
      .filter(([name]) => name.includes('session') || name.includes('csrf'))
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
    csrf: cookies[`${prefix}csrf`] ?? '',
    userId: (response.json() as { data: { user: { id: string } } }).data.user.id,
  };
}

async function loginAdmin(
  email: 'moderator@kismet.local' | 'admin@kismet.local',
  password = DEMO_PASSWORD,
): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'admin-test' },
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response, 'kismet_admin_');
}

async function loginMember(username: 'mira' | 'noah' | 'kai'): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: 'http://localhost:3000', 'user-agent': 'admin-test' },
    payload: { email: `${username}@kismet.local`, password: DEMO_PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response, 'kismet_');
}

async function call(
  session: Session | null,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  options: { csrf?: boolean } = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (session) {
    headers.cookie = session.cookieHeader;
    if (options.csrf !== false && session.csrf) headers['x-csrf-token'] = session.csrf;
  }
  return app.inject({
    method,
    url,
    headers,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 6 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  built = await buildApp({ config: testConfig(), pool, logger: false });
  app = built.app;
}, 180_000);

async function resetData(): Promise<void> {
  await pool.query('delete from admin_sessions');
  await pool.query('delete from appeals');
  await pool.query('delete from moderation_actions');
  await pool.query('delete from reports where id <> $1', [SEED_IDS.report]);
  await pool.query('delete from moderation_cases where id <> $1', [SEED_IDS.case]);
  await pool.query('delete from account_restrictions');
  await pool.query('delete from blocks');
  await pool.query("delete from notifications where type in ('moderation', 'event_cancelled')");
  await pool.query('delete from audit_logs');
  await pool.query('delete from events where id <> $1', [SEED_IDS.event]);
  await pool.query('delete from rooms where id <> $1', [SEED_IDS.room]);
  await pool.query(
    `update users set status = 'active',
       role = case
         when username = 'moderator' then 'moderator'::user_role
         when username = 'admin' then 'admin'::user_role
         else 'member'::user_role end
     where username in ('mira', 'noah', 'kai', 'moderator', 'admin')`,
  );
  await pool.query(
    `update moderation_cases set status = 'open', assigned_moderator_id = null,
       resolution = null, closed_at = null, updated_at = now()
     where id = $1`,
    [SEED_IDS.case],
  );
}

beforeEach(async () => {
  await resetData();
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

const PROTECTED_ROUTES: Array<{
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  permission:
    | 'moderation:read'
    | 'moderation:write'
    | 'appeals:read'
    | 'appeals:write'
    | 'users:read'
    | 'oversight:read'
    | 'oversight:write'
    | 'audit:read'
    | 'metrics:read';
}> = [
  { method: 'GET', url: '/api/v1/admin/cases', permission: 'moderation:read' },
  { method: 'GET', url: `/api/v1/admin/cases/${SEED_IDS.case}`, permission: 'moderation:read' },
  {
    method: 'POST',
    url: `/api/v1/admin/cases/${SEED_IDS.case}/assign`,
    permission: 'moderation:write',
  },
  {
    method: 'POST',
    url: `/api/v1/admin/cases/${SEED_IDS.case}/notes`,
    permission: 'moderation:write',
  },
  { method: 'PATCH', url: `/api/v1/admin/cases/${SEED_IDS.case}`, permission: 'moderation:write' },
  {
    method: 'POST',
    url: `/api/v1/admin/cases/${SEED_IDS.case}/enforce`,
    permission: 'moderation:write',
  },
  {
    method: 'POST',
    url: '/api/v1/admin/restrictions/00000000-0000-4000-8000-00000000ffff/lift',
    permission: 'moderation:write',
  },
  { method: 'GET', url: '/api/v1/admin/appeals', permission: 'appeals:read' },
  {
    method: 'GET',
    url: '/api/v1/admin/appeals/00000000-0000-4000-8000-00000000ffff',
    permission: 'appeals:read',
  },
  {
    method: 'POST',
    url: '/api/v1/admin/appeals/00000000-0000-4000-8000-00000000ffff/decide',
    permission: 'appeals:write',
  },
  { method: 'GET', url: '/api/v1/admin/users', permission: 'users:read' },
  { method: 'GET', url: `/api/v1/admin/users/${KAI_ID}`, permission: 'users:read' },
  { method: 'GET', url: '/api/v1/admin/rooms', permission: 'oversight:read' },
  { method: 'GET', url: `/api/v1/admin/rooms/${SEED_IDS.room}`, permission: 'oversight:read' },
  {
    method: 'POST',
    url: `/api/v1/admin/rooms/${SEED_IDS.room}/close`,
    permission: 'oversight:write',
  },
  { method: 'GET', url: '/api/v1/admin/events', permission: 'oversight:read' },
  { method: 'GET', url: `/api/v1/admin/events/${SEED_IDS.event}`, permission: 'oversight:read' },
  {
    method: 'POST',
    url: `/api/v1/admin/events/${SEED_IDS.event}/cancel`,
    permission: 'oversight:write',
  },
  { method: 'GET', url: '/api/v1/admin/metrics', permission: 'metrics:read' },
  { method: 'GET', url: '/api/v1/admin/audit-logs', permission: 'audit:read' },
];

describe('admin auth, separate sessions and role enforcement', () => {
  it('signs staff in with a separate cookie, rejects members, and audits login/logout', async () => {
    const memberAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'mira@kismet.local', password: DEMO_PASSWORD },
    });
    expect(memberAttempt.statusCode).toBe(403);
    expect(memberAttempt.cookies).toHaveLength(0);

    const badPassword = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/auth/login',
      headers: { origin: ORIGIN },
      payload: { email: 'moderator@kismet.local', password: 'wrong-password' },
    });
    expect(badPassword.statusCode).toBe(401);

    const moderator = await loginAdmin('moderator@kismet.local');
    expect(moderator.csrf).toBeTruthy();
    expect(moderator.cookieHeader).toContain('kismet_admin_session=');
    expect(moderator.cookieHeader).not.toContain('kismet_session=');

    const me = await call(moderator, 'GET', '/api/v1/admin/auth/me');
    expect(me.statusCode).toBe(200);
    expect(me.json().data.user.role).toBe('moderator');
    expect(me.json().data.user.permissions).toContain('moderation:write');
    expect(me.json().data.user.permissions).not.toContain('metrics:read');
    expect(me.json().data.user.permissions).not.toContain('oversight:write');

    // The admin cookie does not authenticate member/moderation routes.
    const memberRoute = await call(moderator, 'GET', '/api/v1/moderation/cases');
    expect(memberRoute.statusCode).toBe(401);
    // A member session cookie does not authenticate the admin console either.
    const mira = await loginMember('mira');
    const adminRoute = await call(mira, 'GET', '/api/v1/admin/cases');
    expect(adminRoute.statusCode).toBe(401);

    // Mutations need the admin CSRF token.
    const noCsrf = await call(
      moderator,
      'POST',
      `/api/v1/admin/cases/${SEED_IDS.case}/assign`,
      {},
      { csrf: false },
    );
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().error.code).toBe('CSRF_FAILED');

    const logout = await call(moderator, 'POST', '/api/v1/admin/auth/logout', {});
    expect(logout.statusCode).toBe(200);
    expect((await call(moderator, 'GET', '/api/v1/admin/auth/me')).statusCode).toBe(401);

    const admin = await loginAdmin('admin@kismet.local');
    const logs = await call(admin, 'GET', '/api/v1/admin/audit-logs?action=admin.login');
    expect(logs.statusCode).toBe(200);
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    expect(actions).toContain('admin.login');
    const deniedLogs = await call(
      admin,
      'GET',
      '/api/v1/admin/audit-logs?action=admin.login_denied',
    );
    expect(deniedLogs.json().data.logs.length).toBeGreaterThan(0);
  });

  it('enforces authentication and permissions on every admin route', async () => {
    const moderator = await loginAdmin('moderator@kismet.local');
    const admin = await loginAdmin('admin@kismet.local');
    const mira = await loginMember('mira');

    for (const route of PROTECTED_ROUTES) {
      const anonymous = await call(
        null,
        route.method,
        route.url,
        route.method === 'GET' ? undefined : {},
      );
      expect(anonymous.statusCode, `${route.method} ${route.url} anonymous`).toBe(401);
      const memberCookie = await call(
        mira,
        route.method,
        route.url,
        route.method === 'GET' ? undefined : {},
      );
      expect(memberCookie.statusCode, `${route.method} ${route.url} member cookie`).toBe(401);

      const adminOnly =
        route.permission === 'metrics:read' || route.permission === 'oversight:write';
      if (adminOnly) {
        const denied = await call(
          moderator,
          route.method,
          route.url,
          route.method === 'GET' ? undefined : { reason: 'Not allowed for this role.' },
        );
        expect(denied.statusCode, `${route.method} ${route.url} moderator denial`).toBe(403);
        expect(denied.json().error.code).toBe('FORBIDDEN');
      }
    }

    // Admin-only routes accept the admin role (read routes return real data).
    expect((await call(admin, 'GET', '/api/v1/admin/metrics')).statusCode).toBe(200);
    const adminCases = await call(admin, 'GET', '/api/v1/admin/cases');
    expect(adminCases.statusCode).toBe(200);
    expect(adminCases.json().data.cases.length).toBeGreaterThan(0);
  });

  it('revokes an admin session when the account loses its staff role', async () => {
    const moderator = await loginAdmin('moderator@kismet.local');
    expect((await call(moderator, 'GET', '/api/v1/admin/auth/me')).statusCode).toBe(200);
    await pool.query("update users set role = 'member' where username = 'moderator'");
    expect((await call(moderator, 'GET', '/api/v1/admin/auth/me')).statusCode).toBe(401);
  });
});

async function createCaseAsKai(category = 'harassment'): Promise<string> {
  const kai = await loginMember('kai');
  const created = await call(kai, 'POST', '/api/v1/reports', {
    category,
    reportedUserId: NOAH_ID,
    contextType: 'profile',
    contextId: NOAH_ID,
    description: 'Repeated hostile messages after I asked them to stop.',
  });
  expect(created.statusCode).toBe(201);
  return created.json().data.caseId as string;
}

describe('moderation workspace API', () => {
  it('filters the queue, works a case through assign, note, transition, restriction and close', async () => {
    const moderator = await loginAdmin('moderator@kismet.local');
    const caseId = await createCaseAsKai('harassment');

    const filtered = await call(
      moderator,
      'GET',
      '/api/v1/admin/cases?status=open&priority=high&category=harassment&assigned=unassigned',
    );
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().data.cases.some((item: { id: string }) => item.id === caseId)).toBe(
      true,
    );

    const detail = await call(moderator, 'GET', `/api/v1/admin/cases/${caseId}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.evidence[0].reporterUsername).toBe('kai');
    expect(detail.json().data.evidence[0].description).toContain('hostile messages');

    const assigned = await call(moderator, 'POST', `/api/v1/admin/cases/${caseId}/assign`, {});
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data.case.assignedModeratorId).toBe(moderator.userId);
    expect(assigned.json().data.case.assignedModeratorUsername).toBe('moderator');

    const mine = await call(moderator, 'GET', '/api/v1/admin/cases?assigned=me');
    expect(mine.json().data.cases.some((item: { id: string }) => item.id === caseId)).toBe(true);

    const note = await call(moderator, 'POST', `/api/v1/admin/cases/${caseId}/notes`, {
      note: 'Reviewed the profile and report details.',
    });
    expect(note.statusCode).toBe(201);
    expect(note.json().data.notes[0].authorUsername).toBe('moderator');

    const triaged = await call(moderator, 'PATCH', `/api/v1/admin/cases/${caseId}`, {
      status: 'triaged',
    });
    expect(triaged.statusCode).toBe(200);
    expect(triaged.json().data.case.status).toBe('triaged');

    const warning = await call(moderator, 'POST', `/api/v1/admin/cases/${caseId}/enforce`, {
      type: 'warning',
      reason: 'First warning for repeated hostile messages.',
    });
    expect(warning.statusCode).toBe(201);
    expect(warning.json().data.restrictionId).toBeNull();

    const case2 = await createCaseAsKai('spam');
    const enforced = await call(moderator, 'POST', `/api/v1/admin/cases/${case2}/enforce`, {
      type: 'feature_restriction',
      scopes: ['messaging', 'calls'],
      reason: 'Temporary feature limit while the case is reviewed.',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(enforced.statusCode).toBe(201);
    const restrictionId = enforced.json().data.restrictionId as string;
    expect(restrictionId).toBeTruthy();
    expect(enforced.json().data.detail.case.status).toBe('actioned');

    const lift = await call(moderator, 'POST', `/api/v1/admin/restrictions/${restrictionId}/lift`, {
      reason: 'Limit no longer needed after review.',
    });
    expect(lift.statusCode).toBe(200);
    expect(lift.json().data.lifted).toBe(true);

    // Closing requires a resolution; invalid transitions are rejected.
    const noResolution = await call(moderator, 'PATCH', `/api/v1/admin/cases/${caseId}`, {
      status: 'closed',
    });
    expect(noResolution.statusCode).toBe(400);
    const closed = await call(moderator, 'PATCH', `/api/v1/admin/cases/${caseId}`, {
      status: 'closed',
      resolution: 'Warning issued and member contacted.',
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().data.case.status).toBe('closed');
    const reopen = await call(moderator, 'PATCH', `/api/v1/admin/cases/${caseId}`, {
      status: 'investigating',
    });
    expect(reopen.statusCode).toBe(409);

    const logs = await call(
      moderator,
      'GET',
      `/api/v1/admin/audit-logs?target=${NOAH_ID}&actor=moderator&limit=100`,
    );
    expect(logs.statusCode).toBe(200);
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    for (const expected of [
      'moderation.case_assigned',
      'moderation.note_added',
      'moderation.case_transition',
      'moderation.enforce',
      'restriction.create',
      'restriction.lift',
    ]) {
      expect(actions).toContain(expected);
    }
    const future = await call(
      moderator,
      'GET',
      `/api/v1/admin/audit-logs?from=${encodeURIComponent(new Date(Date.now() + 86_400_000).toISOString())}`,
    );
    expect(future.json().data.logs).toHaveLength(0);
  });
});

describe('appeals workspace API', () => {
  it('shows the original case and restriction and restores access on overturn', async () => {
    const admin = await loginAdmin('admin@kismet.local');
    const noah = await loginMember('noah');
    const kai = await loginMember('kai');
    const report = await call(noah, 'POST', '/api/v1/reports', {
      category: 'harassment',
      reportedUserId: KAI_ID,
      contextType: 'profile',
      contextId: KAI_ID,
      description: 'Repeated promotional posts after I asked them to stop.',
    });
    expect(report.statusCode).toBe(201);
    const caseId = report.json().data.caseId as string;
    const enforced = await call(admin, 'POST', `/api/v1/admin/cases/${caseId}/enforce`, {
      type: 'feature_restriction',
      scopes: ['messaging', 'discovery'],
      reason: 'Repeated promotional posts while the case is reviewed.',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(enforced.statusCode, enforced.body).toBe(201);

    const firstAppeal = await call(kai, 'POST', '/api/v1/appeals', {
      reason: 'I believe this restriction was applied by mistake.',
    });
    expect(firstAppeal.statusCode, firstAppeal.body).toBe(201);
    const firstId = firstAppeal.json().data.id as string;

    const list = await call(admin, 'GET', '/api/v1/admin/appeals?status=submitted');
    expect(list.statusCode).toBe(200);
    const item = list.json().data.appeals.find((entry: { id: string }) => entry.id === firstId);
    expect(item.username).toBe('kai');
    expect(item.caseSummary).toBeTruthy();
    expect(item.restriction.type).toBe('feature_restriction');

    const detail = await call(admin, 'GET', `/api/v1/admin/appeals/${firstId}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.case.case.id).toBe(caseId);
    expect(detail.json().data.case.evidence[0].reportId).toBeTruthy();
    expect(detail.json().data.subject.username).toBe('kai');
    expect(detail.json().data.appeal.restriction.liftedAt).toBeNull();

    const upheld = await call(admin, 'POST', `/api/v1/admin/appeals/${firstId}/decide`, {
      decision: 'uphold',
      reason: 'The restriction stays in place.',
    });
    expect(upheld.statusCode).toBe(200);
    expect(upheld.json().data.appeal.status).toBe('upheld');
    expect(upheld.json().data.restored.restrictionLifted).toBe(false);
    expect(
      (await call(kai, 'GET', '/api/v1/me/safety')).json().data.restrictions as unknown[],
    ).toHaveLength(1);

    const secondAppeal = await call(kai, 'POST', '/api/v1/appeals', {
      reason: 'New context: the report was about someone else.',
    });
    expect(secondAppeal.statusCode).toBe(201);
    const secondId = secondAppeal.json().data.id as string;

    const overturned = await call(admin, 'POST', `/api/v1/admin/appeals/${secondId}/decide`, {
      decision: 'overturn',
      reason: 'The report was mistaken; access is restored.',
    });
    expect(overturned.statusCode).toBe(200);
    expect(overturned.json().data.appeal.status).toBe('overturned');
    expect(overturned.json().data.appeal.restriction.liftedAt).toBeTruthy();
    expect(overturned.json().data.restored.restrictionLifted).toBe(true);
    expect(overturned.json().data.restored.accountStatus).toBe('active');

    expect(
      (await call(kai, 'GET', '/api/v1/me/safety')).json().data.restrictions as unknown[],
    ).toHaveLength(0);
    const restored = await call(kai, 'GET', '/api/v1/discover/people');
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().data.people.length).toBeGreaterThan(0);

    const logs = await call(admin, 'GET', '/api/v1/admin/audit-logs?limit=100');
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    expect(actions).toContain('appeal.uphold');
    expect(actions).toContain('appeal.overturn');
    expect(actions).toContain('restriction.lift');
  });
});

describe('user management API', () => {
  it('searches users and returns profile, status, restrictions, cases and audits', async () => {
    const moderator = await loginAdmin('moderator@kismet.local');
    const admin = await loginAdmin('admin@kismet.local');
    const caseId = await createCaseAsKai('harassment');
    await call(admin, 'POST', `/api/v1/admin/cases/${caseId}/enforce`, {
      type: 'feature_restriction',
      scopes: ['calls'],
      reason: 'Calls paused while a report is reviewed.',
    });

    const search = await call(moderator, 'GET', '/api/v1/admin/users?q=noah');
    expect(search.statusCode).toBe(200);
    const found = search.json().data.users.find((user: { id: string }) => user.id === NOAH_ID);
    expect(found.username).toBe('noah');
    expect(found.activeRestrictions).toBe(1);

    const detail = await call(moderator, 'GET', `/api/v1/admin/users/${NOAH_ID}`);
    expect(detail.statusCode).toBe(200);
    const data = detail.json().data;
    expect(data.user.username).toBe('noah');
    expect(data.user.status).toBe('active');
    expect(data.profile.displayName).toBe('Noah Kim');
    expect(data.restrictions[0].historyStatus).toBe('active');
    expect(data.restrictions[0].reason).toContain('Calls paused');
    expect(data.cases.some((item: { id: string }) => item.id === caseId)).toBe(true);
    expect(
      data.audits.some((entry: { action: string }) => entry.action === 'restriction.create'),
    ).toBe(true);
    expect(data.activeSessions).toBeGreaterThanOrEqual(0);
  });
});

describe('rooms and events oversight API', () => {
  it('lists rooms and events, denies moderators, and lets admins close or cancel with audit', async () => {
    const mira = await loginMember('mira');
    const moderator = await loginAdmin('moderator@kismet.local');
    const admin = await loginAdmin('admin@kismet.local');

    const roomA = await call(mira, 'POST', '/api/v1/rooms', {
      name: 'Oversight Test Room A',
      description: 'Room for admin oversight tests.',
      visibility: 'public',
    });
    expect(roomA.statusCode).toBe(201);
    const roomAId = roomA.json().data.id as string;
    const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
    const eventA = await call(mira, 'POST', '/api/v1/events', {
      title: 'Oversight Test Event A',
      roomId: roomAId,
      startsAt,
      durationMinutes: 60,
    });
    expect(eventA.statusCode).toBe(201);
    const eventAId = eventA.json().data.id as string;

    expect((await call(moderator, 'GET', '/api/v1/admin/rooms?q=Oversight')).statusCode).toBe(200);
    const roomDetail = await call(moderator, 'GET', `/api/v1/admin/rooms/${roomAId}`);
    expect(roomDetail.statusCode).toBe(200);
    expect(roomDetail.json().data.members[0].username).toBe('mira');
    const events = await call(moderator, 'GET', '/api/v1/admin/events?q=Oversight');
    expect(events.statusCode).toBe(200);
    expect(events.json().data.events.some((event: { id: string }) => event.id === eventAId)).toBe(
      true,
    );
    const eventDetail = await call(moderator, 'GET', `/api/v1/admin/events/${eventAId}`);
    expect(eventDetail.statusCode).toBe(200);
    expect(eventDetail.json().data.title).toBe('Oversight Test Event A');

    expect(
      (
        await call(moderator, 'POST', `/api/v1/admin/rooms/${roomAId}/close`, {
          reason: 'Moderator should not close rooms.',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(moderator, 'POST', `/api/v1/admin/events/${eventAId}/cancel`, {
          reason: 'Moderator should not cancel events.',
        })
      ).statusCode,
    ).toBe(403);

    const closed = await call(admin, 'POST', `/api/v1/admin/rooms/${roomAId}/close`, {
      reason: 'Room breaks community guidelines.',
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().data.status).toBe('ended');
    expect(closed.json().data.isLocked).toBe(true);
    const cancelledEvent = await call(admin, 'GET', `/api/v1/admin/events/${eventAId}`);
    expect(cancelledEvent.json().data.status).toBe('cancelled');

    const roomB = await call(mira, 'POST', '/api/v1/rooms', {
      name: 'Oversight Test Room B',
      description: 'Second room for admin oversight tests.',
      visibility: 'public',
    });
    const roomBId = roomB.json().data.id as string;
    const eventB = await call(mira, 'POST', '/api/v1/events', {
      title: 'Oversight Test Event B',
      roomId: roomBId,
      startsAt,
      durationMinutes: 60,
    });
    expect(eventB.statusCode).toBe(201);
    const eventBId = eventB.json().data.id as string;
    const cancelled = await call(admin, 'POST', `/api/v1/admin/events/${eventBId}/cancel`, {
      reason: 'Event violates the community guidelines.',
    });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json().data.status).toBe('cancelled');
    expect(cancelled.json().data.cancelledByUsername).toBe('admin');
    expect(
      (
        await call(admin, 'POST', `/api/v1/admin/events/${eventBId}/cancel`, {
          reason: 'Already cancelled.',
        })
      ).statusCode,
    ).toBe(409);

    const logs = await call(admin, 'GET', '/api/v1/admin/audit-logs?action=admin.&limit=50');
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    expect(actions).toContain('admin.room_closed');
    expect(actions).toContain('admin.event_cancelled');
  });
});

describe('metrics and service health API', () => {
  it('returns real database counts and honest health from the running service', async () => {
    const admin = await loginAdmin('admin@kismet.local');
    const before = await call(admin, 'GET', '/api/v1/admin/metrics');
    expect(before.statusCode).toBe(200);
    const first = before.json().data;
    expect(first.counts.users.total).toBe(5);
    expect(first.counts.users.active).toBe(5);
    expect(first.counts.reports.total).toBe(1);
    expect(first.counts.cases.open).toBe(1);
    expect(first.health.status).toBe('ok');
    expect(first.health.checks.database.status).toBe('ok');
    expect(first.health.checks.redis.status).toBe('skipped');
    expect(first.health.configuration.ageAssuranceProvider).toBe('none');
    expect(first.health.configuration.liveKitEnabled).toBe(false);

    const caseId = await createCaseAsKai('harassment');
    await call(admin, 'POST', `/api/v1/admin/cases/${caseId}/enforce`, {
      type: 'feature_restriction',
      scopes: ['discovery'],
      reason: 'Discovery limit while the case is open.',
    });
    const after = await call(admin, 'GET', '/api/v1/admin/metrics');
    const second = after.json().data;
    expect(second.counts.reports.total).toBe(first.counts.reports.total + 1);
    expect(second.counts.appealsBacklog).toBe(0);
    expect(second.counts.activeRestrictions).toBe(first.counts.activeRestrictions + 1);
  });
});
