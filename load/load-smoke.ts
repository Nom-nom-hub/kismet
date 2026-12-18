import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { io, type Socket } from 'socket.io-client';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase, SEED_IDS } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import { buildApp, type KismetApp } from '../apps/api/src/app.js';

/**
 * Kismet Phase 10 in-process load smoke test (real HTTP + Socket.IO + PostgreSQL).
 *
 * Run: npm run load:smoke -- --out docs/PHASE10_LOAD_REPORT.json
 *
 * Everything runs against one API process backed by an embedded PostgreSQL on the same
 * machine, with no Redis, so numbers are a single-node baseline, not a capacity guarantee.
 * Scenarios: auth logins, authenticated reads, WebSocket connections, concurrent
 * matchmaking, direct message delivery, room membership and chat, 1:1 call signaling.
 */

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';
const TIMEOUT_MS = 10_000;

interface Stats {
  count: number;
  errors: number;
  minMs: number;
  meanMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function stats(samples: number[], errors = 0): Stats {
  const sorted = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / (samples.length || 1);
  return {
    count: samples.length,
    errors,
    minMs: round(sorted[0] ?? 0),
    meanMs: round(mean),
    p50Ms: round(percentile(sorted, 50)),
    p95Ms: round(percentile(sorted, 95)),
    p99Ms: round(percentile(sorted, 99)),
    maxMs: round(sorted[sorted.length - 1] ?? 0),
  };
}

async function runPool<T>(
  total: number,
  concurrency: number,
  task: (index: number) => Promise<T>,
): Promise<T[]> {
  const results: T[] = new Array(total);
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= total) return;
      results[index] = await task(index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
  return results;
}

interface LoadUser {
  id: string;
  username: string;
  email: string;
  cookieHeader: string;
  csrf: string;
}

interface Inbox {
  queues: Map<string, unknown[]>;
  waiters: Map<string, Array<(value: unknown) => void>>;
}
const inboxes = new WeakMap<Socket, Inbox>();

function connectSocket(
  baseUrl: string,
  cookieHeader: string,
): Promise<{ socket: Socket; ms: number }> {
  const started = performance.now();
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
    socket.on('connect', () => resolve({ socket, ms: performance.now() - started }));
    socket.on('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

function nextEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const inbox = inboxes.get(socket);
  if (!inbox) return Promise.reject(new Error('Socket missing inbox'));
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

function emitAck<T = { ok: boolean; error?: { code: string }; [key: string]: unknown }>(
  socket: Socket,
  event: string,
  payload: unknown,
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  return new Promise((resolve) => {
    socket.timeout(timeoutMs).emit(event, payload, (error: Error | null, response: T) => {
      if (error) resolve({ ok: false, error: { code: 'TIMEOUT' } } as T);
      else resolve(response);
    });
  });
}

async function main(): Promise<void> {
  const outIndex = process.argv.indexOf('--out');
  const outFile = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;
  let embedded: EmbeddedDatabase | null = null;
  let pool: DatabasePool | null = null;
  let built: KismetApp | null = null;
  const sockets: Socket[] = [];

  try {
    embedded = await startEmbeddedDatabase();
    pool = createDatabasePool({ connectionString: embedded.connectionString, max: 20 });
    await runMigrations(pool);
    await seedDatabase(createDb(pool));
    const config: ServerConfig = loadServerConfig({
      NODE_ENV: 'test',
      DATABASE_URL: embedded.connectionString,
      LOG_LEVEL: 'silent',
      RATE_LIMIT_MAX: '100000',
      AUTH_RATE_LIMIT_MAX: '10000',
      LOGIN_MAX_ATTEMPTS: '100',
      UPLOAD_DIR: '/tmp/kismet-load-uploads',
    });
    built = await buildApp({
      config,
      pool,
      logger: false,
      messaging: {
        rateLimits: { sendsPerWindow: 5000, sendsWindowMs: 10_000 },
        socketLimits: {
          eventsPerWindow: 5000,
          eventsWindowMs: 10_000,
          sendsPerWindow: 5000,
          sendsWindowMs: 10_000,
        },
        sweepIntervalMs: 0,
      },
      rooms: {
        sweepIntervalMs: 0,
        reminderLeadMinutes: 15,
        limits: { chatSendsPerWindow: 5000, chatWindowMs: 10_000 },
        socketLimits: {
          eventsPerWindow: 5000,
          eventsWindowMs: 10_000,
          sendsPerWindow: 5000,
          sendsWindowMs: 10_000,
        },
      },
      signaling: {
        ringTimeoutMs: 30_000,
        disconnectGraceMs: 5_000,
        limits: {
          eventsPerWindow: 5000,
          eventsWindowMs: 10_000,
          invitesPerWindow: 1000,
          invitesWindowMs: 60_000,
          icePerWindow: 5000,
          iceWindowMs: 10_000,
        },
      },
      matchmaking: {
        sweepIntervalMs: 25,
        limits: { eventsPerWindow: 5000, eventsWindowMs: 10_000 },
        options: {
          queueTimeoutMs: 20_000,
          noMatchAfterMs: 5_000,
          widenAfterMs: 2_000,
          disconnectGraceMs: 2_000,
          matchTtlMs: 30_000,
          skipDailyLimit: 50,
          avoidWindowMs: 60_000,
          escalationWindowMs: 3_600_000,
          avgMatchSeconds: 15,
        },
      },
    });
    const app = built.app;
    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('No listen address');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    async function createLoadUser(username: string): Promise<LoadUser> {
      const email = `load-${username}@kismet.local`;
      const userResult = await pool!.query<{ id: string }>(
        `insert into users (email, username, password_hash, date_of_birth, email_verified_at, status)
         select $1, $2, password_hash, date_of_birth, now(), 'active' from users where id = $3
         returning id`,
        [email, username, SEED_IDS.users.mira],
      );
      const id = userResult.rows[0]!.id;
      await pool!.query(
        `insert into profiles (user_id, display_name, country_code, timezone, visibility, discoverable)
         values ($1, $2, 'PT', 'Europe/Lisbon', 'members', true)`,
        [id, `Load ${username}`],
      );
      // Clone the seeded member's preferences so policies match a normally onboarded member.
      const prefColumns = await pool!.query<{ column_name: string }>(
        `select column_name from information_schema.columns
         where table_schema = 'public' and table_name = 'user_preferences' and column_name <> 'user_id'`,
      );
      const cols = prefColumns.rows.map((row) => `"${row.column_name}"`).join(', ');
      await pool!.query(
        `insert into user_preferences (user_id, ${cols})
         select $1, ${cols} from user_preferences where user_id = $2`,
        [id, SEED_IDS.users.mira],
      );
      await pool!.query(
        `insert into user_languages (user_id, language_code, is_primary) values ($1, 'en', true)`,
        [id],
      );
      await pool!.query(
        `insert into user_interests (user_id, interest_id)
         select $1, id from interests where slug = 'film' on conflict do nothing`,
        [id],
      );
      const token = randomBytes(32).toString('hex');
      const csrf = randomBytes(16).toString('hex');
      await pool!.query(
        `insert into sessions (user_id, token_hash, expires_at)
         values ($1, $2, now() + interval '1 day')`,
        [id, createHash('sha256').update(token, 'utf8').digest('hex')],
      );
      return {
        id,
        username,
        email,
        cookieHeader: `kismet_session=${token}; kismet_csrf=${csrf}`,
        csrf,
      };
    }

    async function api(
      user: LoadUser,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<{ status: number; json: Record<string, unknown> }> {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          origin: ORIGIN,
          cookie: user.cookieHeader,
          ...(method === 'GET'
            ? {}
            : {
                'x-csrf-token': user.csrf,
                ...(body === undefined ? {} : { 'content-type': 'application/json' }),
              }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      return { status: response.status, json };
    }

    const users: LoadUser[] = [];
    for (let i = 0; i < 8; i += 1) users.push(await createLoadUser(`load${i}`));

    const report: Record<string, unknown> = {
      generatedAt: new Date().toISOString(),
      environment: {
        runtime: `Node ${process.version}`,
        apiProcesses: 1,
        database: 'embedded PostgreSQL (same host)',
        redis: 'not configured (in-memory rate limits and queue)',
        embedding: 'single process; numbers are a baseline, not a capacity guarantee',
      },
      scenarios: {},
    };
    const scenarios = report.scenarios as Record<string, unknown>;

    // --- 1. Auth: concurrent logins -------------------------------------------------
    {
      const started = performance.now();
      const results = await runPool(40, 20, async (index) => {
        const t = performance.now();
        const email =
          ['mira', 'noah', 'kai'][index % 3] === 'mira'
            ? 'mira@kismet.local'
            : `${['mira', 'noah', 'kai'][index % 3]}@kismet.local`;
        const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { origin: ORIGIN, 'content-type': 'application/json' },
          body: JSON.stringify({ email, password: DEMO_PASSWORD }),
        });
        await response.text();
        return { ok: response.status === 200, ms: performance.now() - t };
      });
      const elapsed = (performance.now() - started) / 1000;
      const samples = results.filter((r) => r.ok).map((r) => r.ms);
      scenarios.authLogin = {
        requests: 40,
        concurrency: 20,
        successes: samples.length,
        errors: results.length - samples.length,
        elapsedSeconds: round(elapsed),
        requestsPerSecond: round(results.length / elapsed),
        latency: stats(samples, results.length - samples.length),
      };
    }

    // --- 2. Authenticated reads -----------------------------------------------------
    {
      const started = performance.now();
      const results = await runPool(300, 25, async () => {
        const t = performance.now();
        const response = await fetch(`${baseUrl}/api/v1/me`, {
          headers: { cookie: users[0]!.cookieHeader, origin: ORIGIN },
        });
        await response.text();
        return { ok: response.status === 200, ms: performance.now() - t };
      });
      const elapsed = (performance.now() - started) / 1000;
      const samples = results.filter((r) => r.ok).map((r) => r.ms);
      scenarios.authenticatedReads = {
        requests: 300,
        concurrency: 25,
        successes: samples.length,
        errors: results.length - samples.length,
        elapsedSeconds: round(elapsed),
        requestsPerSecond: round(results.length / elapsed),
        latency: stats(samples, results.length - samples.length),
      };
    }

    // --- 3. WebSocket connections + gauges ------------------------------------------
    const primarySockets: Socket[] = [];
    {
      const connectTasks: Array<{ index: number; user: LoadUser }> = [];
      for (let i = 0; i < 24; i += 1)
        connectTasks.push({ index: i, user: users[i % users.length]! });
      const results = await runPool(connectTasks.length, 24, async (i) => {
        const task = connectTasks[i]!;
        try {
          const opened = await connectSocket(baseUrl, task.user.cookieHeader);
          sockets.push(opened.socket);
          await nextEvent(opened.socket, 'hello');
          if (task.index < users.length) primarySockets[task.index] = opened.socket;
          return { ok: true, ms: opened.ms };
        } catch {
          return { ok: false, ms: 0 };
        }
      });
      const samples = results.filter((r) => r.ok).map((r) => r.ms);
      const metricsResponse = await fetch(`${baseUrl}/metrics`);
      const metricsText = await metricsResponse.text();
      const gauge = metricsText.match(/^kismet_ws_connections\s+(\d+)/m)?.[1];
      scenarios.websocketConnections = {
        connections: connectTasks.length,
        concurrency: 24,
        successes: samples.length,
        errors: results.length - samples.length,
        connectLatency: stats(samples, results.length - samples.length),
        reportedWsGauge: gauge ? Number(gauge) : null,
      };
      // Close the extra sockets per user and keep one primary socket per user.
      const primarySet = new Set(primarySockets.filter(Boolean));
      for (const socket of sockets) {
        if (!primarySet.has(socket)) socket.close();
      }
      sockets.length = 0;
      for (const socket of primarySet) sockets.push(socket);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    // --- 4. Concurrent matchmaking ---------------------------------------------------
    const matchedEvents = new Map<string, { matchId: string }>();
    {
      const matchedPromises = users.map((user, index) => {
        const socket = primarySockets[index]!;
        return nextEvent<{ matchId: string }>(socket, 'matchmaking:matched', 15_000).then(
          (event) => {
            matchedEvents.set(user.id, event);
            return event;
          },
        );
      });
      const started = performance.now();
      const joinAcks = await runPool(users.length, users.length, async (index) => {
        const t = performance.now();
        const ack = await emitAck(primarySockets[index]!, 'matchmaking:join', { filters: {} });
        return { ok: ack.ok === true, ms: performance.now() - t };
      });
      const matched = await Promise.all(matchedPromises);
      const elapsedMs = performance.now() - started;
      const samples = joinAcks.filter((a) => a.ok).map((a) => a.ms);
      scenarios.matchmaking = {
        usersQueued: users.length,
        concurrency: users.length,
        joinSuccesses: samples.length,
        joinErrors: joinAcks.length - samples.length,
        pairsMatched: matched.length / 2,
        timeToAllMatchedMs: round(elapsedMs),
        joinAckLatency: stats(samples, joinAcks.length - samples.length),
      };
    }

    // --- 5. Direct message delivery --------------------------------------------------
    const pairA = users[0]!;
    const pairB = users[1]!;
    {
      // Make the pair friends, then open a direct conversation through the real API.
      const request = await api(pairA, 'POST', '/api/v1/friends/requests', {
        username: pairB.username,
      });
      if (request.status !== 201) throw new Error(`Friend request failed: ${request.status}`);
      const incoming = await api(pairB, 'GET', '/api/v1/friends');
      const incomingList = (
        incoming.json.data as { incoming: Array<{ id: string; user: { username: string } }> }
      ).incoming;
      const requestRow = incomingList.find((row) => row.user.username === pairA.username);
      if (!requestRow) throw new Error('Friend request missing');
      const accepted = await api(pairB, 'POST', `/api/v1/friends/requests/${requestRow.id}/accept`);
      if (accepted.status !== 200) throw new Error(`Friend accept failed: ${accepted.status}`);
      const created = await api(pairA, 'POST', '/api/v1/conversations', {
        username: pairB.username,
      });
      if (created.status !== 201 && created.status !== 200) {
        throw new Error(`Conversation create failed: ${created.status}`);
      }
      const conversationId = (created.json.data as { id: string }).id;
      const sender = primarySockets[0]!;
      const receiver = primarySockets[1]!;
      const ackSamples: number[] = [];
      const deliverySamples: number[] = [];
      let errors = 0;
      const total = 60;
      let received = 0;
      const delivered = new Promise<void>((resolve) => {
        receiver.on('message:new', () => {
          received += 1;
          if (received >= total) resolve();
        });
      });
      const started = performance.now();
      for (let i = 0; i < total; i += 1) {
        const sentAt = performance.now();
        const ack = await emitAck(sender, 'message:send', {
          conversationId,
          body: `load message ${i}`,
          clientId: `load-${i}`,
        });
        if (ack.ok) {
          ackSamples.push(performance.now() - sentAt);
          deliverySamples.push(performance.now() - sentAt);
        } else {
          errors += 1;
        }
      }
      await Promise.race([delivered, new Promise((resolve) => setTimeout(resolve, 5000))]);
      const elapsed = (performance.now() - started) / 1000;
      scenarios.directMessages = {
        messages: total,
        delivered: received,
        errors,
        elapsedSeconds: round(elapsed),
        messagesPerSecond: round(total / elapsed),
        ackLatency: stats(ackSamples, errors),
        deliveryLatency: stats(deliverySamples, errors),
      };
    }

    // --- 6. Room membership + room chat ---------------------------------------------
    {
      const created = await api(users[0]!, 'POST', '/api/v1/rooms', {
        name: `Load Room ${randomUUID().slice(0, 8)}`,
        description: 'Load test room',
        category: 'books',
        language: 'en',
        tags: ['load'],
        visibility: 'public',
        capacity: 10,
      });
      if (created.status !== 201)
        throw new Error(`Room create failed: ${created.status} ${JSON.stringify(created.json)}`);
      const roomId = (created.json.data as { id: string }).id;
      const startedJoin = performance.now();
      const joins = await runPool(5, 5, async (index) => {
        const user = users[index + 1]!;
        const t = performance.now();
        const joined = await api(user, 'POST', `/api/v1/rooms/${roomId}/join`, {});
        return { ok: joined.status === 200, ms: performance.now() - t };
      });
      const joinElapsed = (performance.now() - startedJoin) / 1000;
      const joinSamples = joins.filter((j) => j.ok).map((j) => j.ms);
      const owner = primarySockets[0]!;
      const member = primarySockets[1]!;
      const ownerSub = emitAck(owner, 'room:subscribe', { roomId });
      const memberSub = emitAck(member, 'room:subscribe', { roomId });
      const [ownerSubAck, memberSubAck] = await Promise.all([ownerSub, memberSub]);
      const total = 40;
      const ackSamples: number[] = [];
      let errors = 0;
      let received = 0;
      const delivered = new Promise<void>((resolve) => {
        owner.on('room:message:new', () => {
          received += 1;
          if (received >= total) resolve();
        });
      });
      const startedMessages = performance.now();
      for (let i = 0; i < total; i += 1) {
        const sentAt = performance.now();
        const ack = await emitAck(member, 'room:message:send', {
          roomId,
          body: `room load ${i}`,
          clientId: `room-load-${i}`,
        });
        if (ack.ok) ackSamples.push(performance.now() - sentAt);
        else errors += 1;
      }
      await Promise.race([delivered, new Promise((resolve) => setTimeout(resolve, 5000))]);
      const messageElapsed = (performance.now() - startedMessages) / 1000;
      scenarios.roomMembershipAndChat = {
        membersJoined: joinSamples.length,
        joinErrors: joins.length - joinSamples.length,
        joinElapsedSeconds: round(joinElapsed),
        joinLatency: stats(joinSamples, joins.length - joinSamples.length),
        subscribeOk: ownerSubAck.ok === true && memberSubAck.ok === true,
        messages: total,
        delivered: received,
        errors,
        messagesPerSecond: round(total / messageElapsed),
        sendAckLatency: stats(ackSamples, errors),
      };
    }

    // --- 7. 1:1 call signaling (fresh pair not in a match) -------------------------
    {
      const caller = await createLoadUser('loadsig0');
      const callee = await createLoadUser('loadsig1');
      const callerSocket = (await connectSocket(baseUrl, caller.cookieHeader)).socket;
      const calleeSocket = (await connectSocket(baseUrl, callee.cookieHeader)).socket;
      sockets.push(callerSocket, calleeSocket);
      await Promise.all([nextEvent(callerSocket, 'hello'), nextEvent(calleeSocket, 'hello')]);
      const inviteStarted = performance.now();
      const incomingPromise = nextEvent(calleeSocket, 'call.incoming');
      const inviteAck = await emitAck<{ ok: boolean; callId?: string }>(
        callerSocket,
        'call.invite',
        {
          calleeUsername: callee.username,
        },
      );
      const callId = inviteAck.callId;
      if (!inviteAck.ok || !callId)
        throw new Error(`Call invite failed: ${JSON.stringify(inviteAck)}`);
      await incomingPromise;
      const inviteMs = performance.now() - inviteStarted;
      const acceptedPromise = nextEvent(callerSocket, 'call.accepted');
      const acceptStarted = performance.now();
      await emitAck(calleeSocket, 'call.accept', { callId });
      await acceptedPromise;
      const acceptMs = performance.now() - acceptStarted;
      const offerSdp = { type: 'offer' as const, sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n' };
      const answerSdp = { type: 'answer' as const, sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\n' };
      const offerPromise = nextEvent(calleeSocket, 'call.offer');
      const offerStarted = performance.now();
      await emitAck(callerSocket, 'call.offer', { callId, sdp: offerSdp });
      await offerPromise;
      const offerMs = performance.now() - offerStarted;
      const answerPromise = nextEvent(callerSocket, 'call.answer');
      const answerStarted = performance.now();
      await emitAck(calleeSocket, 'call.answer', { callId, sdp: answerSdp });
      await answerPromise;
      const answerMs = performance.now() - answerStarted;
      const iceSamples: number[] = [];
      let iceErrors = 0;
      for (let i = 0; i < 20; i += 1) {
        const icePromise = nextEvent(calleeSocket, 'call.ice');
        const started = performance.now();
        const ack = await emitAck(callerSocket, 'call.ice', {
          callId,
          candidate: {
            candidate: `candidate:${i + 1} 1 udp 2122260223 192.0.2.1 ${54400 + i} typ host`,
            sdpMid: '0',
            sdpMLineIndex: 0,
          },
        });
        if (!ack.ok) iceErrors += 1;
        else {
          await icePromise;
          iceSamples.push(performance.now() - started);
        }
      }
      const endedPromise = nextEvent(callerSocket, 'call.ended');
      const hangupStarted = performance.now();
      await emitAck(calleeSocket, 'call.hangup', { callId });
      await endedPromise;
      const hangupMs = performance.now() - hangupStarted;
      scenarios.callSignaling = {
        inviteToIncomingMs: round(inviteMs),
        acceptToAcceptedMs: round(acceptMs),
        offerToRelayMs: round(offerMs),
        answerToRelayMs: round(answerMs),
        hangupToEndedMs: round(hangupMs),
        iceRelay: stats(iceSamples, iceErrors),
      };
    }

    for (const socket of sockets) socket.close();
    sockets.length = 0;

    if (outFile) {
      const target = resolve(outFile);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`);
    }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    for (const socket of sockets) socket.close();
    if (built) await built.app.close();
    if (pool) await pool.end();
    if (embedded) await embedded.stop();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
