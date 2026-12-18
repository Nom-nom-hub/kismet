# Kismet WebSocket Events

Transport: **Socket.IO 4** attached to the same HTTP server as the API.

- Path: `/socket.io` (client `io(wsUrl, { path: '/socket.io', withCredentials: true })`)
- Transports: `websocket` (preferred), `polling` fallback
- CORS: same exact-origin allowlist and credentials as the HTTP API
- Limits: `maxHttpBufferSize` 64 KB, `pingInterval` 20 s, `pingTimeout` 15 s, `connectTimeout` 10 s
- Namespaces (reserved): `/` (app), `/admin` (reserved for Phase 8)

## Phase 1 status

**Transport only.** The server accepts connections and logs connect/disconnect at debug level.
**No client events are registered and no product data is accepted.** There is nothing to
authorize yet, and nothing in the gateway can mutate state.

> Security warning: connections are unauthenticated in Phase 1. Do not expose this gateway as
> a feature until Phase 3 adds handshake authentication, event authorization and rate limits.

Verified in Phase 1: Engine.IO v4 polling handshake (`GET /socket.io/?EIO=4&transport=polling`)
returns the open packet with `sid`, `upgrades: ["websocket"]`, `pingInterval`, `pingTimeout`.

## Wire contract (defined in `@kismet/realtime`, enforced from Phase 3)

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

## Planned event catalogue (names reserved; not implemented until the listed phase)

### Phase 3 — Gateway + WebRTC signaling

- Client → server: `rtc.offer`, `rtc.answer`, `rtc.ice_candidate`, `rtc.renegotiate`,
  `rtc.device_changed` (notification only), `call.end`.
- Server → client: `rtc.offer`, `rtc.answer`, `rtc.ice_candidate`, `rtc.peer_state`
  (`connected`/`disconnected`/`failed`), `rtc.ice_restart_requested`, `call.ended`.
- Signaling payloads carry SDP/ICE only for the active match; no private profile data.
- Handshake: authenticate with the session cookie during the Socket.IO handshake; reject
  unauthenticated sockets. Per-socket and per-event rate limits.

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

## Client usage (planned)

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
- Phase 3 adds integration tests: unauthenticated handshake rejected; invalid envelope
  rejected; events for channels the socket has not joined are rejected; rate limits enforced.
- Phase 3/6 add browser-context tests with two peers for signaling + media negotiation.
