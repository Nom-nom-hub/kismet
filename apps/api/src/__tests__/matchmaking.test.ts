import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import {
  blocks,
  calls,
  createDatabasePool,
  createDb,
  interests,
  matches,
  userInterests,
  userLanguages,
  users,
  profiles,
  type Database,
  type DatabasePool,
} from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase, SEED_IDS } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type { MatchmakingAck } from '@kismet/realtime';
import { buildApp, type KismetApp } from '../app.js';
import type { MatchmakingError } from '../services/matchmaking-service.js';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;
let db: Database;
let baseUrl: string;
const openSockets: Socket[] = [];

interface Inbox {
  queues: Map<string, unknown[]>;
  waiters: Map<string, Array<(value: unknown) => void>>;
}
const inboxes = new WeakMap<Socket, Inbox>();

function testConfig(): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-matchmaking-test-uploads',
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 8 });
  await runMigrations(pool);
  db = createDb(pool);
  await seedDatabase(db);
  built = await buildApp({
    config: testConfig(),
    pool,
    logger: false,
    signaling: {
      ringTimeoutMs: 10_000,
      disconnectGraceMs: 350,
      limits: {
        eventsPerWindow: 5000,
        eventsWindowMs: 10_000,
        invitesPerWindow: 100,
        invitesWindowMs: 60_000,
        icePerWindow: 100,
        iceWindowMs: 10_000,
      },
    },
    matchmaking: {
      sweepIntervalMs: 60,
      limits: { eventsPerWindow: 5000, eventsWindowMs: 10_000 },
      options: {
        queueTimeoutMs: 2500,
        noMatchAfterMs: 200,
        widenAfterMs: 350,
        disconnectGraceMs: 300,
        matchTtlMs: 2500,
        skipDailyLimit: 1,
        avoidWindowMs: 60_000,
        escalationWindowMs: 3_600_000,
        avgMatchSeconds: 15,
      },
    },
  });
  app = built.app;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('No listen address');
  baseUrl = `http://127.0.0.1:${address.port}`;
}, 180_000);

async function resetData(): Promise<void> {
  for (const socket of openSockets.splice(0)) socket.close();
  await pool.query('delete from matchmaking_queue');
  await pool.query('delete from matchmaking_skips');
  await pool.query('delete from matches');
  await pool.query(
    "update calls set status = 'ended', ended_at = now(), ended_reason = 'hangup' where status <> 'ended'",
  );
  await pool.query('delete from blocks');
  await pool.query('delete from account_restrictions');
  await pool.query("update users set status = 'active' where username in ('mira', 'noah', 'kai')");
  await pool.query("delete from users where email like 'mm-%@kismet.local'");
}

afterEach(async () => {
  await resetData();
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

interface Session {
  cookieHeader: string;
}

function sessionFrom(response: LightMyRequestResponse): Session {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  return {
    cookieHeader: Object.entries(cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
  };
}

async function login(email: string): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'matchmaking-test' },
    payload: { email, password: DEMO_PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response);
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
    const inbox: Inbox = { queues: new Map(), waiters: new Map() };
    inboxes.set(socket, inbox);
    socket.onAny((event: string, payload: unknown) => {
      const waiter = inbox.waiters.get(event)?.shift();
      if (waiter) {
        waiter(payload);
        return;
      }
      const queue = inbox.queues.get(event) ?? [];
      queue.push(payload);
      inbox.queues.set(event, queue);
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

function emitAck(socket: Socket, event: string, payload: unknown): Promise<MatchmakingAck> {
  return new Promise((resolve) => {
    socket.timeout(6000).emit(event, payload, (error: Error | null, response: MatchmakingAck) => {
      if (error) resolve({ ok: false, error: { code: 'TIMEOUT', message: 'timed out' } });
      else resolve(response);
    });
  });
}

function nextEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  timeoutMs = 6000,
): Promise<T> {
  const inbox = inboxes.get(socket);
  if (!inbox) return Promise.reject(new Error('Socket was not created by connectSocket'));
  const queued = inbox.queues.get(event);
  if (queued && queued.length > 0) return Promise.resolve(queued.shift() as T);
  return new Promise((resolve, reject) => {
    const handler = (value: unknown) => {
      clearTimeout(timer);
      resolve(value as T);
    };
    const list = inbox.waiters.get(event) ?? [];
    list.push(handler);
    inbox.waiters.set(event, list);
    const timer = setTimeout(() => {
      const current = inbox.waiters.get(event) ?? [];
      const index = current.indexOf(handler);
      if (index >= 0) current.splice(index, 1);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function connectAs(username: 'mira' | 'noah' | 'kai'): Promise<{
  socket: Socket;
  cookieHeader: string;
  session: Session;
}> {
  const session = await login(`${username}@kismet.local`);
  const socket = await connectSocket(session.cookieHeader);
  await nextEvent(socket, 'hello');
  return { socket, cookieHeader: session.cookieHeader, session };
}

async function matchPair(): Promise<{
  mira: Awaited<ReturnType<typeof connectAs>>;
  noah: Awaited<ReturnType<typeof connectAs>>;
  miraMatched: Record<string, unknown>;
  noahMatched: Record<string, unknown>;
}> {
  const [mira, noah] = await Promise.all([connectAs('mira'), connectAs('noah')]);
  const miraMatchedPromise = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:matched');
  const noahMatchedPromise = nextEvent<Record<string, unknown>>(noah.socket, 'matchmaking:matched');
  expect((await emitAck(mira.socket, 'matchmaking:join', { filters: {} })).ok).toBe(true);
  const join = await emitAck(noah.socket, 'matchmaking:join', { filters: {} });
  expect(join.ok).toBe(true);
  const miraMatched = await miraMatchedPromise;
  const noahMatched = await noahMatchedPromise;
  return { mira, noah, miraMatched, noahMatched };
}

async function matchRow(matchId: string) {
  const [row] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  return row;
}

async function seedMember(
  username: string,
  options: { countryCode?: string; timezone?: string; languages?: string[] } = {},
): Promise<{ id: string; email: string }> {
  const [passwordRow] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, SEED_IDS.users.mira))
    .limit(1);
  const email = `mm-${username}@kismet.local`;
  const [user] = await db
    .insert(users)
    .values({
      email,
      username,
      passwordHash: passwordRow?.passwordHash ?? '',
      dateOfBirth: '1995-01-01',
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    })
    .returning({ id: users.id });
  const id = user!.id;
  await db.insert(profiles).values({
    userId: id,
    displayName: `Member ${username}`,
    countryCode: options.countryCode ?? 'PT',
    timezone: options.timezone ?? 'Europe/Lisbon',
  });
  const languageCodes = options.languages ?? ['en'];
  await db.insert(userLanguages).values(
    languageCodes.map((code, index) => ({
      userId: id,
      languageCode: code,
      isPrimary: index === 0,
    })),
  );
  const [film] = await db
    .select({ id: interests.id })
    .from(interests)
    .where(eq(interests.slug, 'film'))
    .limit(1);
  if (film)
    await db
      .insert(userInterests)
      .values({ userId: id, interestId: film.id })
      .onConflictDoNothing();
  return { id, email };
}

describe('matchmaking over authenticated Socket.IO', () => {
  it('queues a member, shows position and wait, then matches two members with minimal public info', async () => {
    const mira = await connectAs('mira');
    const noah = await connectAs('noah');

    const queuedPromise = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:queued');
    const firstJoin = await emitAck(mira.socket, 'matchmaking:join', {
      filters: { sharedInterests: true, language: 'en', topic: 'film', region: 'same_country' },
    });
    expect(firstJoin.ok).toBe(true);
    if (!firstJoin.ok) throw new Error('join failed');
    expect(firstJoin.state).toMatchObject({
      state: 'queued',
      position: 1,
      noMatch: false,
    });
    expect(firstJoin.state?.estimatedWaitSeconds).toBeGreaterThan(0);
    expect((await queuedPromise).state).toBe('queued');

    // A second join from the same member is rejected cleanly.
    const duplicate = await emitAck(mira.socket, 'matchmaking:join', { filters: {} });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.error.code).toBe('CONFLICT');

    const miraMatchedPromise = nextEvent<Record<string, unknown>>(
      mira.socket,
      'matchmaking:matched',
    );
    const noahMatchedPromise = nextEvent<Record<string, unknown>>(
      noah.socket,
      'matchmaking:matched',
    );
    const noahIncoming = nextEvent<Record<string, unknown>>(noah.socket, 'call.incoming');
    const miraRinging = nextEvent<Record<string, unknown>>(mira.socket, 'call.ringing');
    const noahJoin = await emitAck(noah.socket, 'matchmaking:join', { filters: {} });
    expect(noahJoin.ok).toBe(true);

    const [miraMatched, noahMatched] = await Promise.all([miraMatchedPromise, noahMatchedPromise]);
    expect(miraMatched.matchId).toBe(noahMatched.matchId);
    expect(miraMatched.callId).toBe(noahMatched.callId);
    expect(miraMatched.role).toBe('caller');
    expect(noahMatched.role).toBe('callee');
    expect(miraMatched.mode).toBe('topic');
    expect(miraMatched.sharedInterests).toEqual(['Film', 'Music']);
    expect(miraMatched.commonLanguage).toBe('en');
    expect((miraMatched.peer as { username: string }).username).toBe('noah');
    expect((noahMatched.peer as { username: string }).username).toBe('mira');
    // No private data in matchmaking events.
    const serialized = JSON.stringify([miraMatched, noahMatched]);
    expect(serialized).not.toContain('@kismet.local');
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('email');

    const incoming = await noahIncoming;
    const ringing = await miraRinging;
    expect(incoming.callId).toBe(miraMatched.callId);
    expect(ringing.callId).toBe(miraMatched.callId);

    const row = await matchRow(String(miraMatched.matchId));
    expect(row?.status).toBe('active');
    expect(row?.callId).toBe(miraMatched.callId);
    expect(row?.kind).toBe('topic');
    expect(row?.userAId).toBe(SEED_IDS.users.mira);
    expect(row?.userBId).toBe(SEED_IDS.users.noah);

    // The linked call is the Phase 3 record, reused not duplicated.
    const [callRow] = await db
      .select()
      .from(calls)
      .where(eq(calls.id, String(miraMatched.callId)))
      .limit(1);
    expect(callRow?.status).toBe('ringing');
    expect(callRow?.callerId).toBe(SEED_IDS.users.mira);
    expect(callRow?.calleeId).toBe(SEED_IDS.users.noah);

    // A matched member cannot join again.
    const joinedAgain = await emitAck(mira.socket, 'matchmaking:join', { filters: {} });
    expect(joinedAgain.ok).toBe(false);
    if (!joinedAgain.ok) expect(joinedAgain.error.code).toBe('CONFLICT');

    // Status reports the active match for reconnecting clients.
    const statusAck = await emitAck(mira.socket, 'matchmaking:status', {});
    expect(statusAck.ok).toBe(true);
    if (statusAck.ok) {
      expect(statusAck.state).toMatchObject({ state: 'matched', matchId: miraMatched.matchId });
    }
  });

  it('lets a waiting member leave and reports idle status', async () => {
    const mira = await connectAs('mira');
    expect((await emitAck(mira.socket, 'matchmaking:join', {})).ok).toBe(true);
    const leftPromise = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:left');
    const left = await emitAck(mira.socket, 'matchmaking:leave', {});
    expect(left.ok).toBe(true);
    expect((await leftPromise).state).toBe('idle');
    const status = await emitAck(mira.socket, 'matchmaking:status', {});
    expect(status.ok).toBe(true);
    if (status.ok) expect(status.state?.state).toBe('idle');
  });

  it('enforces filters honestly: a topic filter waits for a compatible member', async () => {
    const kai = await connectAs('kai');
    const mira = await connectAs('mira');
    const noah = await connectAs('noah');

    expect((await emitAck(kai.socket, 'matchmaking:join', { filters: {} })).ok).toBe(true);
    const miraJoin = await emitAck(mira.socket, 'matchmaking:join', {
      filters: { topic: 'film', widenIfWaiting: false },
    });
    expect(miraJoin.ok).toBe(true);
    if (miraJoin.ok) {
      expect(miraJoin.state).toMatchObject({ state: 'queued', position: 2 });
    }
    const noMatch = await nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:no_match');
    expect(noMatch.message).toMatch(/Keep waiting or widen/);
    // Kai (no film interest) is still waiting and mira is not matched with kai.
    const queueCount = await db.execute(sql`select count(*)::int as count from matchmaking_queue`);
    expect((queueCount as unknown as { rows: Array<{ count: number }> }).rows[0]?.count).toBe(2);

    // Kai leaves; the next member with the topic (Noah has Film) satisfies Mira's filter.
    expect((await emitAck(kai.socket, 'matchmaking:leave', {})).ok).toBe(true);
    const miraMatched = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:matched');
    const noahMatched = nextEvent<Record<string, unknown>>(noah.socket, 'matchmaking:matched');
    const noahJoin = await emitAck(noah.socket, 'matchmaking:join', { filters: {} });
    expect(noahJoin.ok).toBe(true);
    const [m, n] = await Promise.all([miraMatched, noahMatched]);
    expect((m.peer as { username: string }).username).toBe('noah');
    expect((n.peer as { username: string }).username).toBe('mira');
  }, 10_000);

  it('relaxes restrictive filters after the widen delay when widenIfWaiting is on', async () => {
    const mira = await connectAs('mira');
    const noah = await connectAs('noah');
    const miraJoin = await emitAck(mira.socket, 'matchmaking:join', {
      filters: { language: 'es', widenIfWaiting: true },
    });
    expect(miraJoin.ok).toBe(true);
    await wait(500);
    const miraMatched = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:matched');
    const noahMatched = nextEvent<Record<string, unknown>>(noah.socket, 'matchmaking:matched');
    expect((await emitAck(noah.socket, 'matchmaking:join', { filters: {} })).ok).toBe(true);
    const [m] = await Promise.all([miraMatched, noahMatched]);
    expect((m.peer as { username: string }).username).toBe('noah');
    expect((m.filters as { language: string | null }).language).toBeNull();
  });

  it('times out a waiting member and clears the queue', async () => {
    const mira = await connectAs('mira');
    expect((await emitAck(mira.socket, 'matchmaking:join', {})).ok).toBe(true);
    const timeout = await nextEvent<Record<string, unknown>>(
      mira.socket,
      'matchmaking:timeout',
      5000,
    );
    expect(timeout.reason).toBe('timeout');
    const status = await emitAck(mira.socket, 'matchmaking:status', {});
    if (status.ok) expect(status.state?.state).toBe('idle');
  }, 8000);

  it('enforces the daily skip limit, ends the match as skipped and requeues the skipper', async () => {
    const { mira, noah, miraMatched, noahMatched } = await matchPair();
    const matchId = String(miraMatched.matchId);
    const noahEnded = nextEvent<Record<string, unknown>>(noah.socket, 'matchmaking:ended');
    const noahCallEnded = nextEvent<Record<string, unknown>>(noah.socket, 'call.ended');

    const skip = await emitAck(mira.socket, 'matchmaking:skip', { matchId });
    expect(skip.ok).toBe(true);
    if (skip.ok) {
      expect(skip.requeued).toBe(true);
      expect(skip.skippedToday).toBe(1);
      expect(skip.skipLimit).toBe(1);
    }
    expect((await noahEnded).outcome).toBe('skipped');
    expect((await noahCallEnded).reason).toBe('skipped');
    const row = await matchRow(matchId);
    expect(row?.status).toBe('skipped');
    expect(row?.endedReason).toBe('skipped');
    expect(row?.initiatorId).toBe(SEED_IDS.users.mira);

    // Mira is waiting again and matches with kai (not noah, who is avoided).
    const kai = await connectAs('kai');
    const miraMatchedAgain = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:matched');
    const kaiMatched = nextEvent<Record<string, unknown>>(kai.socket, 'matchmaking:matched');
    expect((await emitAck(kai.socket, 'matchmaking:join', {})).ok).toBe(true);
    const [m2] = await Promise.all([miraMatchedAgain, kaiMatched]);
    expect((m2.peer as { username: string }).username).toBe('kai');

    const secondSkip = await emitAck(mira.socket, 'matchmaking:skip', {
      matchId: String(m2.matchId),
    });
    expect(secondSkip.ok).toBe(false);
    if (!secondSkip.ok) expect(secondSkip.error.code).toBe('RATE_LIMITED');
    // Rejected skip did not end the active match.
    expect((await matchRow(String(m2.matchId)))?.status).toBe('active');
    void noah;
    void noahMatched;
  });

  it('records completed on hangup after the call was accepted', async () => {
    const { mira, noah, miraMatched, noahMatched } = await matchPair();
    const matchId = String(miraMatched.matchId);
    const callId = String(noahMatched.callId);
    const accept = await emitAck(noah.socket, 'call.accept', { callId });
    expect(accept.ok).toBe(true);
    const noahEndedMatch = nextEvent<Record<string, unknown>>(noah.socket, 'matchmaking:ended');
    const noahCallEnded = nextEvent<Record<string, unknown>>(noah.socket, 'call.ended');
    expect((await emitAck(mira.socket, 'call.hangup', { callId })).ok).toBe(true);
    expect((await noahCallEnded).reason).toBe('hangup');
    expect((await noahEndedMatch).outcome).toBe('completed');
    expect((await matchRow(matchId))?.endedReason).toBe('completed');
  });

  it('records peer_left on an unrecovered disconnect and notifies the peer', async () => {
    const second = await matchPair();
    const matchId = String(second.miraMatched.matchId);
    const callId = String(second.noahMatched.callId);
    expect((await emitAck(second.noah.socket, 'call.accept', { callId })).ok).toBe(true);
    const peerEnded = nextEvent<Record<string, unknown>>(second.noah.socket, 'call.ended');
    const peerMatchEnded = nextEvent<Record<string, unknown>>(
      second.noah.socket,
      'matchmaking:ended',
    );
    second.mira.socket.disconnect();
    expect((await peerEnded).reason).toBe('peer_left');
    expect((await peerMatchEnded).outcome).toBe('peer_left');
    const row = await matchRow(matchId);
    expect(row?.endedReason).toBe('peer_left');
  });

  it('restores an active match and call on reconnect within the grace window', async () => {
    const { mira, noah, miraMatched, noahMatched } = await matchPair();
    const callId = String(noahMatched.callId);
    expect((await emitAck(noah.socket, 'call.accept', { callId })).ok).toBe(true);
    noah.socket.disconnect();
    await wait(60);
    const refreshed = await connectSocket(noah.cookieHeader);
    await nextEvent(refreshed, 'hello');
    const active = await nextEvent<Record<string, unknown>>(refreshed, 'call.active');
    expect(active.callId).toBe(callId);
    expect(active.status).toBe('accepted');
    const statusAck = await emitAck(refreshed, 'matchmaking:status', {});
    expect(statusAck.ok).toBe(true);
    if (statusAck.ok) {
      expect(statusAck.state).toMatchObject({ state: 'matched', matchId: miraMatched.matchId });
    }
    const row = await matchRow(String(miraMatched.matchId));
    expect(row?.status).toBe('active');
    void mira;
  });

  it('never matches blocked members in either direction', async () => {
    await db
      .insert(blocks)
      .values({ blockerId: SEED_IDS.users.noah, blockedId: SEED_IDS.users.mira });
    const mira = await connectAs('mira');
    const noah = await connectAs('noah');
    expect((await emitAck(mira.socket, 'matchmaking:join', {})).ok).toBe(true);
    const noahJoin = await emitAck(noah.socket, 'matchmaking:join', {});
    expect(noahJoin.ok).toBe(true);
    if (noahJoin.ok) expect(noahJoin.state).toMatchObject({ state: 'queued', position: 2 });
    await wait(150);
    expect(await db.select().from(matches)).toHaveLength(0);
  });

  it('rejects banned, suspended and matchmaking-restricted members', async () => {
    await pool.query(
      `insert into account_restrictions (user_id, type, scopes, reason)
       values ($1, 'feature_restriction', array['matchmaking'], 'test restriction')`,
      [SEED_IDS.users.kai],
    );
    const kai = await connectAs('kai');
    const denied = await emitAck(kai.socket, 'matchmaking:join', {});
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error.code).toBe('FORBIDDEN');

    const noah = await connectAs('noah');
    await pool.query("update users set status = 'suspended' where id = $1", [SEED_IDS.users.noah]);
    const suspended = await emitAck(noah.socket, 'matchmaking:join', {});
    expect(suspended.ok).toBe(false);
    if (!suspended.ok) expect(['FORBIDDEN', 'UNAUTHENTICATED']).toContain(suspended.error.code);
  });

  it('expires a stale active match through the sweeper', async () => {
    const { mira, noah, miraMatched, noahMatched } = await matchPair();
    expect(
      (await emitAck(noah.socket, 'call.accept', { callId: String(noahMatched.callId) })).ok,
    ).toBe(true);
    const endedPromise = nextEvent<Record<string, unknown>>(mira.socket, 'matchmaking:ended', 6000);
    const ended = await endedPromise;
    expect(ended.outcome).toBe('expired');
    const row = await matchRow(String(miraMatched.matchId));
    expect(row?.status).toBe('expired');
    expect(row?.endedReason).toBe('expired');
    void noah;
  }, 12_000);
});

describe('matchmaking concurrency against real PostgreSQL', () => {
  it('pairs many concurrent joins with no duplicate match, self-match or double queue', async () => {
    const members = await Promise.all(
      Array.from({ length: 12 }, (_, index) => seedMember(`c${String(index).padStart(2, '0')}`)),
    );
    const { createMatchmakingService } = await import('../services/matchmaking-service.js');
    const service = createMatchmakingService({
      db,
      options: {
        queueTimeoutMs: 60_000,
        noMatchAfterMs: 60_000,
        widenAfterMs: 60_000,
        disconnectGraceMs: 60_000,
        matchTtlMs: 60_000,
        skipDailyLimit: 5,
        avoidWindowMs: 60_000,
        escalationWindowMs: 3_600_000,
        avgMatchSeconds: 15,
      },
    });
    const results = await Promise.all(
      members.map((member) => service.join(member.id, { widenIfWaiting: false })),
    );
    const pairs = results.map((result) => result.pair).filter((pair) => pair !== null);
    expect(pairs).toHaveLength(6);
    const seen = new Set<string>();
    for (const pair of pairs) {
      expect(pair.matchId).toBeTruthy();
      expect(pair.call.id).toBeTruthy();
      const participants = pair.payloads.map((entry) => entry.userId);
      expect(participants[0]).not.toBe(participants[1]);
      for (const participant of participants) {
        expect(seen.has(participant)).toBe(false);
        seen.add(participant);
      }
    }
    expect(seen.size).toBe(12);

    const activeMatches = await db.select().from(matches).where(eq(matches.status, 'active'));
    expect(activeMatches).toHaveLength(6);
    for (const row of activeMatches) {
      expect(row.userAId).not.toBe(row.userBId);
    }
    const queueRows = await db.execute(sql`select count(*)::int as count from matchmaking_queue`);
    expect((queueRows as unknown as { rows: Array<{ count: number }> }).rows[0]?.count).toBe(0);
    const activeCalls = await db.execute(
      sql`select count(*)::int as count from calls where status in ('ringing', 'accepted') and caller_id in (select id from users where email like 'mm-%@kismet.local')`,
    );
    expect((activeCalls as unknown as { rows: Array<{ count: number }> }).rows[0]?.count).toBe(6);

    // Concurrent duplicate joins for one new member: exactly one succeeds.
    const solo = await seedMember('solo');
    const double = await Promise.allSettled([
      service.join(solo.id, { widenIfWaiting: false }),
      service.join(solo.id, { widenIfWaiting: false }),
    ]);
    const fulfilled = double.filter((item) => item.status === 'fulfilled');
    const rejected = double.filter((item) => item.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = (rejected[0] as PromiseRejectedResult).reason as MatchmakingError;
    expect(reason.code).toBe('ALREADY_QUEUED');
  }, 30_000);

  it('never matches a pair that has a block even under concurrent joins', async () => {
    const a = await seedMember('blocka');
    const b = await seedMember('blockb');
    await db.insert(blocks).values({ blockerId: b.id, blockedId: a.id });
    const { createMatchmakingService } = await import('../services/matchmaking-service.js');
    const service = createMatchmakingService({ db, options: { widenAfterMs: 60_000 } });
    const results = await Promise.all([
      service.join(a.id, { widenIfWaiting: false }),
      service.join(b.id, { widenIfWaiting: false }),
    ]);
    expect(results.every((result) => result.pair === null)).toBe(true);
    expect(
      await db
        .select()
        .from(matches)
        .where(
          sql`(${matches.userAId} = ${a.id} and ${matches.userBId} = ${b.id}) or (${matches.userAId} = ${b.id} and ${matches.userBId} = ${a.id})`,
        ),
    ).toHaveLength(0);
    await db.delete(blocks).where(and(eq(blocks.blockerId, b.id), eq(blocks.blockedId, a.id)));
  }, 20_000);
});
