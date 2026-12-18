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

### Phase 4 — Matchmaking

- Client → server: `matchmaking.join` (mode + preferences), `matchmaking.leave`,
  `matchmaking.skip`, `matchmaking.reconnect`.
- Server → client: `matchmaking.queued` (position estimate, no other user ids),
  `matchmaking.found` (match id + public peer card only if privacy allows), `matchmaking.timeout`,
  `matchmaking.cancelled`, `matchmaking.error`.
- No private data (emails, DOB, IPs, block lists) in match events.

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
- Phase 3/6 add browser-context tests with two peers for signaling + media negotiation.
