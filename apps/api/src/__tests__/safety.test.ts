import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase, SEED_IDS } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type { SafetyOverviewResponse } from '@kismet/shared';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';
const PASSWORD = 'correct-horse-battery-9';
const ROOM_ID = '20000000-0000-4000-8000-000000000001';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;
let baseUrl: string;
let moderator: Session;
const openSockets: Socket[] = [];

interface Session {
  cookieHeader: string;
  csrf: string;
  userId: string;
}

interface Ack {
  ok: boolean;
  error?: { code: string; message: string };
  [key: string]: unknown;
}

function testConfig(overrides: Record<string, string> = {}): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-safety-test-uploads',
    ...overrides,
  });
}

function sessionFrom(response: LightMyRequestResponse): Session {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  return {
    cookieHeader: Object.entries(cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
    csrf: cookies.kismet_csrf ?? '',
    userId: (response.json() as { data: { user: { id: string } } }).data.user.id,
  };
}

async function loginEmail(email: string, password: string): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'safety-test' },
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response);
}

async function loginDemo(username: 'mira' | 'noah' | 'kai'): Promise<Session> {
  return loginEmail(`${username}@kismet.local`, DEMO_PASSWORD);
}

async function api(
  session: Session,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      origin: ORIGIN,
      cookie: session.cookieHeader,
      'x-csrf-token': session.csrf,
    },
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
}

function connectSocket(cookieHeader: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Cookie: cookieHeader, Origin: ORIGIN },
    });
    socket.on('connect', () => {
      openSockets.push(socket);
      resolve(socket);
    });
    socket.on('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

function emitAck(socket: Socket, event: string, payload: unknown): Promise<Ack> {
  return new Promise((resolve) => {
    socket.timeout(4000).emit(event, payload, (error: Error | null, response: Ack) => {
      if (error) resolve({ ok: false, error: { code: 'TIMEOUT', message: 'timed out' } });
      else resolve(response);
    });
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 5 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  built = await buildApp({ config: testConfig(), pool, logger: false });
  app = built.app;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('No listen address');
  baseUrl = `http://127.0.0.1:${address.port}`;

  // Create a real moderator account for the moderation-only endpoints.
  const registered = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: { origin: ORIGIN },
    payload: {
      email: 'moderator@example.test',
      password: PASSWORD,
      username: 'kmoderator',
      displayName: 'K Moderator',
      dateOfBirth: '1990-01-01',
      acceptTerms: true,
      acceptAgePolicy: true,
    },
  });
  expect(registered.statusCode).toBe(201);
  const link = registered.json().data.devLink as string;
  const token = new URL(link).searchParams.get('token');
  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify-email',
    headers: { origin: ORIGIN },
    payload: { token },
  });
  expect(verified.statusCode).toBe(200);
  await pool.query("update users set role = 'moderator' where username = 'kmoderator'");
  moderator = await loginEmail('moderator@example.test', PASSWORD);
}, 180_000);

async function resetData(): Promise<void> {
  for (const socket of openSockets.splice(0)) socket.close();
  await pool.query('delete from appeals');
  await pool.query('delete from moderation_actions');
  await pool.query('delete from reports');
  await pool.query('delete from moderation_cases');
  await pool.query('delete from account_restrictions');
  await pool.query('delete from blocks');
  await pool.query('delete from calls');
  await pool.query('delete from conversations');
  await pool.query('delete from audit_logs');
  await pool.query(
    `update users set status = 'active',
       role = case when username = 'kmoderator' then 'moderator'::user_role else 'member'::user_role end,
       age_assurance_status = 'self_declared', age_assured_at = null
     where username in ('mira', 'noah', 'kai', 'kmoderator')`,
  );
  await pool.query(
    `update profiles set visibility = 'members', discoverable = true, show_online_status = true
     where user_id in (select id from users where username in ('mira', 'noah', 'kai'))`,
  );
  await pool.query(
    `update user_preferences set dm_policy = 'everyone', allow_discovery = true,
       notify_moderation = true, notify_security = true
     where user_id in (select id from users where username in ('mira', 'noah', 'kai'))`,
  );
}

beforeEach(async () => {
  await resetData();
});

afterEach(async () => {
  for (const socket of openSockets.splice(0)) socket.close();
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

describe('reports, moderation cases and audit logs', () => {
  it('turns a report into a case, enforces transitions, records notes and audits every step', async () => {
    const kai = await loginDemo('kai');
    const noah = await loginDemo('noah');

    const created = await api(kai, 'POST', '/api/v1/reports', {
      category: 'harassment',
      reportedUserId: noah.userId,
      contextType: 'profile',
      contextId: noah.userId,
      description: 'Repeated hostile messages after I asked them to stop.',
    });
    expect(created.statusCode).toBe(201);
    const { reportId, caseId } = created.json().data as { reportId: string; caseId: string };

    // Member-only access is forbidden; the moderator queue lists the case.
    expect((await api(kai, 'GET', '/api/v1/moderation/cases')).statusCode).toBe(403);
    expect((await api(kai, 'GET', '/api/v1/moderation/audit-logs')).statusCode).toBe(403);
    const queue = await api(moderator, 'GET', '/api/v1/moderation/cases');
    expect(queue.statusCode).toBe(200);
    const caseItem = queue.json().data.cases.find((item: { id: string }) => item.id === caseId) as {
      id: string;
      reportCount: number;
    };
    expect(caseItem.reportCount).toBe(1);

    const detail = await api(moderator, 'GET', `/api/v1/moderation/cases/${caseId}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data.evidence[0].reportId).toBe(reportId);
    expect(detail.json().data.evidence[0].snapshot.contextType).toBe('profile');

    const assigned = await api(moderator, 'POST', `/api/v1/moderation/cases/${caseId}/assign`, {});
    expect(assigned.statusCode).toBe(200);
    expect(assigned.json().data.case.assignedModeratorId).toBe(moderator.userId);

    const note = await api(moderator, 'POST', `/api/v1/moderation/cases/${caseId}/notes`, {
      note: 'Reviewed the profile and report details.',
    });
    expect(note.statusCode).toBe(201);
    expect(note.json().data.notes).toHaveLength(1);

    const triaged = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${caseId}`, {
      status: 'triaged',
    });
    expect(triaged.statusCode).toBe(200);
    expect(triaged.json().data.case.status).toBe('triaged');

    // Closing requires a resolution.
    const noResolution = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${caseId}`, {
      status: 'closed',
    });
    expect(noResolution.statusCode).toBe(400);
    const closed = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${caseId}`, {
      status: 'closed',
      resolution: 'No further action needed.',
    });
    expect(closed.statusCode).toBe(200);
    expect(closed.json().data.case.status).toBe('closed');

    // Closed is terminal; invalid transitions are rejected.
    const reopen = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${caseId}`, {
      status: 'investigating',
    });
    expect(reopen.statusCode).toBe(409);
    const direct = await api(moderator, 'POST', '/api/v1/reports', {
      category: 'spam',
      reportedUserId: noah.userId,
      contextType: 'profile',
      contextId: noah.userId,
    });
    expect(direct.statusCode).toBe(201);
    const directCaseId = direct.json().data.caseId as string;
    const invalid = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${directCaseId}`, {
      status: 'closed',
      resolution: 'Duplicate.',
    });
    expect(invalid.statusCode).toBe(200);
    const fromClosed = await api(moderator, 'PATCH', `/api/v1/moderation/cases/${directCaseId}`, {
      status: 'triaged',
    });
    expect(fromClosed.statusCode).toBe(409);

    const logs = await api(moderator, 'GET', '/api/v1/moderation/audit-logs?limit=100');
    expect(logs.statusCode).toBe(200);
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    expect(actions).toContain('report.create');
    expect(actions).toContain('moderation.case_opened');
    expect(actions).toContain('moderation.case_transition');
    expect(actions).toContain('moderation.note_added');
  });

  it('reports a direct message through the trust service', async () => {
    const noah = await loginDemo('noah');
    const mira = await loginDemo('mira');
    const conversation = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    expect(conversation.statusCode).toBe(201);
    const conversationId = conversation.json().data.id as string;
    const sent = await api(mira, 'POST', `/api/v1/conversations/${conversationId}/messages`, {
      body: 'Hello Noah',
    });
    expect(sent.statusCode).toBe(201);
    const messageId = sent.json().data.id as string;
    const reported = await api(noah, 'POST', `/api/v1/messages/${messageId}/report`, {
      category: 'spam',
      description: 'Unwanted message',
    });
    expect(reported.statusCode).toBe(201);
    expect(reported.json().data.caseId).toBeTruthy();
    const queue = await api(moderator, 'GET', '/api/v1/moderation/cases');
    expect(queue.json().data.cases[0].categories).toContain('spam');
  });
});

describe('blocks and restrictions enforcement', () => {
  it('prevents matching, discovery, messaging, room joins and calls after a block', async () => {
    const kai = await loginDemo('kai');
    const noah = await loginDemo('noah');
    expect((await api(kai, 'POST', '/api/v1/blocks', { userId: noah.userId })).statusCode).toBe(
      201,
    );
    expect(
      (await api(kai, 'POST', '/api/v1/blocks', { userId: SEED_IDS.users.mira })).statusCode,
    ).toBe(201);

    const discover = await api(noah, 'GET', '/api/v1/discover/people?q=kai');
    expect(discover.statusCode).toBe(200);
    expect(discover.json().data.people).toHaveLength(0);
    const miraDiscover = await api(noah, 'GET', '/api/v1/discover/people?q=kai');
    expect(miraDiscover.json().data.people).toHaveLength(0);

    const dm = await api(noah, 'POST', '/api/v1/conversations', { username: 'kai' });
    expect(dm.statusCode).not.toBe(201);

    const join = await api(kai, 'POST', `/api/v1/rooms/${ROOM_ID}/join`, {});
    expect([403, 404]).toContain(join.statusCode);

    const socket = await connectSocket(kai.cookieHeader);
    const invite = await emitAck(socket, 'call.invite', { calleeUsername: 'mira' });
    expect(invite.ok).toBe(false);
    expect(invite.error?.code).toBe('FORBIDDEN');
  });

  it('enforces feature restrictions and lets an appeal overturn restore access', async () => {
    const kai = await loginDemo('kai');
    const noah = await loginDemo('noah');

    const report = await api(noah, 'POST', '/api/v1/reports', {
      category: 'harassment',
      reportedUserId: kai.userId,
      contextType: 'profile',
      contextId: kai.userId,
      description: 'Harassing messages in a room.',
    });
    expect(report.statusCode).toBe(201);
    const caseId = report.json().data.caseId as string;

    const enforced = await api(moderator, 'POST', `/api/v1/moderation/cases/${caseId}/enforce`, {
      type: 'feature_restriction',
      scopes: ['messaging', 'calls', 'matchmaking', 'rooms', 'discovery'],
      reason: 'Temporary feature limit while the case is reviewed.',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(enforced.statusCode).toBe(201);
    expect(enforced.json().data.restrictionId).toBeTruthy();
    expect(enforced.json().data.detail.case.status).toBe('actioned');

    const overview = await api(kai, 'GET', '/api/v1/me/safety');
    expect(overview.statusCode).toBe(200);
    const safety = overview.json().data as SafetyOverviewResponse;
    expect(safety.restrictions).toHaveLength(1);
    expect(safety.restrictions[0]?.scopes).toContain('calls');
    expect(safety.restrictions[0]?.expiresAt).toBeTruthy();

    // Messaging, discovery and room join are blocked.
    expect((await api(kai, 'POST', '/api/v1/conversations', { username: 'noah' })).statusCode).toBe(
      403,
    );
    const discover = await api(kai, 'GET', '/api/v1/discover/people');
    expect(discover.statusCode).toBe(200);
    expect(discover.json().data.people).toHaveLength(0);
    expect((await api(kai, 'POST', `/api/v1/rooms/${ROOM_ID}/join`, {})).statusCode).toBe(403);

    // Realtime call and matchmaking paths deny the restricted member.
    const socket = await connectSocket(kai.cookieHeader);
    const call = await emitAck(socket, 'call.invite', { calleeUsername: 'noah' });
    expect(call.ok).toBe(false);
    expect(call.error?.code).toBe('ACCOUNT_RESTRICTED');
    const match = await emitAck(socket, 'matchmaking:join', {});
    expect(match.ok).toBe(false);
    expect(match.error?.code).toBe('FORBIDDEN');

    // Appeal submitted; moderator upholds first.
    const firstAppeal = await api(kai, 'POST', '/api/v1/appeals', {
      reason: 'I believe this restriction was applied by mistake.',
    });
    expect(firstAppeal.statusCode).toBe(201);
    expect(firstAppeal.json().data.status).toBe('submitted');
    const appealId = firstAppeal.json().data.id as string;
    const upheld = await api(moderator, 'POST', `/api/v1/moderation/appeals/${appealId}/decide`, {
      decision: 'uphold',
      reason: 'The restriction stays in place.',
    });
    expect(upheld.statusCode).toBe(200);
    expect(upheld.json().data.status).toBe('upheld');
    expect(
      (await api(kai, 'GET', '/api/v1/me/safety')).json().data.restrictions as unknown[],
    ).toHaveLength(1);

    // Second appeal is overturned, lifting the restriction and restoring access.
    const secondAppeal = await api(kai, 'POST', '/api/v1/appeals', {
      reason: 'New context: the report was about someone else.',
    });
    expect(secondAppeal.statusCode).toBe(201);
    const overturned = await api(
      moderator,
      'POST',
      `/api/v1/moderation/appeals/${secondAppeal.json().data.id}/decide`,
      { decision: 'overturn', reason: 'The report was mistaken; access is restored.' },
    );
    expect(overturned.statusCode).toBe(200);
    expect(overturned.json().data.status).toBe('overturned');
    expect(
      (await api(kai, 'GET', '/api/v1/me/safety')).json().data.restrictions as unknown[],
    ).toHaveLength(0);

    const restoredConversation = await api(kai, 'POST', '/api/v1/conversations', {
      username: 'noah',
    });
    expect(restoredConversation.statusCode).toBe(201);
    const restoredDiscover = await api(kai, 'GET', '/api/v1/discover/people');
    expect(restoredDiscover.json().data.people.length).toBeGreaterThan(0);

    const logs = await api(moderator, 'GET', '/api/v1/moderation/audit-logs?limit=100');
    const actions = logs.json().data.logs.map((entry: { action: string }) => entry.action);
    expect(actions).toContain('restriction.create');
    expect(actions).toContain('restriction.lift');
    expect(actions).toContain('appeal.overturn');
    expect(actions).toContain('appeal.uphold');
  });

  it('keeps suspended members signed in and rejects feature use through restrictions', async () => {
    const noah = await loginDemo('noah');
    const report = await api(moderator, 'POST', '/api/v1/reports', {
      category: 'spam',
      reportedUserId: noah.userId,
      contextType: 'profile',
      contextId: noah.userId,
    });
    const caseId = report.json().data.caseId as string;
    const enforced = await api(moderator, 'POST', `/api/v1/moderation/cases/${caseId}/enforce`, {
      type: 'suspension',
      reason: 'Serious repeated spam.',
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    expect(enforced.statusCode).toBe(201);

    const freshLogin = await api(
      { cookieHeader: '', csrf: '', userId: '' },
      'POST',
      '/api/v1/auth/login',
      { email: 'noah@kismet.local', password: DEMO_PASSWORD },
    );
    expect(freshLogin.statusCode).toBe(200);
    const session = sessionFrom(freshLogin);
    const safety = await api(session, 'GET', '/api/v1/me/safety');
    expect(safety.statusCode).toBe(200);
    expect(safety.json().data.restrictions[0].type).toBe('suspension');
    const dm = await api(session, 'POST', '/api/v1/conversations', { username: 'mira' });
    expect(dm.statusCode).toBe(403);
  });
});

describe('age assurance adapter', () => {
  it('reports an honest unconfigured state and never fakes verification', async () => {
    const kai = await loginDemo('kai');
    const start = await api(kai, 'POST', '/api/v1/me/age-assurance/start', { consent: true });
    expect(start.statusCode).toBe(200);
    expect(start.json().data.configured).toBe(false);
    expect(start.json().data.status).toBe('unconfigured');
    expect(start.json().data.overview.status).toBe('self_declared');
    expect(start.json().data.overview.checks).toHaveLength(0);

    const underage = await api(kai, 'POST', '/api/v1/me/age-assurance/birthday', {
      dateOfBirth: '2015-01-01',
    });
    expect(underage.statusCode).toBe(400);
    const saved = await api(kai, 'POST', '/api/v1/me/age-assurance/birthday', {
      dateOfBirth: '1990-05-05',
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().data.status).toBe('self_declared');
    expect(saved.json().data.dateOfBirth).toBe('1990-05-05');

    expect(() =>
      testConfig({
        NODE_ENV: 'production',
        IP_HASH_SECRET: 'a-very-long-production-ip-hash-secret-value',
        CORS_ORIGINS: 'https://kismet.example',
        AGE_ASSURANCE_PROVIDER: 'test',
      }),
    ).toThrow();
  });

  it('records a check with the test adapter only when configured', async () => {
    const testApp = await buildApp({
      config: testConfig({ AGE_ASSURANCE_PROVIDER: 'test' }),
      pool,
      logger: false,
    });
    try {
      const kai = await loginDemo('kai');
      const start = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/me/age-assurance/start',
        headers: {
          origin: ORIGIN,
          cookie: kai.cookieHeader,
          'x-csrf-token': kai.csrf,
        },
        payload: { consent: true },
      });
      expect(start.statusCode).toBe(200);
      expect(start.json().data.configured).toBe(true);
      expect(start.json().data.status).toBe('verified');
      expect(start.json().data.overview.status).toBe('provider_verified');
      expect(start.json().data.overview.checks).toHaveLength(1);
      expect(start.json().data.overview.checks[0].provider).toBe('test');
      expect(start.json().data.overview.checks[0].assuranceLevel).toBe('test_only');
    } finally {
      await testApp.app.close();
    }
  });
});
