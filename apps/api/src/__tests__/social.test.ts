import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type {
  ConversationListResponse,
  ConversationSummary,
  DiscoveryMetaResponse,
  DiscoveryPeopleResponse,
  FriendListResponse,
  MessageDto,
  MessageListResponse,
  NotificationListResponse,
  RecentlyMetListResponse,
} from '@kismet/shared';
import { buildApp, type KismetApp } from '../app.js';

const ORIGIN = 'http://localhost:3000';
const DEMO_PASSWORD = 'kismet-demo-password';

let embedded: EmbeddedDatabase;
let pool: DatabasePool;
let built: KismetApp;
let app: FastifyInstance;
let baseUrl: string;
const openSockets: Socket[] = [];
const inboxes = new WeakMap<Socket, Inbox>();

interface Inbox {
  queues: Map<string, unknown[]>;
  waiters: Map<string, Array<(value: unknown) => void>>;
}

interface Session {
  cookieHeader: string;
  csrf: string;
  userId: string;
}

function testConfig(): ServerConfig {
  return loadServerConfig({
    NODE_ENV: 'test',
    DATABASE_URL: embedded.connectionString,
    LOG_LEVEL: 'silent',
    RATE_LIMIT_MAX: '100000',
    AUTH_RATE_LIMIT_MAX: '1000',
    UPLOAD_DIR: '/tmp/kismet-social-test-uploads',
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
    messaging: {
      rateLimits: { sendsPerWindow: 500, sendsWindowMs: 10_000 },
      socketLimits: {
        eventsPerWindow: 500,
        eventsWindowMs: 10_000,
        sendsPerWindow: 200,
        sendsWindowMs: 10_000,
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
  await pool.query('delete from conversations');
  await pool.query('delete from notifications');
  await pool.query('delete from recently_met');
  await pool.query('delete from friendships');
  await pool.query('delete from blocks');
  await pool.query('delete from matches');
  await pool.query('delete from reports');
  await pool.query('delete from account_restrictions');
  await pool.query(
    "update calls set status = 'ended', ended_at = now(), ended_reason = 'hangup' where status <> 'ended'",
  );
  await pool.query("delete from users where email like '%@social.test'");
  await pool.query(
    "update users set status = 'active', deleted_at = null, last_active_at = now() where username in ('mira', 'noah', 'kai')",
  );
  await pool.query(
    "update profiles set visibility = 'members', discoverable = true, show_online_status = true, show_recently_met = true where user_id in (select id from users where username in ('mira', 'noah', 'kai'))",
  );
  await pool.query(
    `update user_preferences set dm_policy = 'friends', friend_request_policy = 'everyone',
       room_invite_policy = 'everyone', allow_discovery = true,
       notify_friend_requests = true, notify_messages = true, notify_reconnects = true,
       notify_security = true, notify_moderation = true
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

function sessionFrom(response: LightMyRequestResponse): { cookieHeader: string; csrf: string } {
  const cookies: Record<string, string> = {};
  for (const cookie of response.cookies ?? []) cookies[cookie.name] = cookie.value;
  return {
    cookieHeader: Object.entries(cookies)
      .map(([name, value]) => `${name}=${value}`)
      .join('; '),
    csrf: cookies.kismet_csrf ?? '',
  };
}

async function login(email: string, password = DEMO_PASSWORD): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'social-test' },
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  const base = sessionFrom(response);
  const userId = (response.json() as { data: { user: { id: string } } }).data.user.id;
  return { ...base, userId };
}

async function api(
  session: Session,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<{ status: number; body: Record<string, unknown>; raw: LightMyRequestResponse }> {
  const response = await app.inject({
    method,
    url,
    headers: {
      origin: ORIGIN,
      cookie: session.cookieHeader,
      ...(method === 'GET' ? {} : { 'x-csrf-token': session.csrf }),
    },
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
  });
  const json = response.json() as Record<string, unknown>;
  return {
    status: response.statusCode,
    body: (json.data as Record<string, unknown>) ?? json,
    raw: response,
  };
}

async function userIdFor(username: string): Promise<string> {
  const result = await pool.query<{ id: string }>('select id from users where username = $1', [
    username,
  ]);
  const row = result.rows[0];
  if (!row) throw new Error(`Missing user ${username}`);
  return row.id;
}

async function makeFriends(a: Session, aUsername: string, b: Session, bUsername: string) {
  const sent = await api(a, 'POST', '/api/v1/friends/requests', { username: bUsername });
  expect(sent.status).toBe(201);
  const incoming = await api(b, 'GET', '/api/v1/friends');
  const list = incoming.body as unknown as FriendListResponse;
  const request = list.incoming.find((item) => item.user.username === aUsername);
  if (!request) throw new Error('Friend request missing');
  const accepted = await api(b, 'POST', `/api/v1/friends/requests/${request.id}/accept`);
  expect(accepted.status).toBe(200);
}

async function createUser(
  username: string,
  displayName: string,
  options: {
    countryCode?: string;
    timezone?: string;
    visibility?: string;
    discoverable?: boolean;
    allowDiscovery?: boolean;
    status?: string;
    lastActiveAt?: string;
    languages?: string[];
    interests?: string[];
  } = {},
): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `insert into users (email, username, date_of_birth, email_verified_at, status, last_active_at)
     values ($1, $2, '1992-02-02', now(), $3, $4) returning id`,
    [
      `${username}@social.test`,
      username,
      options.status ?? 'active',
      options.lastActiveAt ?? new Date().toISOString(),
    ],
  );
  const id = result.rows[0]!.id;
  await pool.query(
    `insert into profiles (user_id, display_name, bio, country_code, city, timezone, social_links,
       visibility, discoverable, show_online_status, show_recently_met)
     values ($1, $2, 'Test bio', $3, 'Secretville', $4, '[{"label":"Secret","url":"https://secret.example/x"}]'::jsonb,
       $5::profile_visibility, $6, true, true)`,
    [
      id,
      displayName,
      options.countryCode ?? 'PT',
      options.timezone ?? 'Europe/Lisbon',
      options.visibility ?? 'members',
      options.discoverable ?? true,
    ],
  );
  await pool.query(
    `insert into user_preferences (user_id, dm_policy, allow_discovery, notify_friend_requests, notify_messages)
     values ($1, 'friends', $2, true, true)`,
    [id, options.allowDiscovery ?? true],
  );
  for (const [index, code] of (options.languages ?? ['en']).entries()) {
    await pool.query(
      'insert into user_languages (user_id, language_code, is_primary) values ($1, $2, $3)',
      [id, code, index === 0],
    );
  }
  for (const slug of options.interests ?? []) {
    await pool.query(
      `insert into user_interests (user_id, interest_id)
       select $1, id from interests where slug = $2`,
      [id, slug],
    );
  }
  return id;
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

function nextEvent<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  timeoutMs = 3000,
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

function hasEvent(socket: Socket, event: string): boolean {
  return (inboxes.get(socket)?.queues.get(event)?.length ?? 0) > 0;
}

function emitAck<
  T = { ok: boolean; error?: { code: string; message: string }; [key: string]: unknown },
>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => {
    socket.timeout(4000).emit(event, payload, (error: Error | null, response: T) => {
      if (error) resolve({ ok: false, error: { code: 'TIMEOUT', message: 'timeout' } } as T);
      else resolve(response);
    });
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('friends and blocks', () => {
  it('runs the friend request state machine with notifications', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');

    const self = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'mira' });
    expect(self.status).toBe(400);

    const sent = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' });
    expect(sent.status).toBe(201);
    const requestId = sent.body.id as string;
    const duplicate = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' });
    expect(duplicate.status).toBe(409);

    const noahInbox = await api(noah, 'GET', '/api/v1/friends');
    expect((noahInbox.body as unknown as FriendListResponse).incoming[0]?.user.username).toBe(
      'mira',
    );
    const notifications = await api(noah, 'GET', '/api/v1/notifications');
    expect(
      (notifications.body as unknown as NotificationListResponse).notifications.some(
        (item) => item.type === 'friend_request' && item.actor?.username === 'mira',
      ),
    ).toBe(true);

    const accepted = await api(noah, 'POST', `/api/v1/friends/requests/${requestId}/accept`);
    expect(accepted.status).toBe(200);
    const miraFriends = await api(mira, 'GET', '/api/v1/friends');
    const list = miraFriends.body as unknown as FriendListResponse;
    expect(list.friends.map((friend) => friend.username)).toEqual(['noah']);
    expect(list.friends[0]?.sharedInterests.length).toBeGreaterThan(0);
    const miraNotifications = await api(mira, 'GET', '/api/v1/notifications');
    expect(
      (miraNotifications.body as unknown as NotificationListResponse).notifications.some(
        (item) => item.type === 'friend_accepted',
      ),
    ).toBe(true);

    const remove = await api(mira, 'DELETE', `/api/v1/friends/${await userIdFor('noah')}`);
    expect(remove.status).toBe(200);
    const afterRemove = await api(mira, 'GET', '/api/v1/friends');
    expect((afterRemove.body as unknown as FriendListResponse).friends).toHaveLength(0);

    // Cancel and decline paths.
    const second = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' });
    const cancel = await api(
      mira,
      'DELETE',
      `/api/v1/friends/requests/${second.body.id as string}`,
    );
    expect(cancel.status).toBe(200);
    const third = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' });
    const decline = await api(
      noah,
      'POST',
      `/api/v1/friends/requests/${third.body.id as string}/decline`,
    );
    expect(decline.status).toBe(200);
    const afterDecline = await api(noah, 'GET', '/api/v1/friends');
    expect((afterDecline.body as unknown as FriendListResponse).incoming).toHaveLength(0);
  });

  it('enforces friend request and DM privacy policies', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const kai = await login('kai@kismet.local');

    const nobody = await api(noah, 'PATCH', '/api/v1/me/privacy', {
      friendRequestPolicy: 'nobody',
    });
    expect(nobody.status).toBe(200);
    expect((await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' })).status).toBe(
      403,
    );

    await api(noah, 'PATCH', '/api/v1/me/privacy', { friendRequestPolicy: 'everyone' });
    // Kai becomes a mutual friend of Mira and Noah, then Noah restricts requests again.
    await makeFriends(kai, 'kai', mira, 'mira');
    await makeFriends(kai, 'kai', noah, 'noah');
    await api(noah, 'PATCH', '/api/v1/me/privacy', { friendRequestPolicy: 'mutual_friends' });
    const mutualRequest = await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' });
    expect(mutualRequest.status).toBe(201);
    const noahFriends = await api(noah, 'GET', '/api/v1/friends');
    const request = (noahFriends.body as unknown as FriendListResponse).incoming[0];
    await api(noah, 'POST', `/api/v1/friends/requests/${request!.id}/accept`);

    // Mutual friends respect privacy: private mutual friends are not listed.
    const mutualVisible = await api(
      mira,
      'GET',
      `/api/v1/friends/${await userIdFor('noah')}/mutual`,
    );
    expect(
      (mutualVisible.body as { mutualFriends: Array<{ username: string }> }).mutualFriends.map(
        (person) => person.username,
      ),
    ).toContain('kai');
    await api(kai, 'PATCH', '/api/v1/me/privacy', { visibility: 'private' });
    const mutualHidden = await api(
      mira,
      'GET',
      `/api/v1/friends/${await userIdFor('noah')}/mutual`,
    );
    expect(
      (mutualHidden.body as { mutualFriends: Array<{ username: string }> }).mutualFriends,
    ).toHaveLength(0);
    await api(kai, 'PATCH', '/api/v1/me/privacy', { visibility: 'members' });

    // Direct messaging defaults to friends only, and respects the recipient policy.
    await api(mira, 'DELETE', `/api/v1/friends/${await userIdFor('noah')}`);
    const forbidden = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    expect(forbidden.status).toBe(403);

    await api(noah, 'PATCH', '/api/v1/me/privacy', { dmPolicy: 'everyone' });
    const open = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    expect(open.status).toBe(201);
    await api(noah, 'PATCH', '/api/v1/me/privacy', { dmPolicy: 'nobody' });
    expect((await api(kai, 'POST', '/api/v1/conversations', { username: 'noah' })).status).toBe(
      403,
    );
  });

  it('suggests people by shared interests, language and region, respecting privacy and blocks', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');

    const suggestions = await api(mira, 'GET', '/api/v1/friends/suggestions');
    const list = suggestions.body.suggestions as Array<{
      user: { username: string };
      reasons: string[];
    }>;
    expect(list.some((item) => item.user.username === 'noah')).toBe(true);
    expect(list.find((item) => item.user.username === 'noah')?.reasons.length).toBeGreaterThan(0);

    await api(noah, 'PATCH', '/api/v1/me/privacy', { discoverable: false });
    const hidden = await api(mira, 'GET', '/api/v1/friends/suggestions');
    expect(
      (hidden.body.suggestions as Array<{ user: { username: string } }>).some(
        (item) => item.user.username === 'noah',
      ),
    ).toBe(false);

    await api(noah, 'PATCH', '/api/v1/me/privacy', { discoverable: true });
    await api(mira, 'POST', '/api/v1/blocks', { userId: await userIdFor('noah') });
    const blocked = await api(mira, 'GET', '/api/v1/friends/suggestions');
    expect(
      (blocked.body.suggestions as Array<{ user: { username: string } }>).some(
        (item) => item.user.username === 'noah',
      ),
    ).toBe(false);
  });

  it('enforces a block on profile, requests, discovery and lists both ways', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    await makeFriends(mira, 'mira', noah, 'noah');
    const noahId = await userIdFor('noah');

    const blocked = await api(mira, 'POST', '/api/v1/blocks', {
      userId: noahId,
      reason: 'test',
    });
    expect(blocked.status).toBe(201);

    expect((await api(mira, 'GET', '/api/v1/profiles/noah')).status).toBe(404);
    expect((await api(noah, 'GET', '/api/v1/profiles/mira')).status).toBe(404);
    expect((await api(mira, 'POST', '/api/v1/friends/requests', { username: 'noah' })).status).toBe(
      404,
    );
    expect((await api(noah, 'POST', '/api/v1/friends/requests', { username: 'mira' })).status).toBe(
      404,
    );

    const miraFriends = await api(mira, 'GET', '/api/v1/friends');
    expect((miraFriends.body as unknown as FriendListResponse).friends).toHaveLength(0);

    const miraDiscover = await api(mira, 'GET', '/api/v1/discover/people?q=noah');
    expect((miraDiscover.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(0);
    const noahDiscover = await api(noah, 'GET', '/api/v1/discover/people?q=mira');
    expect((noahDiscover.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(0);

    const blockedList = await api(mira, 'GET', '/api/v1/blocks');
    expect(
      (blockedList.body.blocked as Array<{ user: { username: string } }>).map(
        (item) => item.user.username,
      ),
    ).toEqual(['noah']);

    await api(mira, 'DELETE', `/api/v1/blocks/${noahId}`);
    expect((await api(mira, 'GET', '/api/v1/profiles/noah')).status).toBe(200);
    expect((await api(mira, 'GET', '/api/v1/discover/people?q=noah')).status).toBe(200);
    const restored = await api(mira, 'GET', '/api/v1/discover/people?q=noah');
    expect((restored.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(1);
  });
});

describe('direct messaging', () => {
  async function friendConversation() {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const kai = await login('kai@kismet.local');
    await makeFriends(mira, 'mira', noah, 'noah');
    const created = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    expect(created.status).toBe(201);
    return { mira, noah, kai, conversation: created.body as unknown as ConversationSummary };
  }

  it('creates one direct conversation per pair and validates message content', async () => {
    const { mira, noah, conversation } = await friendConversation();
    const again = await api(noah, 'POST', '/api/v1/conversations', { username: 'mira' });
    expect(again.status).toBe(201);
    expect((again.body as unknown as ConversationSummary).id).toBe(conversation.id);

    const self = await api(mira, 'POST', '/api/v1/conversations', { username: 'mira' });
    expect(self.status).toBe(400);

    const empty = await api(mira, 'POST', `/api/v1/conversations/${conversation.id}/messages`, {
      body: '   ',
    });
    expect(empty.status).toBe(400);
    const long = await api(mira, 'POST', `/api/v1/conversations/${conversation.id}/messages`, {
      body: 'a'.repeat(2001),
    });
    expect(long.status).toBe(400);
    const xss = await api(mira, 'POST', `/api/v1/conversations/${conversation.id}/messages`, {
      body: '<script>alert(1)</script> hello',
      clientId: 'client-1',
    });
    expect(xss.status).toBe(201);
    const message = xss.body as unknown as MessageDto;
    expect(message.body).toBe('<script>alert(1)</script> hello');
    expect(message.clientId).toBe('client-1');
  });

  it('rejects every read or write from a non-participant', async () => {
    const { mira, kai, conversation } = await friendConversation();
    const sent = await api(mira, 'POST', `/api/v1/conversations/${conversation.id}/messages`, {
      body: 'Private message',
    });
    const messageId = (sent.body as unknown as MessageDto).id;
    const id = conversation.id;

    expect((await api(kai, 'GET', `/api/v1/conversations/${id}`)).status).toBe(403);
    expect((await api(kai, 'GET', `/api/v1/conversations/${id}/messages`)).status).toBe(403);
    expect(
      (await api(kai, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'hi' })).status,
    ).toBe(403);
    expect((await api(kai, 'POST', `/api/v1/conversations/${id}/read`, {})).status).toBe(403);
    expect((await api(kai, 'POST', `/api/v1/conversations/${id}/block`)).status).toBe(403);
    expect(
      (await api(kai, 'POST', `/api/v1/messages/${messageId}/reactions`, { emoji: '👍' })).status,
    ).toBe(403);
    expect((await api(kai, 'DELETE', `/api/v1/messages/${messageId}`)).status).toBe(403);
    expect(
      (await api(kai, 'POST', `/api/v1/messages/${messageId}/report`, { category: 'spam' })).status,
    ).toBe(403);
    const list = await api(kai, 'GET', '/api/v1/conversations');
    expect((list.body as unknown as ConversationListResponse).conversations).toHaveLength(0);
  });

  it('paginates messages, tracks unread counts and read receipts', async () => {
    const { mira, noah, conversation } = await friendConversation();
    const id = conversation.id;
    for (const body of ['one', 'two', 'three']) {
      expect(
        (await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body })).status,
      ).toBe(201);
    }

    const noahList = await api(noah, 'GET', '/api/v1/conversations');
    const noahConv = (noahList.body as unknown as ConversationListResponse).conversations[0];
    expect(noahConv?.unreadCount).toBe(3);
    expect(noahConv?.lastMessage?.preview).toBe('three');

    const page1 = await api(noah, 'GET', `/api/v1/conversations/${id}/messages?limit=2`);
    const first = page1.body as unknown as MessageListResponse;
    expect(first.messages.map((message) => message.body)).toEqual(['two', 'three']);
    expect(first.nextCursor).toBeTruthy();
    expect(first.messages[1]?.readByPeer).toBe(false);

    const page2 = await api(
      noah,
      'GET',
      `/api/v1/conversations/${id}/messages?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
    );
    const second = page2.body as unknown as MessageListResponse;
    expect(second.messages.map((message) => message.body)).toEqual(['one']);
    expect(second.nextCursor).toBeNull();

    const latestId = first.messages[1]!.id;
    const read = await api(noah, 'POST', `/api/v1/conversations/${id}/read`, {
      messageId: latestId,
    });
    expect(read.status).toBe(200);

    const readList = await api(noah, 'GET', `/api/v1/conversations/${id}/messages`);
    expect(
      (readList.body as unknown as MessageListResponse).messages.every(
        (message) => message.readByPeer === false,
      ),
    ).toBe(true);
    const miraList = await api(mira, 'GET', `/api/v1/conversations/${id}/messages`);
    expect(
      (miraList.body as unknown as MessageListResponse).messages.every(
        (message) => message.readByPeer === true,
      ),
    ).toBe(true);

    const afterRead = await api(noah, 'GET', '/api/v1/conversations');
    expect(
      (afterRead.body as unknown as ConversationListResponse).conversations[0]?.unreadCount,
    ).toBe(0);
  });

  it('supports reactions, soft delete and message reports', async () => {
    const { mira, noah, conversation } = await friendConversation();
    const id = conversation.id;
    const sent = await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, {
      body: 'React to me',
    });
    const messageId = (sent.body as unknown as MessageDto).id;

    const add = await api(noah, 'POST', `/api/v1/messages/${messageId}/reactions`, { emoji: '👍' });
    expect(add.status).toBe(201);
    const reactions = add.body.reactions as Array<{
      emoji: string;
      count: number;
      reactedByMe: boolean;
    }>;
    expect(reactions[0]).toMatchObject({ emoji: '👍', count: 1, reactedByMe: true });
    expect(
      (await api(mira, 'POST', `/api/v1/messages/${messageId}/reactions`, { emoji: 'bad emoji' }))
        .status,
    ).toBe(400);

    const remove = await api(
      noah,
      'DELETE',
      `/api/v1/messages/${messageId}/reactions/${encodeURIComponent('👍')}`,
    );
    expect(remove.status).toBe(200);
    expect((remove.body.reactions as unknown[]).length).toBe(0);

    const reportOwn = await api(mira, 'POST', `/api/v1/messages/${messageId}/report`, {
      category: 'spam',
    });
    expect(reportOwn.status).toBe(400);
    const report = await api(noah, 'POST', `/api/v1/messages/${messageId}/report`, {
      category: 'spam',
      description: 'Repeated unwanted messages',
    });
    expect(report.status).toBe(201);
    const reportRows = await pool.query('select context_type, reported_user_id from reports');
    expect(reportRows.rows[0]?.context_type).toBe('message');
    expect(reportRows.rows[0]?.reported_user_id).toBe(mira.userId);

    expect((await api(noah, 'DELETE', `/api/v1/messages/${messageId}`)).status).toBe(403);
    const deleted = await api(mira, 'DELETE', `/api/v1/messages/${messageId}`);
    expect(deleted.status).toBe(200);
    expect((deleted.body as unknown as MessageDto).deleted).toBe(true);
    expect((deleted.body as unknown as MessageDto).body).toBe('');
    const dbRow = await pool.query<{ body: string; deleted_at: Date | null }>(
      'select body, deleted_at from messages where id = $1',
      [messageId],
    );
    expect(dbRow.rows[0]?.body).toBe('[deleted]');
    expect(dbRow.rows[0]?.deleted_at).not.toBeNull();
    expect(
      (await api(noah, 'POST', `/api/v1/messages/${messageId}/reactions`, { emoji: '👍' })).status,
    ).toBe(409);

    const list = await api(noah, 'GET', '/api/v1/conversations');
    expect(
      (list.body as unknown as ConversationListResponse).conversations[0]?.lastMessage?.deleted,
    ).toBe(true);
  });

  it('notifies once per unread conversation and enforces notification preferences', async () => {
    const { mira, noah, conversation } = await friendConversation();
    const id = conversation.id;

    await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'first' });
    await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'second' });
    const noahNotifications = await api(noah, 'GET', '/api/v1/notifications');
    const noahList = noahNotifications.body as unknown as NotificationListResponse;
    const messageNotices = noahList.notifications.filter((item) => item.type === 'message');
    expect(messageNotices).toHaveLength(1);
    expect(messageNotices[0]?.data).toEqual({ conversationId: id });
    expect(JSON.stringify(messageNotices[0])).not.toContain('first');

    // Mark read, then a new message creates a fresh notification.
    await api(noah, 'POST', `/api/v1/notifications/${messageNotices[0]!.id}/read`);
    await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'third' });
    const again = await api(noah, 'GET', '/api/v1/notifications');
    const third = (again.body as unknown as NotificationListResponse).notifications.filter(
      (item) => item.type === 'message' && item.readAt === null,
    );
    expect(third).toHaveLength(1);

    // Turn off message preference: no new notification is created.
    await api(noah, 'PATCH', '/api/v1/me/notifications', { notifyMessages: false });
    await api(noah, 'POST', '/api/v1/notifications/read-all');
    await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'fourth' });
    const disabled = await api(noah, 'GET', '/api/v1/notifications');
    expect(
      (disabled.body as unknown as NotificationListResponse).notifications.filter(
        (item) => item.type === 'message' && item.readAt === null,
      ),
    ).toHaveLength(0);

    // Friend request preference is enforced too.
    const kai = await login('kai@kismet.local');
    await api(mira, 'PATCH', '/api/v1/me/notifications', { notifyFriendRequests: false });
    await api(kai, 'POST', '/api/v1/friends/requests', { username: 'mira' });
    const afterRequest = await api(mira, 'GET', '/api/v1/notifications');
    expect(
      (afterRequest.body as unknown as NotificationListResponse).notifications.filter(
        (item) => item.type === 'friend_request' && item.actor?.username === 'kai',
      ),
    ).toHaveLength(0);

    // Read-all marks everything read.
    const readAll = await api(noah, 'POST', '/api/v1/notifications/read-all');
    expect(readAll.status).toBe(200);
    const unread = await api(noah, 'GET', '/api/v1/notifications/unread-count');
    expect(unread.body.count).toBe(0);
  });

  it('blocks from a conversation and stops further messages and list visibility', async () => {
    const { mira, noah, conversation } = await friendConversation();
    const id = conversation.id;
    await api(mira, 'POST', `/api/v1/conversations/${id}/messages`, { body: 'hello' });

    const block = await api(mira, 'POST', `/api/v1/conversations/${id}/block`);
    expect(block.status).toBe(200);

    const noahList = await api(noah, 'GET', '/api/v1/conversations');
    expect((noahList.body as unknown as ConversationListResponse).conversations).toHaveLength(0);
    const send = await api(noah, 'POST', `/api/v1/conversations/${id}/messages`, {
      body: 'still there?',
    });
    expect([403, 404]).toContain(send.status);
    expect((send.raw.json() as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  });

  it('creates a security notification for account security events', async () => {
    const mira = await login('mira@kismet.local');
    const revoke = await api(mira, 'POST', '/api/v1/me/sessions/revoke-all');
    expect(revoke.status).toBe(200);
    const notifications = await api(mira, 'GET', '/api/v1/notifications');
    const list = (notifications.body as unknown as NotificationListResponse).notifications;
    expect(list.some((item) => item.type === 'security')).toBe(true);
  });
});

describe('discovery', () => {
  it('filters people and never leaks private fields', async () => {
    const mira = await login('mira@kismet.local');
    await createUser('alice', 'Alice Walker', {
      interests: ['film'],
      languages: ['en'],
      countryCode: 'PT',
      timezone: 'Europe/Lisbon',
    });
    await createUser('bob', 'Bob Hidden', {
      discoverable: false,
      interests: ['film'],
      languages: ['ja'],
      countryCode: 'JP',
      timezone: 'Asia/Tokyo',
    });
    await createUser('carol', 'Carol NoDiscovery', {
      allowDiscovery: false,
      interests: ['film'],
      countryCode: 'PT',
    });
    await createUser('dave', 'Dave Suspended', { status: 'suspended', interests: ['film'] });
    await createUser('erin', 'Erin Private', { visibility: 'private', interests: ['film'] });
    await createUser('frank', 'Frank Music', {
      interests: ['music'],
      languages: ['fr'],
      countryCode: 'FR',
      timezone: 'Europe/Paris',
    });

    const search = await api(mira, 'GET', '/api/v1/discover/people?q=alice');
    const searchData = search.body as unknown as DiscoveryPeopleResponse;
    expect(searchData.people.map((person) => person.username)).toEqual(['alice']);
    const raw = JSON.stringify(searchData);
    expect(raw).not.toContain('alice@social.test');
    expect(raw).not.toContain('Secretville');
    expect(raw).not.toContain('secret.example');
    expect(raw).not.toContain('1992-02-02');

    const byName = await api(mira, 'GET', '/api/v1/discover/people?q=WALKER');
    expect((byName.body as unknown as DiscoveryPeopleResponse).people[0]?.username).toBe('alice');

    const byInterest = await api(mira, 'GET', '/api/v1/discover/people?interest=film');
    const filmNames = (byInterest.body as unknown as DiscoveryPeopleResponse).people.map(
      (person) => person.username,
    );
    expect(filmNames).toContain('alice');
    expect(filmNames).not.toContain('bob');
    expect(filmNames).not.toContain('carol');
    expect(filmNames).not.toContain('dave');
    expect(filmNames).not.toContain('erin');

    const byLanguage = await api(mira, 'GET', '/api/v1/discover/people?language=fr');
    const languageNames = (byLanguage.body as unknown as DiscoveryPeopleResponse).people.map(
      (person) => person.username,
    );
    expect(languageNames).toContain('frank');
    expect(languageNames).not.toContain('alice');
    const byCountry = await api(mira, 'GET', '/api/v1/discover/people?country=FR');
    expect(
      (byCountry.body as unknown as DiscoveryPeopleResponse).people.map((p) => p.username),
    ).toEqual(['frank']);
    const byTimezone = await api(mira, 'GET', '/api/v1/discover/people?timezone=Europe/Paris');
    expect(
      (byTimezone.body as unknown as DiscoveryPeopleResponse).people.map((p) => p.username),
    ).toEqual(['frank']);

    // Online filter hides stale members and respects hidden presence.
    await pool.query(
      "update users set last_active_at = now() - interval '2 hours' where username = 'alice'",
    );
    const offline = await api(mira, 'GET', '/api/v1/discover/people?online=true&q=alice');
    expect((offline.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(0);
    await pool.query("update users set last_active_at = now() where username = 'alice'");
    const online = await api(mira, 'GET', '/api/v1/discover/people?online=true&q=alice');
    expect((online.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(1);

    // Pagination is stable and cursor-based.
    const page1 = await api(mira, 'GET', '/api/v1/discover/people?limit=1');
    const first = page1.body as unknown as DiscoveryPeopleResponse;
    expect(first.people).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const page2 = await api(
      mira,
      'GET',
      `/api/v1/discover/people?limit=1&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
    );
    const second = page2.body as unknown as DiscoveryPeopleResponse;
    expect(second.people).toHaveLength(1);
    expect(second.people[0]?.username).not.toBe(first.people[0]?.username);

    const meta = await api(mira, 'GET', '/api/v1/discover/meta');
    const metaData = meta.body as unknown as DiscoveryMetaResponse;
    expect(metaData.categories.length).toBeGreaterThan(0);
    expect(metaData.trending.some((item) => item.slug === 'film' && item.memberCount >= 1)).toBe(
      true,
    );
    expect(metaData.stats.members).toBeGreaterThanOrEqual(2);

    // A discovery restriction removes a user from listings.
    await pool.query(
      `insert into account_restrictions (user_id, type, scopes, reason)
       values ((select id from users where username = 'frank'), 'feature_restriction', '{discovery}', 'test')`,
    );
    const restricted = await api(mira, 'GET', '/api/v1/discover/people?q=frank');
    expect((restricted.body as unknown as DiscoveryPeopleResponse).people).toHaveLength(0);
  });
});

describe('recently met', () => {
  it('records accepted matchmaking calls, respects privacy and clears per member', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const miraId = mira.userId;
    const noahId = noah.userId;

    const call = await pool.query<{ id: string }>(
      "insert into calls (caller_id, callee_id, status) values ($1, $2, 'ringing') returning id",
      [miraId, noahId],
    );
    const callId = call.rows[0]!.id;
    await pool.query(
      `insert into matches (user_a_id, user_b_id, kind, status, call_id, started_at, expires_at)
       values ($1, $2, 'random', 'active', $3, now(), now() + interval '1 hour')`,
      [miraId, noahId, callId],
    );

    const noahSocket = await connectSocket(noah.cookieHeader);
    const accept = await emitAck<{ ok: boolean }>(noahSocket, 'call.accept', { callId });
    expect(accept.ok).toBe(true);

    const miraList = await api(mira, 'GET', '/api/v1/recently-met');
    const miraData = miraList.body as unknown as RecentlyMetListResponse;
    expect(miraData.items.map((item) => item.user.username)).toEqual(['noah']);
    expect(miraData.showRecentlyMet).toBe(true);

    // Privacy: Noah hides his recently met list; Mira no longer sees Noah, Noah still sees Mira.
    await api(noah, 'PATCH', '/api/v1/me/privacy', { showRecentlyMet: false });
    const hidden = await api(mira, 'GET', '/api/v1/recently-met');
    expect((hidden.body as unknown as RecentlyMetListResponse).items).toHaveLength(0);
    const noahList = await api(noah, 'GET', '/api/v1/recently-met');
    expect((noahList.body as unknown as RecentlyMetListResponse).items).toHaveLength(1);

    await api(noah, 'PATCH', '/api/v1/me/privacy', { showRecentlyMet: true });

    // Reconnect invite creates a matchmaking_reconnect notification and respects the preference.
    const invite = await api(mira, 'POST', `/api/v1/recently-met/${noahId}/invite`);
    expect(invite.status).toBe(200);
    expect(invite.body.invited).toBe(true);
    const noahNotifications = await api(noah, 'GET', '/api/v1/notifications');
    expect(
      (noahNotifications.body as unknown as NotificationListResponse).notifications.some(
        (item) => item.type === 'matchmaking_reconnect' && item.actor?.username === 'mira',
      ),
    ).toBe(true);

    await api(noah, 'PATCH', '/api/v1/me/notifications', { notifyReconnects: false });
    await api(noah, 'POST', '/api/v1/notifications/read-all');
    const disabledInvite = await api(mira, 'POST', `/api/v1/recently-met/${noahId}/invite`);
    expect(disabledInvite.body.invited).toBe(false);

    // Clearing only removes the caller's own entries.
    const cleared = await api(mira, 'DELETE', '/api/v1/recently-met');
    expect(cleared.status).toBe(200);
    expect((await api(mira, 'GET', '/api/v1/recently-met')).body).toMatchObject({ items: [] });
    const stillThere = await api(noah, 'GET', '/api/v1/recently-met');
    expect((stillThere.body as unknown as RecentlyMetListResponse).items).toHaveLength(1);

    // Blocking hides entries both ways.
    await api(mira, 'POST', '/api/v1/blocks', { userId: noahId });
    const blockedNoah = await api(noah, 'GET', '/api/v1/recently-met');
    expect((blockedNoah.body as unknown as RecentlyMetListResponse).items).toHaveLength(0);
  });
});

describe('socket messaging and notifications', () => {
  it('delivers messages, typing, receipts and notification pushes only to participants', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const kai = await login('kai@kismet.local');
    await makeFriends(mira, 'mira', noah, 'noah');
    const created = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    const conversation = created.body as unknown as ConversationSummary;

    const miraSocket = await connectSocket(mira.cookieHeader);
    const noahSocket = await connectSocket(noah.cookieHeader);
    const kaiSocket = await connectSocket(kai.cookieHeader);
    await wait(100);

    const sent = await emitAck<{ ok: boolean; message?: MessageDto }>(miraSocket, 'message:send', {
      conversationId: conversation.id,
      body: 'Hello over the wire',
      clientId: 'wire-1',
    });
    expect(sent.ok).toBe(true);
    expect(sent.message?.body).toBe('Hello over the wire');
    expect(sent.message?.clientId).toBe('wire-1');

    const received = await nextEvent<MessageDto>(noahSocket, 'message:new');
    expect(received.id).toBe(sent.message?.id);
    expect(received.body).toBe('Hello over the wire');
    await wait(150);
    expect(hasEvent(kaiSocket, 'message:new')).toBe(false);

    const beforeTyping = await pool.query<{ count: string }>('select count(*) from messages');
    const typing = await emitAck<{ ok: boolean }>(miraSocket, 'message:typing', {
      conversationId: conversation.id,
      isTyping: true,
    });
    expect(typing.ok).toBe(true);
    const typingEvent = await nextEvent<{
      conversationId: string;
      userId: string;
      isTyping: boolean;
    }>(noahSocket, 'typing');
    expect(typingEvent).toMatchObject({
      conversationId: conversation.id,
      userId: mira.userId,
      isTyping: true,
    });
    await wait(100);
    expect(hasEvent(kaiSocket, 'typing')).toBe(false);
    const afterTyping = await pool.query<{ count: string }>('select count(*) from messages');
    expect(afterTyping.rows[0]?.count).toBe(beforeTyping.rows[0]?.count);

    const read = await emitAck<{ ok: boolean; lastReadAt?: string }>(noahSocket, 'message:read', {
      conversationId: conversation.id,
      messageId: sent.message!.id,
    });
    expect(read.ok).toBe(true);
    const receipt = await nextEvent<{ conversationId: string; userId: string; lastReadAt: string }>(
      miraSocket,
      'message:read',
    );
    expect(receipt).toMatchObject({ conversationId: conversation.id, userId: noah.userId });
    expect(receipt.lastReadAt).toBeTruthy();

    // Notification push for a friend request.
    const request = await api(kai, 'POST', '/api/v1/friends/requests', { username: 'mira' });
    expect(request.status).toBe(201);
    const pushed = await nextEvent<{ type: string; actor: { username: string } | null }>(
      miraSocket,
      'notification:new',
    );
    expect(pushed.type).toBe('friend_request');
    expect(pushed.actor?.username).toBe('kai');

    // Invalid payloads are rejected without leaking details.
    const invalid = await emitAck<{ ok: boolean; error?: { code: string } }>(
      miraSocket,
      'message:send',
      { conversationId: conversation.id, body: '' },
    );
    expect(invalid.ok).toBe(false);
    expect(invalid.error?.code).toBe('VALIDATION_ERROR');
  });

  it('rejects socket messages from blocked users and non-participants', async () => {
    const mira = await login('mira@kismet.local');
    const noah = await login('noah@kismet.local');
    const kai = await login('kai@kismet.local');
    await makeFriends(mira, 'mira', noah, 'noah');
    const created = await api(mira, 'POST', '/api/v1/conversations', { username: 'noah' });
    const conversation = created.body as unknown as ConversationSummary;

    const miraSocket = await connectSocket(mira.cookieHeader);
    const noahSocket = await connectSocket(noah.cookieHeader);
    const kaiSocket = await connectSocket(kai.cookieHeader);
    await wait(100);

    const outsider = await emitAck<{ ok: boolean; error?: { code: string } }>(
      kaiSocket,
      'message:send',
      { conversationId: conversation.id, body: 'let me in' },
    );
    expect(outsider.ok).toBe(false);
    expect(outsider.error?.code).toBe('FORBIDDEN');

    await api(mira, 'POST', `/api/v1/conversations/${conversation.id}/block`);
    const blocked = await emitAck<{ ok: boolean; error?: { code: string } }>(
      noahSocket,
      'message:send',
      { conversationId: conversation.id, body: 'after block' },
    );
    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe('FORBIDDEN');
    await wait(150);
    expect(hasEvent(miraSocket, 'message:new')).toBe(false);

    const rows = await pool.query<{ count: string }>(
      'select count(*) from messages where conversation_id = $1',
      [conversation.id],
    );
    expect(rows.rows[0]?.count).toBe('0');
  });
});
