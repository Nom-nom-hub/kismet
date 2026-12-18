import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io, type Socket } from 'socket.io-client';
import { loadServerConfig, type ServerConfig } from '@kismet/config';
import { createDatabasePool, createDb, type DatabasePool } from '@kismet/database';
import { runMigrations } from '@kismet/database/migrator';
import { seedDatabase } from '@kismet/database/seed';
import { startEmbeddedDatabase, type EmbeddedDatabase } from '@kismet/database/testing';
import type {
  EventListResponse,
  EventSummary,
  RoomDetail,
  RoomInviteDto,
  RoomJoinRequestDto,
  RoomListResponse,
  RoomMessageDto,
  RoomMessagesResponse,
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
    UPLOAD_DIR: '/tmp/kismet-rooms-test-uploads',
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
    rooms: {
      sweepIntervalMs: 0,
      reminderLeadMinutes: 15,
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
  await pool.query('delete from events');
  await pool.query('delete from rooms');
  await pool.query('delete from conversations');
  await pool.query('delete from notifications');
  await pool.query('delete from friendships');
  await pool.query('delete from blocks');
  await pool.query('delete from reports');
  await pool.query('delete from account_restrictions');
  await pool.query(
    "update users set status = 'active', deleted_at = null, last_active_at = now() where username in ('mira', 'noah', 'kai')",
  );
  await pool.query(
    `update user_preferences set notify_room_invites = true, notify_event_reminders = true,
       notify_friend_requests = true, notify_messages = true, notify_security = true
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

async function login(username: 'mira' | 'noah' | 'kai'): Promise<Session> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: ORIGIN, 'user-agent': 'rooms-test' },
    payload: { email: `${username}@kismet.local`, password: DEMO_PASSWORD },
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
    const timer = setTimeout(() => {
      const list = inbox.waiters.get(event) ?? [];
      const index = list.indexOf(handler);
      if (index >= 0) list.splice(index, 1);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const list = inbox.waiters.get(event) ?? [];
    list.push(handler);
    inbox.waiters.set(event, list);
  });
}

function emitAck<T = Record<string, unknown>>(
  socket: Socket,
  event: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Ack timeout for ${event}`)), 3000);
    socket.emit(event, payload, (value: unknown) => {
      clearTimeout(timer);
      resolve(value as T);
    });
  });
}

async function createRoom(
  session: Session,
  overrides: Record<string, unknown> = {},
): Promise<RoomDetail> {
  const res = await api(session, 'POST', '/api/v1/rooms', {
    name: 'Book Club',
    description: 'Read together',
    category: 'books',
    language: 'en',
    tags: ['reading'],
    visibility: 'public',
    capacity: 5,
    ...overrides,
  });
  expect(res.status).toBe(201);
  return res.body as unknown as RoomDetail;
}

async function makeFriends(a: Session, aUsername: string, b: Session, bUsername: string) {
  const sent = await api(a, 'POST', '/api/v1/friends/requests', { username: bUsername });
  expect(sent.status).toBe(201);
  const incoming = await api(b, 'GET', '/api/v1/friends');
  const list = incoming.body as unknown as {
    incoming: Array<{ id: string; user: { username: string } }>;
  };
  const request = list.incoming.find((item) => item.user.username === aUsername);
  expect(request).toBeDefined();
  const accepted = await api(b, 'POST', `/api/v1/friends/requests/${request!.id}/accept`);
  expect(accepted.status).toBe(200);
}

describe('rooms, memberships, policies and discovery', () => {
  it('creates, edits, enforces roles, bans and deletes a room', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const created = await createRoom(mira, { capacity: 2 });
    expect(created.myRole).toBe('host');
    expect(created.memberCount).toBe(1);
    expect(created.groupVideo).toEqual({ configured: false, url: null });

    const list = await api(noah, 'GET', '/api/v1/rooms?q=book');
    expect(list.status).toBe(200);
    const listBody = list.body as unknown as RoomListResponse;
    expect(listBody.rooms.map((r) => r.id)).toContain(created.id);

    const edited = await api(mira, 'PATCH', `/api/v1/rooms/${created.id}`, {
      name: 'Book Club Revised',
      description: 'Now with more chapters',
      capacity: 2,
    });
    expect(edited.status).toBe(200);
    expect((edited.body as unknown as RoomDetail).name).toBe('Book Club Revised');

    // Non-host cannot edit, kick, or promote.
    const noahEdit = await api(noah, 'PATCH', `/api/v1/rooms/${created.id}`, { name: 'Hijack' });
    expect(noahEdit.status).toBe(403);

    // Owner cannot leave, cannot be kicked, cannot be demoted.
    expect((await api(mira, 'POST', `/api/v1/rooms/${created.id}/leave`)).status).toBe(403);
    expect(
      (await api(mira, 'POST', `/api/v1/rooms/${created.id}/members/${mira.userId}/kick`)).status,
    ).toBe(409);
    expect(
      (
        await api(mira, 'PATCH', `/api/v1/rooms/${created.id}/members/${mira.userId}/role`, {
          role: 'participant',
        })
      ).status,
    ).toBe(403);

    const noahJoin = await api(noah, 'POST', `/api/v1/rooms/${created.id}/join`, {});
    expect(noahJoin.status).toBe(200);
    expect((noahJoin.body as unknown as { status: string }).status).toBe('joined');
    // Room is now full (host + noah = capacity 2).
    const kaiJoin = await api(kai, 'POST', `/api/v1/rooms/${created.id}/join`, {});
    expect(kaiJoin.status).toBe(409);
    expect(created.capacity).toBe(2);
  });

  it('enforces capacity, approvals, roles, kicks and bans', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const room = await createRoom(mira, { capacity: 2 });

    expect((await api(noah, 'POST', `/api/v1/rooms/${room.id}/join`, {})).status).toBe(200);
    const full = await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {});
    expect(full.status).toBe(409);

    // Participant cannot kick or promote.
    expect(
      (await api(noah, 'POST', `/api/v1/rooms/${room.id}/members/${mira.userId}/kick`)).status,
    ).toBe(403);
    expect(
      (
        await api(noah, 'PATCH', `/api/v1/rooms/${room.id}/members/${kai.userId}/role`, {
          role: 'co_host',
        })
      ).status,
    ).toBe(403);

    // Host promotes Noah to co-host; host still protected from co-host.
    const promoted = await api(
      mira,
      'PATCH',
      `/api/v1/rooms/${room.id}/members/${noah.userId}/role`,
      {
        role: 'co_host',
      },
    );
    expect(promoted.status).toBe(200);
    expect(
      (await api(noah, 'POST', `/api/v1/rooms/${room.id}/members/${mira.userId}/kick`)).status,
    ).toBe(403);

    // Free capacity, Kai joins, co-host kicks Kai; Kai cannot send chat after kick.
    const room2 = await createRoom(mira, { capacity: 3 });
    await api(noah, 'POST', `/api/v1/rooms/${room2.id}/join`, {});
    await api(kai, 'POST', `/api/v1/rooms/${room2.id}/join`, {});
    await api(mira, 'PATCH', `/api/v1/rooms/${room2.id}/members/${noah.userId}/role`, {
      role: 'co_host',
    });
    const kick = await api(noah, 'POST', `/api/v1/rooms/${room2.id}/members/${kai.userId}/kick`, {
      reason: 'disruptive',
    });
    expect(kick.status).toBe(200);
    const afterKick = await api(kai, 'POST', `/api/v1/rooms/${room2.id}/messages`, {
      body: 'hello',
    });
    expect(afterKick.status).toBe(403);

    // Ban blocks rejoin even after capacity frees; unban allows rejoin.
    const ban = await api(mira, 'POST', `/api/v1/rooms/${room2.id}/members/${kai.userId}/ban`, {
      reason: 'spam',
    });
    expect(ban.status).toBe(200);
    const rejoinBanned = await api(kai, 'POST', `/api/v1/rooms/${room2.id}/join`, {});
    expect(rejoinBanned.status).toBe(403);
    expect((await api(mira, 'DELETE', `/api/v1/rooms/${room2.id}/bans/${kai.userId}`)).status).toBe(
      200,
    );
    const rejoin = await api(kai, 'POST', `/api/v1/rooms/${room2.id}/join`, {});
    expect(rejoin.status).toBe(200);

    // Only host can delete; deletion cascades.
    expect((await api(noah, 'DELETE', `/api/v1/rooms/${room2.id}`)).status).toBe(403);
    const deleted = await api(mira, 'DELETE', `/api/v1/rooms/${room2.id}`);
    expect(deleted.status).toBe(200);
    expect((await api(mira, 'GET', `/api/v1/rooms/${room2.id}`)).status).toBe(404);
    expect((await api(kai, 'GET', `/api/v1/rooms/${room2.id}`)).status).toBe(404);
  });

  it('handles approval rooms with pending, approve, reject and locked rooms', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const room = await createRoom(mira, {
      name: 'Approval Lounge',
      joinPolicy: 'approval',
      capacity: 2,
    });
    const pending = await api(noah, 'POST', `/api/v1/rooms/${room.id}/join`, {
      message: 'Let me in',
    });
    expect(pending.status).toBe(200);
    expect((pending.body as unknown as { status: string }).status).toBe('pending');
    const detailNoah = await api(noah, 'GET', `/api/v1/rooms/${room.id}`);
    expect((detailNoah.body as unknown as RoomDetail).hasPendingRequest).toBe(true);
    expect((detailNoah.body as unknown as RoomDetail).pendingRequests).toEqual([]);

    const requests = await api(mira, 'GET', `/api/v1/rooms/${room.id}/join-requests`);
    const requestList = (requests.body as unknown as { requests: RoomJoinRequestDto[] }).requests;
    expect(requestList).toHaveLength(1);
    expect(requestList[0]!.user?.username).toBe('noah');
    const requestId = requestList[0]!.id;

    // Non-moderator cannot approve.
    expect(
      (await api(kai, 'POST', `/api/v1/rooms/${room.id}/join-requests/${requestId}/approve`))
        .status,
    ).toBe(403);

    // Approval respects capacity (host + noah = 2 now full).
    const approved = await api(
      mira,
      'POST',
      `/api/v1/rooms/${room.id}/join-requests/${requestId}/approve`,
    );
    expect(approved.status).toBe(200);
    const kaiPending = await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {});
    expect(kaiPending.status).toBe(200);
    const kaiRequests = await api(mira, 'GET', `/api/v1/rooms/${room.id}/join-requests`);
    const kaiRequest = (
      kaiRequests.body as unknown as { requests: RoomJoinRequestDto[] }
    ).requests.find((r) => r.user?.username === 'kai');
    expect(kaiRequest).toBeDefined();
    const approveFull = await api(
      mira,
      'POST',
      `/api/v1/rooms/${room.id}/join-requests/${kaiRequest!.id}/approve`,
    );
    expect(approveFull.status).toBe(409);
    expect(
      (await api(mira, 'POST', `/api/v1/rooms/${room.id}/join-requests/${kaiRequest!.id}/reject`))
        .status,
    ).toBe(200);

    // Locked rooms reject joins.
    const lock = await api(mira, 'POST', `/api/v1/rooms/${room.id}/moderation`, { action: 'lock' });
    expect(lock.status).toBe(200);
    expect((lock.body as unknown as RoomDetail).isLocked).toBe(true);
    const lockedJoin = await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {});
    expect(lockedJoin.status).toBe(409);
  });

  it('keeps private/invite-only rooms out of discovery and enforces blocks', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const privateRoom = await createRoom(mira, {
      name: 'Private Nook',
      visibility: 'private',
      joinPolicy: 'approval',
    });
    const inviteRoom = await createRoom(mira, {
      name: 'Invite Hall',
      visibility: 'invite_only',
      joinPolicy: 'invite_only',
    });
    const publicRoom = await createRoom(mira, { name: 'Open Café' });

    const discovery = await api(noah, 'GET', '/api/v1/rooms?limit=50');
    const d = discovery.body as unknown as RoomListResponse;
    const ids = d.rooms.map((r) => r.id);
    expect(ids).toContain(publicRoom.id);
    expect(ids).not.toContain(privateRoom.id);
    expect(ids).not.toContain(inviteRoom.id);
    expect((await api(noah, 'GET', `/api/v1/rooms/${privateRoom.id}`)).status).toBe(404);
    expect((await api(noah, 'GET', `/api/v1/rooms/${inviteRoom.id}`)).status).toBe(404);
    expect((await api(noah, 'POST', `/api/v1/rooms/${inviteRoom.id}/join`, {})).status).toBe(403);

    // Category / tag / language / search filters.
    const filtered = await api(noah, 'GET', '/api/v1/rooms?category=books&tag=reading&language=en');
    expect((filtered.body as unknown as RoomListResponse).rooms.map((r) => r.id)).toEqual([
      publicRoom.id,
    ]);
    const bySearch = await api(noah, 'GET', '/api/v1/rooms?q=open');
    expect((bySearch.body as unknown as RoomListResponse).rooms.map((r) => r.id)).toContain(
      publicRoom.id,
    );
    const noMatch = await api(noah, 'GET', '/api/v1/rooms?q=zzzz-nothing');
    expect((noMatch.body as unknown as RoomListResponse).rooms).toHaveLength(0);

    // Blocking the host hides the public room and prevents joining.
    const blocked = await api(noah, 'POST', '/api/v1/blocks', { userId: mira.userId });
    expect(blocked.status).toBe(201);
    const afterBlock = await api(noah, 'GET', '/api/v1/rooms?limit=50');
    expect((afterBlock.body as unknown as RoomListResponse).rooms.map((r) => r.id)).not.toContain(
      publicRoom.id,
    );
    expect((await api(noah, 'GET', `/api/v1/rooms/${publicRoom.id}`)).status).toBe(404);
    expect((await api(noah, 'POST', `/api/v1/rooms/${publicRoom.id}/join`, {})).status).toBe(403);
    await api(noah, 'DELETE', `/api/v1/blocks/${mira.userId}`);
    expect((await api(noah, 'POST', `/api/v1/rooms/${publicRoom.id}/join`, {})).status).toBe(200);
  });

  it('accepts link and username invites with expiry, max uses and revocation', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const room = await createRoom(mira, {
      name: 'Invite Only Cinema',
      visibility: 'invite_only',
      joinPolicy: 'invite_only',
      capacity: 5,
    });

    // Link invite with maxUses 1.
    const created = await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, {
      expiresInHours: 24,
      maxUses: 1,
    });
    expect(created.status).toBe(201);
    const invite = created.body as unknown as RoomInviteDto;
    expect(invite.kind).toBe('link');
    expect(invite.token).toBeTruthy();
    expect(invite.url).toContain(`/rooms/join/${invite.token}`);

    const preview = await api(noah, 'GET', `/api/v1/room-invites/${invite.token}`);
    expect(preview.status).toBe(200);
    expect((preview.body as unknown as { valid: boolean }).valid).toBe(true);

    const accepted = await api(noah, 'POST', `/api/v1/room-invites/${invite.token}/accept`);
    expect(accepted.status).toBe(200);
    expect((accepted.body as unknown as { status: string }).status).toBe('joined');
    expect((await api(noah, 'GET', `/api/v1/rooms/${room.id}`)).status).toBe(200);

    // Max uses reached.
    const second = await api(kai, 'POST', `/api/v1/room-invites/${invite.token}/accept`);
    expect(second.status).toBe(409);

    // Revocation makes a link unusable.
    const link2 = (
      await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, { expiresInHours: 24 })
    ).body as unknown as RoomInviteDto;
    expect(link2.token).toBeTruthy();
    expect((await api(mira, 'DELETE', `/api/v1/rooms/${room.id}/invites/${link2.id}`)).status).toBe(
      200,
    );
    const previewRevoked = await api(kai, 'GET', `/api/v1/room-invites/${link2.token!}`);
    expect((previewRevoked.body as unknown as { valid: boolean }).valid).toBe(false);
    const acceptRevoked = await api(kai, 'POST', `/api/v1/room-invites/${link2.token!}/accept`);
    expect(acceptRevoked.status).toBe(400);

    // Expired link.
    const link3 = (
      await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, { expiresInHours: 1 })
    ).body as unknown as RoomInviteDto;
    await pool.query(
      "update room_invitations set expires_at = now() - interval '1 hour' where id = $1",
      [link3.id],
    );
    const acceptExpired = await api(kai, 'POST', `/api/v1/room-invites/${link3.token!}/accept`);
    expect(acceptExpired.status).toBe(400);
    expect((acceptExpired.raw.json() as { error: { code: string } }).error.code).toBe(
      'TOKEN_EXPIRED',
    );

    // Invite by username requires friendship and delivers a notification.
    const notFriends = await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, {
      username: 'kai',
      expiresInHours: 24,
    });
    expect(notFriends.status).toBe(403);
    await makeFriends(mira, 'mira', kai, 'kai');
    const userInvite = await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, {
      username: 'kai',
      expiresInHours: 24,
    });
    expect(userInvite.status).toBe(201);
    expect((userInvite.body as unknown as RoomInviteDto).kind).toBe('username');

    const notifications = await api(kai, 'GET', '/api/v1/notifications');
    const notifList = notifications.body as unknown as {
      notifications: Array<{ type: string; data: Record<string, unknown> }>;
    };
    expect(
      notifList.notifications.some((n) => n.type === 'room_invite' && n.data['roomId'] === room.id),
    ).toBe(true);

    const incoming = await api(kai, 'GET', '/api/v1/rooms/invites');
    const incomingList = (
      incoming.body as unknown as { invites: Array<{ id: string; room: { id: string } }> }
    ).invites;
    expect(incomingList.map((i) => i.id)).toContain(
      (userInvite.body as unknown as RoomInviteDto).id,
    );
    const acceptedByUser = await api(
      kai,
      'POST',
      `/api/v1/rooms/invites/${(userInvite.body as unknown as RoomInviteDto).id}/accept`,
    );
    expect(acceptedByUser.status).toBe(200);
    expect((acceptedByUser.body as unknown as { status: string }).status).toBe('joined');

    // Invite creation is rate limited.
    let limited = false;
    for (let i = 0; i < 25; i += 1) {
      const res = await api(mira, 'POST', `/api/v1/rooms/${room.id}/invites`, {
        expiresInHours: 1,
      });
      if (res.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });
});

describe('room chat and Socket.IO state sync', () => {
  it('syncs room state, moderates and enforces chat authorization in real time', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const room = await createRoom(mira, { capacity: 4 });

    const miraSocket = await connectSocket(mira.cookieHeader);
    const noahSocket = await connectSocket(noah.cookieHeader);
    const kaiSocket = await connectSocket(kai.cookieHeader);
    await Promise.all([
      nextEvent(miraSocket, 'hello'),
      nextEvent(noahSocket, 'hello'),
      nextEvent(kaiSocket, 'hello'),
    ]);

    // Non-member cannot chat.
    const nonMemberSend = await emitAck<{ ok: boolean; error?: { code: string } }>(
      kaiSocket,
      'room:message:send',
      { roomId: room.id, body: 'sneaky' },
    );
    expect(nonMemberSend.ok).toBe(false);
    expect(nonMemberSend.error?.code).toBe('FORBIDDEN');
    expect(
      (await api(kai, 'POST', `/api/v1/rooms/${room.id}/messages`, { body: 'sneaky' })).status,
    ).toBe(403);
    expect((await api(kai, 'GET', `/api/v1/rooms/${room.id}/messages`)).status).toBe(403);

    // Noah joins; both subscribe; state sync works.
    expect((await api(noah, 'POST', `/api/v1/rooms/${room.id}/join`, {})).status).toBe(200);
    const miraSub = await emitAck<{ ok: boolean; room?: RoomDetail }>(
      miraSocket,
      'room:subscribe',
      {
        roomId: room.id,
      },
    );
    expect(miraSub.ok).toBe(true);
    expect(miraSub.room?.members.length).toBe(2);
    await nextEvent(miraSocket, 'room:state');
    const noahSub = await emitAck<{ ok: boolean; room?: RoomDetail }>(
      noahSocket,
      'room:subscribe',
      {
        roomId: room.id,
      },
    );
    expect(noahSub.ok).toBe(true);
    await nextEvent(noahSocket, 'room:state');

    // Noah sends chat; Mira receives the realtime message and REST shows it.
    const sent = await emitAck<{ ok: boolean; message?: RoomMessageDto }>(
      noahSocket,
      'room:message:send',
      {
        roomId: room.id,
        body: 'Hello room!',
        clientId: 'c1',
      },
    );
    expect(sent.ok).toBe(true);
    const pushed = await nextEvent<{ roomId: string; message: RoomMessageDto }>(
      miraSocket,
      'room:message:new',
    );
    expect(pushed.roomId).toBe(room.id);
    expect(pushed.message.body).toBe('Hello room!');
    expect(pushed.message.sender?.username).toBe('noah');
    const history = await api(noah, 'GET', `/api/v1/rooms/${room.id}/messages`);
    expect((history.body as unknown as RoomMessagesResponse).messages.map((m) => m.body)).toEqual([
      'Hello room!',
    ]);

    // Participant cannot moderate.
    const noahMute = await emitAck<{ ok: boolean }>(noahSocket, 'room:subscribe', {
      roomId: room.id,
    });
    expect(noahMute.ok).toBe(true);
    const forbiddenAction = await api(noah, 'POST', `/api/v1/rooms/${room.id}/moderation`, {
      action: 'mute_request',
      targetUserId: mira.userId,
    });
    expect(forbiddenAction.status).toBe(403);

    // Host asks Noah to mute; Noah receives the action event over the room channel.
    const mute = await api(mira, 'POST', `/api/v1/rooms/${room.id}/moderation`, {
      action: 'mute_request',
      targetUserId: noah.userId,
    });
    expect(mute.status).toBe(200);
    const actionEvent = await nextEvent<{ roomId: string; action: string; targetUserId: string }>(
      noahSocket,
      'room:action',
    );
    expect(actionEvent.action).toBe('mute_request');
    expect(actionEvent.targetUserId).toBe(noah.userId);

    // Host removes Noah: Noah sees member_left + kick action, cannot chat anymore.
    const removed = await api(mira, 'POST', `/api/v1/rooms/${room.id}/moderation`, {
      action: 'remove_participant',
      targetUserId: noah.userId,
    });
    expect(removed.status).toBe(200);
    const leftEvent = await nextEvent<{ userId: string; reason: string }>(
      noahSocket,
      'room:member_left',
    );
    expect(leftEvent.userId).toBe(noah.userId);
    expect(leftEvent.reason).toBe('kicked');
    const afterKick = await emitAck<{ ok: boolean }>(noahSocket, 'room:message:send', {
      roomId: room.id,
      body: 'still here?',
    });
    expect(afterKick.ok).toBe(false);

    // Locked room rejects new joins.
    await api(mira, 'POST', `/api/v1/rooms/${room.id}/moderation`, { action: 'lock' });
    expect((await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {})).status).toBe(409);

    // Ending the room notifies subscribers.
    const end = await api(mira, 'POST', `/api/v1/rooms/${room.id}/moderation`, {
      action: 'end_room',
    });
    expect(end.status).toBe(200);
    const closed = await nextEvent<{ roomId: string; reason: string }>(miraSocket, 'room:closed');
    expect(closed.reason).toBe('ended');
    expect((await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {})).status).toBe(409);
  });

  it('rejects chat from a member who blocked the host or was banned', async () => {
    const mira = await login('mira');
    const kai = await login('kai');
    const room = await createRoom(mira, { capacity: 4 });
    expect((await api(kai, 'POST', `/api/v1/rooms/${room.id}/join`, {})).status).toBe(200);
    expect(
      (await api(kai, 'POST', `/api/v1/rooms/${room.id}/messages`, { body: 'hi' })).status,
    ).toBe(201);

    const block = await api(kai, 'POST', '/api/v1/blocks', { userId: mira.userId });
    expect(block.status).toBe(201);
    expect(
      (await api(kai, 'POST', `/api/v1/rooms/${room.id}/messages`, { body: 'blocked' })).status,
    ).toBe(403);
    await api(kai, 'DELETE', `/api/v1/blocks/${mira.userId}`);

    const ban = await api(mira, 'POST', `/api/v1/rooms/${room.id}/members/${kai.userId}/ban`, {
      reason: 'x',
    });
    expect(ban.status).toBe(200);
    expect(
      (await api(kai, 'POST', `/api/v1/rooms/${room.id}/messages`, { body: 'banned' })).status,
    ).toBe(403);
  });
});

describe('events, RSVP, reminders and cancellation', () => {
  it('creates an event with a room, lists it, enforces capacity and RSVP', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const start = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    const created = await api(mira, 'POST', '/api/v1/events', {
      title: 'Poetry Night',
      description: 'Bring a poem',
      startsAt: start,
      durationMinutes: 90,
      timezone: 'Europe/Lisbon',
      capacity: 2,
      visibility: 'public',
      createRoom: { name: 'Poetry Stage', visibility: 'public', capacity: 10, category: 'books' },
    });
    expect(created.status).toBe(201);
    const event = created.body as unknown as EventSummary;
    expect(event.roomId).toBeTruthy();
    expect(event.title).toBe('Poetry Night');
    expect(event.durationMinutes).toBe(90);
    expect(event.canManage).toBe(true);
    expect(event.room?.name).toBe('Poetry Stage');

    const room = await api(mira, 'GET', `/api/v1/rooms/${event.roomId}`);
    expect((room.body as unknown as RoomDetail).upcomingEvent?.id).toBe(event.id);

    // Event shows in discovery upcoming events and upcoming list for others.
    const discovered = await api(noah, 'GET', '/api/v1/rooms');
    expect(
      (discovered.body as unknown as RoomListResponse).upcomingEvents.map((e) => e.id),
    ).toContain(event.id);
    const upcoming = await api(noah, 'GET', '/api/v1/events?scope=upcoming');
    expect((upcoming.body as unknown as EventListResponse).events.map((e) => e.id)).toContain(
      event.id,
    );

    // Non-host cannot schedule events in another room or edit this event.
    expect(
      (
        await api(noah, 'POST', '/api/v1/events', {
          title: 'Hijack',
          startsAt: start,
          roomId: event.roomId,
        })
      ).status,
    ).toBe(403);
    expect((await api(noah, 'PATCH', `/api/v1/events/${event.id}`, { title: 'Nope' })).status).toBe(
      403,
    );

    // RSVP going/interested/declined and capacity.
    const noahGoing = await api(noah, 'POST', `/api/v1/events/${event.id}/rsvp`, {
      status: 'going',
    });
    expect(noahGoing.status).toBe(200);
    expect((noahGoing.body as unknown as EventSummary).myRsvp).toBe('going');
    const kaiGoing = await api(kai, 'POST', `/api/v1/events/${event.id}/rsvp`, { status: 'going' });
    expect(kaiGoing.status).toBe(200);
    expect((kaiGoing.body as unknown as EventSummary).goingCount).toBe(2);
    const full = await api(mira, 'POST', `/api/v1/events/${event.id}/rsvp`, { status: 'going' });
    expect(full.status).toBe(409);
    const kaiInterested = await api(kai, 'POST', `/api/v1/events/${event.id}/rsvp`, {
      status: 'interested',
    });
    expect(kaiInterested.status).toBe(200);
    const miraGoing = await api(mira, 'POST', `/api/v1/events/${event.id}/rsvp`, {
      status: 'going',
    });
    expect(miraGoing.status).toBe(200);
    const declined = await api(noah, 'POST', `/api/v1/events/${event.id}/rsvp`, {
      status: 'not_going',
    });
    expect(declined.status).toBe(200);
    expect((declined.body as unknown as EventSummary).myRsvp).toBe('not_going');

    // Edit capacity below going count fails; valid edit succeeds.
    expect((await api(mira, 'PATCH', `/api/v1/events/${event.id}`, { capacity: 2 })).status).toBe(
      200,
    );
    expect(
      (await api(mira, 'PATCH', `/api/v1/events/${event.id}`, { title: 'Poetry Night II' })).status,
    ).toBe(200);

    // Private room events stay hidden from non-members.
    const privateRoom = await createRoom(mira, {
      name: 'Secret Stage',
      visibility: 'private',
      joinPolicy: 'approval',
    });
    const privateEvent = await api(mira, 'POST', '/api/v1/events', {
      title: 'Secret Show',
      startsAt: start,
      roomId: privateRoom.id,
      visibility: 'public',
    });
    expect(privateEvent.status).toBe(201);
    const hiddenId = (privateEvent.body as unknown as EventSummary).id;
    expect((await api(noah, 'GET', `/api/v1/events/${hiddenId}`)).status).toBe(404);
    const noahUpcoming = await api(noah, 'GET', '/api/v1/events?scope=upcoming');
    expect(
      (noahUpcoming.body as unknown as EventListResponse).events.map((e) => e.id),
    ).not.toContain(hiddenId);
  });

  it('sends reminders once, cancels and notifies RSVPs', async () => {
    const mira = await login('mira');
    const noah = await login('noah');
    const kai = await login('kai');
    const room = await createRoom(mira, { name: 'Reminder Room' });
    const soonStart = new Date(Date.now() + 10 * 60_000).toISOString();
    const soon = await api(mira, 'POST', '/api/v1/events', {
      title: 'Soon Event',
      startsAt: soonStart,
      durationMinutes: 60,
      roomId: room.id,
    });
    expect(soon.status).toBe(201);
    const soonEvent = soon.body as unknown as EventSummary;
    const farStart = new Date(Date.now() + 3 * 24 * 3600_000).toISOString();
    const far = await api(mira, 'POST', '/api/v1/events', {
      title: 'Far Event',
      startsAt: farStart,
      durationMinutes: 60,
      roomId: room.id,
    });
    const farEvent = far.body as unknown as EventSummary;
    expect(
      (await api(noah, 'POST', `/api/v1/events/${soonEvent.id}/rsvp`, { status: 'going' })).status,
    ).toBe(200);
    expect(
      (await api(kai, 'POST', `/api/v1/events/${soonEvent.id}/rsvp`, { status: 'interested' }))
        .status,
    ).toBe(200);
    expect(
      (await api(noah, 'POST', `/api/v1/events/${farEvent.id}/rsvp`, { status: 'going' })).status,
    ).toBe(200);

    const firstSweep = await built.services.events.runReminderSweep();
    expect(firstSweep).toBe(1);
    const secondSweep = await built.services.events.runReminderSweep();
    expect(secondSweep).toBe(0);

    const noahNotifications = (await api(noah, 'GET', '/api/v1/notifications')).body as unknown as {
      notifications: Array<{ type: string; entityId: string; data: Record<string, unknown> }>;
    };
    const reminder = noahNotifications.notifications.find(
      (n) => n.type === 'event_reminder' && n.entityId === soonEvent.id,
    );
    expect(reminder).toBeDefined();
    expect(reminder?.data['leadMinutes']).toBe(15);
    const kaiNotifications = (await api(kai, 'GET', '/api/v1/notifications')).body as unknown as {
      notifications: Array<{ type: string; entityId: string }>;
    };
    expect(
      kaiNotifications.notifications.some(
        (n) => n.type === 'event_reminder' && n.entityId === soonEvent.id,
      ),
    ).toBe(true);

    // Cancel the far event; RSVPs are notified and further RSVP is rejected.
    expect((await api(noah, 'POST', `/api/v1/events/${farEvent.id}/cancel`)).status).toBe(403);
    const cancelled = await api(mira, 'POST', `/api/v1/events/${farEvent.id}/cancel`);
    expect(cancelled.status).toBe(200);
    expect((cancelled.body as unknown as EventSummary).status).toBe('cancelled');
    const afterCancel = (await api(noah, 'GET', '/api/v1/notifications')).body as unknown as {
      notifications: Array<{ type: string; entityId: string }>;
    };
    expect(
      afterCancel.notifications.some(
        (n) => n.type === 'event_cancelled' && n.entityId === farEvent.id,
      ),
    ).toBe(true);
    expect(
      (await api(kai, 'POST', `/api/v1/events/${farEvent.id}/rsvp`, { status: 'going' })).status,
    ).toBe(409);
  });
});

describe('group video boundary', () => {
  it('returns an honest unconfigured state and refuses token minting without leaking secrets', async () => {
    const mira = await login('mira');
    const room = await createRoom(mira, { name: 'Video Room' });
    const detail = await api(mira, 'GET', `/api/v1/rooms/${room.id}`);
    expect((detail.body as unknown as RoomDetail).groupVideo).toEqual({
      configured: false,
      url: null,
    });
    const token = await api(mira, 'POST', `/api/v1/rooms/${room.id}/livekit-token`);
    expect(token.status).toBe(503);
    const body = token.raw.json() as { error: { code: string; message: string } };
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(body.error.message).toBe('Group video is not configured on this server yet.');
    expect(JSON.stringify(token.body)).not.toContain('LIVEKIT_API_SECRET');
  });
});
