# Kismet WebSocket Events

Transport: **Socket.IO 4** attached to the same HTTP server as the API.

- Path: `/socket.io` (client `io(wsUrl, { path: '/socket.io', withCredentials: true })`)
- Transports: `websocket` (preferred), `polling` fallback
- CORS: same exact-origin allowlist and credentials as the HTTP API
- Limits: `maxHttpBufferSize` 64 KB, `pingInterval` 20 s, `pingTimeout` 15 s, `connectTimeout` 10 s
- Namespaces (reserved): `/` (app), `/admin` (reserved for Phase 8)

## Phase 2 status — authenticated transport, hello/presence only

The Socket.IO gateway now **authenticates the handshake from the `kismet_session` cookie**:
the cookie value is hashed with SHA-256 and resolved against `sessions` (same lookup as HTTP).
Missing, expired, revoked, idle-timeout or restricted sessions are rejected. The Socket.IO
middleware answers `next(new Error('unauthorized'))`, so the client receives a
`connect_error` with message `unauthorized` and never reaches the `connection` handler.

No product events exist yet beyond an authenticated greeting and a presence check:

| Direction       | Event           | Payload / ack                                                          | Notes                                                    |
| --------------- | --------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- |
| server → client | `hello`         | `{ userId, username, serverTime }` (emitted on connect)                | Confirms who the server resolved from the session cookie |
| client → server | `presence:ping` | optional payload ignored; ack `{ ok: true, online: true, serverTime }` | Cheap authenticated round-trip; does not mutate state    |

Verified in Phase 2 by an API integration test that opens real Engine.IO v4 polling
handshakes with `fetch`: without a cookie (or with an invalid one) the connect attempt is
answered with `44{"message":"unauthorized"}`; with a valid session cookie the client
receives the connect ack and the `hello` event carrying the member's username.

`hello`/`presence:ping` are plain Socket.IO events; the enveloped event catalogue below is
reserved for Phase 3 onwards.

## Phase 4 status — matchmaking

Matchmaking uses named `matchmaking:*` events on the same session-authenticated Socket.IO
connection (no REST routes). Every client event is validated with a Zod schema from
`@kismet/validation`, re-checks the session, is rate limited (30 events / 10 s per member) and
answers with an ack `{ ok: true, state?, requeued?, skippedToday?, skipLimit? }` or
`{ ok: false, error: { code, message } }`. Server events go to the member's per-user channel.

| Direction       | Event                  | Payload                                                                                                                                                                | Who / when                                                                                                                                   |
| --------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| client → server | `matchmaking:join`     | `{ filters?: { sharedInterests?, language?, topic?, region?, widenIfWaiting? } }`                                                                                      | any eligible member not queued/matched/in a call; duplicate join → `CONFLICT`; ineligible → `FORBIDDEN`; invalid filter → `VALIDATION_ERROR` |
| client → server | `matchmaking:leave`    | `{}`                                                                                                                                                                   | queued member; removes the queue row and emits `matchmaking:left`                                                                            |
| client → server | `matchmaking:status`   | `{}`                                                                                                                                                                   | any member; returns and emits current status; for an active match also re-emits `matchmaking:matched` (restores peer info)                   |
| client → server | `matchmaking:widen`    | `{}`                                                                                                                                                                   | queued member; relaxes filters and tries to pair immediately                                                                                 |
| client → server | `matchmaking:skip`     | `{ matchId }`                                                                                                                                                          | member in that active match; daily skip limit (`RATE_LIMITED` over limit, match stays active); ends call+match `skipped`, requeues skipper   |
| server → client | `matchmaking:queued`   | `{ state: 'queued', position, estimatedWaitSeconds, waitingSince, filters, widenAvailable, widened, noMatch }`                                                         | after join, widen or requeue                                                                                                                 |
| server → client | `matchmaking:status`   | same status payload, or `{ state: 'idle' }` / `{ state: 'matched', matchId, callId }`                                                                                  | live position/estimate updates while queued and on request                                                                                   |
| server → client | `matchmaking:matched`  | `{ matchId, callId, role: 'caller' or 'callee', mode, peer: { id, username, displayName, avatarUrl }, sharedInterests: string[], commonLanguage, filters, expiresAt }` | both matched members; followed by `call.ringing` (caller) and `call.incoming` (callee)                                                       |
| server → client | `matchmaking:no_match` | `{ since, suggestion: 'widen_or_wait', message }`                                                                                                                      | queued member with restrictive filters after the no-match delay (still queued)                                                               |
| server → client | `matchmaking:timeout`  | `{ reason: 'timeout' }`                                                                                                                                                | queued member whose wait timed out; queue row removed                                                                                        |
| server → client | `matchmaking:left`     | `{ state: 'idle' }`                                                                                                                                                    | after leaving the queue                                                                                                                      |
| server → client | `matchmaking:ended`    | `{ matchId, callId, outcome: 'completed' or 'skipped' or 'expired' or 'peer_left' }`                                                                                   | both members when a match ends (call ended, skip or TTL expiry)                                                                              |

Call events gained `call.ringing` (server → caller when a match starts a call automatically);
`call.ended` reasons gained `skipped` and `expired`. Match events never include emails, dates
of birth, block lists or exact locations. See [docs/MATCHMAKING.md](docs/MATCHMAKING.md) and
[ADR-0013](docs/adr/0013-matchmaking-queue-and-redis-fallback.md).

## Phase 3 status — 1:1 call signaling

The gateway now handles 1:1 call signaling as named Socket.IO events on the same
session-authenticated connection. Every client event is validated with a Zod schema from
`@kismet/validation` and authorized against the PostgreSQL `calls` row. Each event answers
with an ack: `{ ok: true, callId? }` or `{ ok: false, error: { code, message } }` (`code` is
one of the shared error codes such as `VALIDATION_ERROR`, `FORBIDDEN`, `NOT_FOUND`,
`CONFLICT`, `RATE_LIMITED`, `UNAUTHENTICATED`).

| Direction       | Event                | Payload                                                      | Who / when                                                                                                                                 |
| --------------- | -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| client → server | `call.invite`        | `{ calleeUsername }`                                         | any member; target must be an active, callable profile; not self; neither side in an active call                                           |
| client → server | `call.accept`        | `{ callId }`                                                 | callee, while `ringing`                                                                                                                    |
| client → server | `call.reject`        | `{ callId }`                                                 | callee, while `ringing`                                                                                                                    |
| client → server | `call.cancel`        | `{ callId }`                                                 | caller, while `ringing`                                                                                                                    |
| client → server | `call.offer`         | `{ callId, sdp }`                                            | caller, while `accepted` (SDP ≤ 20,000 chars, `type: 'offer'`)                                                                             |
| client → server | `call.answer`        | `{ callId, sdp }`                                            | callee, while `accepted` (SDP ≤ 20,000 chars, `type: 'answer'`)                                                                            |
| client → server | `call.ice`           | `{ callId, candidate }`                                      | either participant, while `accepted`; candidate string ≤ 4,096 chars, `sdpMid` ≤ 64 chars, other fields ≤ 256 chars                        |
| client → server | `call.rejoin`        | `{ callId }`                                                 | callee, while `accepted`; asks the caller to rebuild the connection                                                                        |
| client → server | `call.hangup`        | `{ callId }`                                                 | either participant, while `ringing` or `accepted`                                                                                          |
| server → client | `call.incoming`      | `{ callId, from: { id, username, displayName, avatarUrl } }` | both participants when an invite is created                                                                                                |
| server → client | `call.accepted`      | `{ callId }`                                                 | both participants when the callee accepts                                                                                                  |
| server → client | `call.rejected`      | `{ callId }`                                                 | both participants when the callee declines                                                                                                 |
| server → client | `call.cancelled`     | `{ callId }`                                                 | both participants when the caller cancels                                                                                                  |
| server → client | `call.offer`         | `{ callId, sdp }`                                            | relayed to the callee                                                                                                                      |
| server → client | `call.answer`        | `{ callId, sdp }`                                            | relayed to the caller                                                                                                                      |
| server → client | `call.ice`           | `{ callId, candidate }`                                      | relayed to the other participant                                                                                                           |
| server → client | `call.peer_rejoined` | `{ callId }`                                                 | caller, after the callee reconnected and sent `call.rejoin`                                                                                |
| server → client | `call.active`        | `{ callId, role, status, peer }`                             | on connect, if the member has an active call (restores it after a page refresh)                                                            |
| server → client | `call.ended`         | `{ callId, reason }`                                         | both participants; reason is `hangup`, `rejected`, `cancelled`, `no_answer`, `peer_left`, `session_ended`, `session_expired` or `replaced` |

Rules:

- Sockets join the `user:<uuid>` room for their own user id on connect; server events go only
  to the two participants' `user:` rooms. No client can join another user's room.
- A non-participant gets `FORBIDDEN`; an unknown call id gets `NOT_FOUND`; a wrong role (for
  example `call.offer` from the callee) gets `FORBIDDEN`; a wrong call state gets `CONFLICT`.
- In-memory per-user rate limits (sliding window): 120 events per 10 s overall, 10 invites per
  minute, 80 ICE candidates per 10 s. Over the limit returns `RATE_LIMITED` without ending
  the call.
- Each event re-checks that the socket's session is still active. On logout, revocation or
  expiry, the session's sockets are closed and its active call ends with `session_ended` or
  `session_expired`. A 15 s background sweep also closes sockets whose sessions expired.
- Timers: ring timeout 60 s (`no_answer`); disconnect grace 15 s (`peer_left`). A disconnect
  during a call that reconnects within 15 s keeps the call alive so the client can rejoin.
- No SDP, ICE candidates, audio or video are stored server-side. The `calls` row holds
  participants, status, end reason and timestamps only.

## Wire contract (reserved for later phases, in `@kismet/realtime`)

Every **client → server** event payload is an envelope:

```jsonc
{
  "event": "match.skip", // 2–64 chars, ^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){0,2}$
  "id": "c4f1a0d2-…", // optional correlation id, 8–64 chars
  "payload": {}, // optional; validated per event by a Zod schema
}
```

`parseRealtimeEnvelope(raw)` returns `{ ok: true, value }` or `{ ok: false, issues: string[] }`.
The server rejects invalid envelopes with a typed `error` event; it never throws on bad input.

**Server → client** events also carry `event` + `payload` (+ `id` when acknowledging a client
event). Server errors use `{ "event": "error", "payload": { "code": "…", "message": "…", "requestId": "…" } }`.

## Channels (server-side Socket.IO rooms)

Channel helpers in `@kismet/realtime` validate UUIDs and lower-case them to prevent channel
injection:

| Helper                    | Channel               | Members                                | Purpose                                       |
| ------------------------- | --------------------- | -------------------------------------- | --------------------------------------------- |
| `userChannel(userId)`     | `user:<uuid>`         | the user's own authenticated sockets   | notifications, friend requests, unread counts |
| `conversationChannel(id)` | `conversation:<uuid>` | participants of the conversation       | message delivery, typing, read receipts       |
| `matchChannel(id)`        | `match:<uuid>`        | the two matched users during the match | WebRTC signaling, in-call chat                |
| `roomChannel(id)`         | `room:<uuid>`         | authorized members of the room         | room state, chat, SFU coordination events     |

**Authorization rule**: a socket may join a channel only after the server verifies membership
or ownership from PostgreSQL (never from client-supplied ids). Leave channels on disconnect,
block, kick, restriction or match end.

## Planned event catalogue (later phases)

Phase 4 matchmaking is implemented above with named events (`matchmaking:*`).

### Phase 5 — Social

- `message.send` (ack with server id + timestamp), `message.delivered`, `message.read`,
  `message.deleted`, `message.reaction`, `typing.start` / `typing.stop`.
- `friend.request`, `friend.accepted`, `friend.removed` (push only; mutations go through HTTP).
- `notification.created`, `notification.read`, `unread.counts`.

### Phase 6 — Rooms

- `room.state` (participants, roles, capacity), `room.participant_joined` / `_left`,
  `room.role_changed`, `room.kicked`, `room.ended`, `room.chat_message`, `room.speaking`
  (active speaker hint), `room.sfu_token_refresh`.
- Media itself flows through the SFU (LiveKit), never through Socket.IO.

### Phase 8 — Admin

- Namespace `/admin`, admin-authenticated. `admin.queue.updated`, `admin.health.updated`.
  Admin events are never sent on the member namespace.

## Client usage (Phase 3, implemented in `apps/web/src/lib/call.tsx`)

```ts
const socket = io({
  path: '/socket.io',
  withCredentials: true,
  transports: ['websocket', 'polling'],
});
socket.timeout(8000).emit('call.invite', { calleeUsername: 'noah' }, (error, ack) => {
  /* ack: { ok: true, callId } | { ok: false, error } */
});
```

## Client usage (reserved envelope form, later phases)

```ts
// Phase 3+ sketch
const socket = io(clientConfig.VITE_WS_URL, {
  path: '/socket.io',
  withCredentials: true,
  transports: ['websocket', 'polling'],
});
socket.emit('rtc.offer', { event: 'rtc.offer', payload: { matchId, sdp } });
```

## Testing plan

- Envelope validation unit tests exist (`@kismet/realtime`).
- Phase 2 integration test: unauthenticated handshake rejected; valid session cookie receives
  `hello` (`apps/api/src/__tests__/identity.test.ts`).
- Phase 3 adds integration tests: invalid envelope rejected; events for channels the socket
  has not joined are rejected; per-event rate limits enforced.
- Phase 3 adds browser-context tests with two peers for signaling + media negotiation.
- Phase 4 adds `apps/api/src/__tests__/matchmaking.test.ts` (Socket.IO join/status/matched/
  leave/timeout/skip/reconnect/block/restriction/expiry plus concurrent joins against embedded
  PostgreSQL) and `e2e/match-flow.spec.ts` (two browser contexts matched into a live call).

## Phase 5 status — messaging and notification push

The Phase 5 events run on the same authenticated handshake and per-user channel as signaling
(`userChannel(userId)`). Conversation events are emitted only to the two participants' user
channels; each client event re-checks the session, validates its payload with Zod and applies
per-user rate limits.

### Client → server

| Event            | Payload                               | Ack                                                                                                                                                                        |
| ---------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `message:send`   | `{ conversationId, body, clientId? }` | `{ ok: true, message }` or `{ ok: false, error: { code, message } }`; participant, friendship/DM policy, block and restriction checks; saved in PostgreSQL before emitting |
| `message:typing` | `{ conversationId, isTyping }`        | `{ ok: true }`; ephemeral, relays `typing` to the peer, never stored                                                                                                       |
| `message:read`   | `{ conversationId, messageId? }`      | `{ ok: true, lastReadAt }`; advances `conversation_participants.last_read_at` and emits `message:read`                                                                     |

### Server → client

| Event              | Payload                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `message:new`      | Message DTO (`id`, `conversationId`, `senderId`, `body`, `createdAt`, reactions, `readByPeer`, echoed `clientId`) sent to both participants |
| `message:reaction` | `{ messageId, conversationId, reactions }`                                                                                                  |
| `message:deleted`  | `{ messageId, conversationId, deletedAt, deleted: true }`                                                                                   |
| `message:read`     | `{ conversationId, userId, lastReadAt, messageId }`                                                                                         |
| `typing`           | `{ conversationId, userId, isTyping }` sent only to the other participant                                                                   |
| `notification:new` | Notification DTO pushed when a notification is created (categories disabled by preference are never created or pushed)                      |

A blocked user's `message:send`, `message:typing` and REST message writes are rejected with
`FORBIDDEN`; non-participants are rejected on every event. Message bodies are never logged.
See [ADR-0014](docs/adr/0014-messaging-delivery-and-receipts.md) for delivery and receipt
semantics. Phase 5 integration tests live in `apps/api/src/__tests__/social.test.ts`.

## Phase 6 — room state sync and room chat

Room events use the same authenticated Socket.IO connection and envelope as everything else.
A client subscribes to a room channel with `room:subscribe`; the server re-checks room access
on every subscribe and re-checks membership, bans, blocks, session state and rate limits on
every event. Clients never receive or set roles themselves.

- Channel: `roomChannel(roomId)` → `room:<room uuid lowercase>`
- Limits (`ROOM_RATE_LIMITS`): 60 room events per 10 s per member; 20 chat sends per 10 s.

### Client → server

| Event               | Payload                       | Ack                                                                                                                                                                                                             |
| ------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room:subscribe`    | `{ roomId }`                  | `{ ok: true, room }` (room detail state, members, myRole, groupVideo) or `{ ok: false, error: { code, message } }`; joins the room channel and rejects non-members, blocked pairs, banned users and ended rooms |
| `room:unsubscribe`  | `{ roomId }`                  | `{ ok: true, roomId }`; leaves the room channel                                                                                                                                                                 |
| `room:message:send` | `{ roomId, body, clientId? }` | `{ ok: true, message }` or `{ ok: false, error }`; member only, rejects banned/kicked/blocked/restricted, persists a `messages` row then broadcasts `room:message:new`                                          |

### Server → client (room channel unless noted)

| Event                | Payload                                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room:state`         | Full room detail snapshot (same shape as `GET /api/v1/rooms/:id`, including `members`, `myRole`, `groupVideo`, `status`, `isLocked`)                             |
| `room:updated`       | Room detail snapshot after edits, role changes, lock/unlock, capacity or metadata changes                                                                        |
| `room:member_joined` | `{ roomId, member }` (new or approved member)                                                                                                                    |
| `room:member_left`   | `{ roomId, userId, reason }` (`left`, `kicked`, `banned`)                                                                                                        |
| `room:closed`        | `{ roomId, reason }` (`ended`, `expired`, `deleted`); clients leave the room view and refresh lists                                                              |
| `room:message:new`   | Room message DTO (`id`, `conversationId`, `roomId`, `senderId`, `sender`, `body`, `createdAt`, echoed `clientId`)                                                |
| `room:action`        | `{ roomId, action, actorId, targetUserId? }` for `mute_request`, `remove_participant`, `lock`, `unlock`, `end_room`; host/mod controls update server state first |

Room chat REST writes (`POST /api/v1/rooms/:id/messages`) emit the same `room:message:new`
event so REST fallback and Socket.IO clients stay in sync. Tests:
`apps/api/src/__tests__/rooms.test.ts` (room state sync, host actions, chat authorization for
non-members, blocked and banned users).
