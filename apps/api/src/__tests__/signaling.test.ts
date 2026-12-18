import { createHmac } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { calls, createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type { SignalingAck } from '@kismet/realtime';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';
const TURN_SECRET = 'test-turn-secret-0123456789';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;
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
    UPLOAD_DIR: '/tmp/kismet-signaling-test-uploads',
    STUN_URLS: 'stun:stun.example.test:3478',
    TURN_URLS: 'turn:turn.example.test:3478?transport=udp',
    TURN_STATIC_AUTH_SECRET: TURN_SECRET,
    // ICE_TRANSPORT_POLICY is left at its default on purpose: it must be relay-only.
  });
}

beforeAll(async () => {
  embedded = await startEmbeddedDatabase();
  pool = createDatabasePool({ connectionString: embedded.connectionString, max: 5 });
  await runMigrations(pool);
  await seedDatabase(createDb(pool));
  built = await buildApp({
    config: testConfig(),
    pool,
    logger: false,
    signaling: {
      ringTimeoutMs: 600,
      disconnectGraceMs: 350,
      limits: {
        eventsPerWindow: 1000,
        eventsWindowMs: 10_000,
        invitesPerWindow: 100,
        invitesWindowMs: 60_000,
        icePerWindow: 60,
        iceWindowMs: 10_000,
      },
    },
  });
  app = built.app;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('No listen address');
  baseUrl = `http://127.0.0.1:${address.port}`;
}, 180_000);

afterEach(async () => {
  for (const socket of openSockets.splice(0)) socket.close();
  await pool.query("update calls set status = 'ended', ended_at = now() where status <> 'ended'");
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await embedded.stop();
}, 60_000);

interface Session {
  cookieHeader: string;
  csrf: string;
}

function sessionFrom(response: LightMyRequestResponse): Session {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  const cookieHeader = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
  return { cookieHeader, csrf: cookies.kismet_csrf ?? '' };
}

async function login(email: string): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'signaling-test' },
    payload: { email, password: DEMO_PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return sessionFrom(response);
}

function connectSocket(cookieHeader?: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = io(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: cookieHeader ? { Cookie: cookieHeader, Origin: ORIGIN } : { Origin: ORIGIN },
    });
    const inbox: Inbox = { queues: new Map(), waiters: new Map() };
    inboxes.set(socket, inbox);
    // Record every server event from the moment the socket is created, so events emitted
    // immediately on connection (`hello`, `call.active`) are never missed by a test.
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

function emitAck(socket: Socket, event: string, payload: unknown): Promise<SignalingAck> {
  return new Promise((resolve) => {
    socket.timeout(4000).emit(event, payload, (error: Error | null, response: SignalingAck) => {
      if (error) {
        resolve({ ok: false, error: { code: 'TIMEOUT', message: 'timed out' } });
      } else {
        resolve(response);
      }
    });
  });
}

function nextEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  timeoutMs = 4000,
): Promise<T> {
  const inbox = inboxes.get(socket);
  if (!inbox) return Promise.reject(new Error('Socket was not created by connectSocket'));
  const queued = inbox.queues.get(event);
  if (queued && queued.length > 0) {
    return Promise.resolve(queued.shift() as T);
  }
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

const OFFER_SDP = { type: 'offer' as const, sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n' };
const ANSWER_SDP = { type: 'answer' as const, sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\n' };

async function establishedCall() {
  const mira = await login('mira@kismet.local');
  const noah = await login('noah@kismet.local');
  const kai = await login('kai@kismet.local');
  const miraSocket = await connectSocket(mira.cookieHeader);
  const noahSocket = await connectSocket(noah.cookieHeader);
  const kaiSocket = await connectSocket(kai.cookieHeader);
  const incoming = nextEvent(noahSocket, 'call.incoming');
  const invite = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'noah' });
  expect(invite.ok).toBe(true);
  if (!invite.ok || !invite.callId) throw new Error('Invite did not return a call id');
  const callId = invite.callId;
  await incoming;
  const accepted = nextEvent(miraSocket, 'call.accepted');
  const accept = await emitAck(noahSocket, 'call.accept', { callId });
  expect(accept.ok).toBe(true);
  await accepted;
  return { mira, noah, kai, miraSocket, noahSocket, kaiSocket, callId };
}

async function callRow(callId: string) {
  const [row] = await built.ctx.db.select().from(calls).where(eq(calls.id, callId)).limit(1);
  return row;
}

describe('socket handshake authentication', () => {
  it('rejects a socket without a session cookie', async () => {
    await expect(connectSocket()).rejects.toThrow(/unauthorized/);
  });

  it('rejects a socket with an invalid session cookie', async () => {
    await expect(connectSocket('kismet_session=not-a-real-session')).rejects.toThrow(
      /unauthorized/,
    );
  });

  it('accepts a socket with a valid session cookie', async () => {
    const mira = await login('mira@kismet.local');
    const socket = await connectSocket(mira.cookieHeader);
    const hello = await nextEvent<{ username: string }>(socket, 'hello');
    expect(hello.username).toBe('mira');
  });
});

describe('1:1 call signaling', () => {
  it('runs invite, accept, offer, answer, ICE and hangup between the two participants', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const miraSocket = await connectSocket(mira.cookieHeader);
    const noahSocket = await connectSocket(noah.cookieHeader);

    const incomingPromise = nextEvent<{ callId: string; from: { username: string } }>(
      noahSocket,
      'call.incoming',
    );
    const invite = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'noah' });
    expect(invite.ok).toBe(true);
    if (!invite.ok || !invite.callId) throw new Error('Invite did not return a call id');
    const callId = invite.callId;
    const incoming = await incomingPromise;
    expect(incoming.callId).toBe(callId);
    expect(incoming.from.username).toBe('mira');
    expect((await callRow(callId))?.status).toBe('ringing');

    const acceptedPromise = nextEvent(miraSocket, 'call.accepted');
    expect((await emitAck(noahSocket, 'call.accept', { callId })).ok).toBe(true);
    expect(await acceptedPromise).toEqual({ callId });
    expect((await callRow(callId))?.status).toBe('accepted');

    const offerPromise = nextEvent<{ callId: string; sdp: { type: string; sdp: string } }>(
      noahSocket,
      'call.offer',
    );
    expect((await emitAck(miraSocket, 'call.offer', { callId, sdp: OFFER_SDP })).ok).toBe(true);
    const offer = await offerPromise;
    expect(offer.callId).toBe(callId);
    expect(offer.sdp.type).toBe('offer');

    const answerPromise = nextEvent(miraSocket, 'call.answer');
    expect((await emitAck(noahSocket, 'call.answer', { callId, sdp: ANSWER_SDP })).ok).toBe(true);
    expect(await answerPromise).toMatchObject({ callId, sdp: { type: 'answer' } });

    const icePromise = nextEvent<{ candidate: { candidate: string } }>(noahSocket, 'call.ice');
    const ice = {
      candidate: 'candidate:1 1 udp 2122260223 192.0.2.1 54400 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };
    expect((await emitAck(miraSocket, 'call.ice', { callId, candidate: ice })).ok).toBe(true);
    expect((await icePromise).candidate.candidate).toContain('candidate:1');

    const endedPromise = nextEvent<{ callId: string; reason: string }>(miraSocket, 'call.ended');
    expect((await emitAck(noahSocket, 'call.hangup', { callId })).ok).toBe(true);
    expect(await endedPromise).toEqual({ callId, reason: 'hangup' });
    const row = await callRow(callId);
    expect(row?.status).toBe('ended');
    expect(row?.endedReason).toBe('hangup');
    expect(row?.endedAt).not.toBeNull();
  });

  it('forbids signaling for a call the user is not part of', async () => {
    const { kaiSocket, callId } = await establishedCall();

    for (const [event, payload] of [
      ['call.accept', { callId }],
      ['call.reject', { callId }],
      ['call.cancel', { callId }],
      ['call.rejoin', { callId }],
      ['call.hangup', { callId }],
      [
        'call.ice',
        { callId, candidate: { candidate: 'candidate:1 1 udp 1 192.0.2.1 1 typ host' } },
      ],
    ] as const) {
      const ack = await emitAck(kaiSocket, event, payload);
      expect(ack.ok, event).toBe(false);
      if (!ack.ok) expect(ack.error.code, event).toBe('FORBIDDEN');
    }
    const offerAck = await emitAck(kaiSocket, 'call.offer', { callId, sdp: OFFER_SDP });
    expect(offerAck.ok).toBe(false);
    if (!offerAck.ok) expect(offerAck.error.code).toBe('FORBIDDEN');
    const answerAck = await emitAck(kaiSocket, 'call.answer', { callId, sdp: ANSWER_SDP });
    expect(answerAck.ok).toBe(false);
    if (!answerAck.ok) expect(answerAck.error.code).toBe('FORBIDDEN');

    // The victim's call record is untouched by the rejected signals.
    expect((await callRow(callId))?.status).toBe('accepted');
  });

  it('enforces the role rules: caller cannot answer, callee cannot offer', async () => {
    const { miraSocket, noahSocket, callId } = await establishedCall();

    const callerAnswer = await emitAck(miraSocket, 'call.answer', { callId, sdp: ANSWER_SDP });
    expect(callerAnswer.ok).toBe(false);
    if (!callerAnswer.ok) expect(callerAnswer.error.code).toBe('FORBIDDEN');

    const calleeOffer = await emitAck(noahSocket, 'call.offer', { callId, sdp: OFFER_SDP });
    expect(calleeOffer.ok).toBe(false);
    if (!calleeOffer.ok) expect(calleeOffer.error.code).toBe('FORBIDDEN');

    const callerAccept = await emitAck(miraSocket, 'call.accept', { callId });
    expect(callerAccept.ok).toBe(false);
    if (!callerAccept.ok) expect(callerAccept.error.code).toBe('FORBIDDEN');

    // Callee cannot cancel; caller cannot reject.
    const calleeCancel = await emitAck(noahSocket, 'call.cancel', { callId });
    expect(calleeCancel.ok).toBe(false);
    if (!calleeCancel.ok) expect(calleeCancel.error.code).toBe('FORBIDDEN');
    const callerReject = await emitAck(miraSocket, 'call.reject', { callId });
    expect(callerReject.ok).toBe(false);
    if (!callerReject.ok) expect(callerReject.error.code).toBe('FORBIDDEN');
  });

  it('validates every signaling payload', async () => {
    const { miraSocket, noahSocket, callId } = await establishedCall();

    const badInvite = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'Bad Name!' });
    expect(badInvite.ok).toBe(false);
    if (!badInvite.ok) expect(badInvite.error.code).toBe('VALIDATION_ERROR');

    for (const [event, payload] of [
      ['call.accept', { callId: 'not-a-uuid' }],
      ['call.accept', null],
      ['call.offer', { callId, sdp: { type: 'answer', sdp: 'x' } }],
      ['call.offer', { callId, sdp: { type: 'offer', sdp: '' } }],
      ['call.answer', { callId, sdp: { type: 'offer', sdp: 'x' } }],
      ['call.ice', { callId, candidate: { candidate: 'x'.repeat(5000) } }],
      ['call.ice', { callId, candidate: { candidate: '' } }],
      ['call.hangup', { callId: 42 }],
    ] as const) {
      const ack = await emitAck(event === 'call.offer' ? miraSocket : noahSocket, event, payload);
      expect(ack.ok, event).toBe(false);
      if (!ack.ok) expect(ack.error.code, event).toBe('VALIDATION_ERROR');
    }
    expect((await callRow(callId))?.status).toBe('accepted');
  });

  it('prevents self-invites, unknown members and busy members', async () => {
    const mira = await login('mira@kismet.local');
    const miraSocket = await connectSocket(mira.cookieHeader);

    const self = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'mira' });
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error.code).toBe('VALIDATION_ERROR');

    const missing = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'nobody_here' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND');

    const first = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'noah' });
    expect(first.ok).toBe(true);
    const noah = await login('noah@kismet.local');
    const noahSocket = await connectSocket(noah.cookieHeader);
    await nextEvent(noahSocket, 'call.incoming');
    const second = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'kai' });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.error.code).toBe('CONFLICT');
  });

  it('rate limits invites per member', async () => {
    const kai = await login('kai@kismet.local');
    const kaiSocket = await connectSocket(kai.cookieHeader);
    let limited = false;
    for (let index = 0; index < 105; index += 1) {
      const ack = await emitAck(kaiSocket, 'call.invite', { calleeUsername: 'nobody_here' });
      if (!ack.ok && ack.error.code === 'RATE_LIMITED') {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });

  it('ends a ringing call with no_answer after the ring timeout', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const miraSocket = await connectSocket(mira.cookieHeader);
    const noahSocket = await connectSocket(noah.cookieHeader);
    const incoming = nextEvent<{ callId: string }>(noahSocket, 'call.incoming');
    const invite = await emitAck(miraSocket, 'call.invite', { calleeUsername: 'noah' });
    expect(invite.ok).toBe(true);
    const { callId } = await incoming;
    const ended = await nextEvent<{ callId: string; reason: string }>(miraSocket, 'call.ended');
    expect(ended).toEqual({ callId, reason: 'no_answer' });
    const row = await callRow(callId);
    expect(row?.status).toBe('ended');
    expect(row?.endedReason).toBe('no_answer');
  });

  it('ends the call cleanly when a participant disconnects without returning', async () => {
    const { noahSocket, miraSocket, callId } = await establishedCall();
    const endedPromise = nextEvent<{ callId: string; reason: string }>(miraSocket, 'call.ended');
    noahSocket.disconnect();
    const ended = await endedPromise;
    expect(ended).toEqual({ callId, reason: 'peer_left' });
    expect((await callRow(callId))?.endedReason).toBe('peer_left');
  });

  it('restores an accepted call after a page refresh within the grace period', async () => {
    const { noah, noahSocket, miraSocket, callId } = await establishedCall();
    noahSocket.disconnect();

    // Reconnect before the grace timeout expires: the server sends the active call back.
    const refreshed = await connectSocket(noah.cookieHeader);
    const active = await nextEvent<{
      callId: string;
      role: string;
      status: string;
      peer: { username: string };
    }>(refreshed, 'call.active');
    expect(active.callId).toBe(callId);
    expect(active.role).toBe('callee');
    expect(active.status).toBe('accepted');
    expect(active.peer.username).toBe('mira');

    await wait(500);
    expect((await callRow(callId))?.status).toBe('accepted');

    const rejoined = nextEvent<{ callId: string; from: string }>(miraSocket, 'call.peer_rejoined');
    const rejoinAck = await emitAck(refreshed, 'call.rejoin', { callId });
    expect(rejoinAck.ok).toBe(true);
    const event = await rejoined;
    expect(event.callId).toBe(callId);

    const ended = nextEvent<{ reason: string }>(miraSocket, 'call.ended');
    expect((await emitAck(refreshed, 'call.hangup', { callId })).ok).toBe(true);
    expect((await ended).reason).toBe('hangup');
  });

  it('ends calls and disconnects sockets when the session is revoked', async () => {
    const { mira, noahSocket, miraSocket, callId } = await establishedCall();
    const endedPromise = nextEvent<{ callId: string; reason: string }>(noahSocket, 'call.ended');
    const disconnected = new Promise<void>((resolve) =>
      miraSocket.on('disconnect', () => resolve()),
    );

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        origin: ORIGIN,
        cookie: mira.cookieHeader,
        'x-csrf-token': mira.csrf,
      },
    });
    expect(logout.statusCode).toBe(200);
    expect(await endedPromise).toEqual({ callId, reason: 'session_ended' });
    await disconnected;
    expect((await callRow(callId))?.endedReason).toBe('session_ended');
  });

  it('sweeps sockets whose session expired or was revoked elsewhere', async () => {
    const { miraSocket, noahSocket, callId } = await establishedCall();
    const endedPromise = nextEvent<{ callId: string; reason: string }>(miraSocket, 'call.ended');

    // Revoke noah's session directly in the database, simulating expiry while connected.
    await pool.query(
      `update sessions set revoked_at = now(), revoke_reason = 'expired'
       where user_id = (select id from users where username = 'noah') and revoked_at is null`,
    );

    // The next signal from the stale socket fails and ends the call.
    const stale = await emitAck(noahSocket, 'call.ice', {
      callId,
      candidate: { candidate: 'candidate:1 1 udp 1 192.0.2.1 1 typ host' },
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error.code).toBe('UNAUTHENTICATED');
    expect(await endedPromise).toEqual({ callId, reason: 'session_expired' });
    expect((await callRow(callId))?.endedReason).toBe('session_expired');
  });
});

describe('GET /api/v1/rtc/ice-servers', () => {
  it('requires authentication', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/rtc/ice-servers' });
    expect(response.statusCode).toBe(401);
  });

  it('returns relay-only ICE config with short-lived TURN credentials', async () => {
    const mira = await login('mira@kismet.local');
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/rtc/ice-servers',
      headers: { cookie: mira.cookieHeader },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    const data = response.json().data as {
      iceServers: Array<{ urls: string[]; username?: string; credential?: string }>;
      iceTransportPolicy: string;
      ttlSeconds: number;
    };
    expect(data.iceTransportPolicy).toBe('relay');
    expect(data.ttlSeconds).toBe(3600);
    expect(data.iceServers).toHaveLength(2);
    expect(data.iceServers[0]).toEqual({ urls: ['stun:stun.example.test:3478'] });
    const turn = data.iceServers[1];
    expect(turn?.urls).toEqual(['turn:turn.example.test:3478?transport=udp']);
    expect(turn?.username).toMatch(/^\d+:u[0-9a-f]{12}$/);
    // The credential must match coturn's REST scheme (HMAC-SHA1 over the username).
    const expected = createHmac('sha1', TURN_SECRET)
      .update(turn?.username ?? '')
      .digest('base64');
    expect(turn?.credential).toBe(expected);
    // The static secret never appears in the response.
    expect(response.body).not.toContain(TURN_SECRET);
  });

  it('does not leak TURN credentials to other requests', async () => {
    const mira = await login('mira@kismet.local');
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/me',
      headers: { cookie: mira.cookieHeader },
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toContain('turn.example.test');
  });
});
