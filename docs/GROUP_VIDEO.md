# Group Video (LiveKit SFU)

Group video rooms use [LiveKit](https://livekit.io/), an open-source SFU, as the media server.
Kismet never uses a full-mesh P2P call for group rooms and never renders a fake participant
grid.

## Configuration

Environment variables (already validated by `@kismet/config`; see `.env.example`):

| Variable             | Meaning                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `LIVEKIT_ENABLED`    | `true` to enable group video. Default `false`: API/UI report the honest unconfigured state                             |
| `LIVEKIT_URL`        | WebSocket URL the browser connects to, e.g. `ws://localhost:7880` locally or `wss://livekit.example.com` in production |
| `LIVEKIT_API_KEY`    | API key; must match the LiveKit server's `LIVEKIT_KEYS`                                                                |
| `LIVEKIT_API_SECRET` | API secret, **server-side only**; never sent to the browser or logged                                                  |

When `LIVEKIT_ENABLED=true`, config validation requires all three values. If any is missing
while enabled, the adapter treats itself as unconfigured instead of half-working.

### Local Compose profile

The Compose stack includes an optional `livekit` service behind the `livekit` profile:

```bash
npm run docker:livekit
# equivalent: docker compose --env-file .env -f infra/docker/docker-compose.yml --profile livekit up --build
# or: docker compose --env-file .env -f infra/docker/docker-compose.yml --profile livekit up livekit
```

It exposes `7880/tcp` (HTTP/WebSocket), `7881/tcp` (RTC over TCP) and `7882/udp` (RTC UDP)
and reads `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` (defaults are the Compose dev key and a
placeholder secret — change them for anything real). The service runs with `--dev`; use a
real LiveKit config with TLS in production. The dev Compose command was added in Phase 1; it
has **not** been run in this sandbox (no Docker).

`LIVEKIT_URL` is returned to browsers when minting a token. In Compose on a single host,
`ws://localhost:7880` works from the browser; the API container's best-effort admin calls
(remove participant / delete room) need a URL reachable from that container. For production
use a public `wss://` URL reachable by both browsers and the API.

## Token security contract

Implementation: `apps/api/src/services/livekit.ts` (`LiveKitAdapter`), tested in
`apps/api/src/__tests__/livekit.test.ts`; see ADR
[0015](adr/0015-livekit-sfu-token-security.md).

- **Server-side minting only.** `POST /api/v1/rooms/:id/livekit-token` is authenticated and
  requires active room membership; the API calls `AccessToken` from
  `livekit-server-sdk` with `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`. Route code never sees the
  secret.
- **Namespaced rooms.** LiveKit room name = `kismet_room_<room uuid without dashes>` and is
  persisted to `rooms.sfu_room_name` the first time a token is minted.
- **Identity = Kismet user id.** `identity` (JWT `sub`) is the member's UUID. `name` is the
  display name and metadata carries `{ role, roomId }`. No email or private profile data.
- **Least-privilege grants.** Every token has `roomJoin: true`, `room: <namespaced name>`,
  `canPublish: true`, `canSubscribe: true`, `canPublishData: false`. Only hosts, co-hosts and
  moderators also receive `roomAdmin: true`. Tokens never include `roomList`, `roomCreate`,
  `ingressAdmin`, recording or other rooms.
- **Short lifetime.** Tokens expire after 2 hours; a fresh token is minted for each join.
- **No secret leakage.** The API returns only `{ token, url, roomName, identity, expiresAt }`
  and room details expose `groupVideo: { configured, url }`. Tests assert the secret does not
  appear in the token, response or public config.
- **No hardcoded credentials.** Missing dependencies/data return
  `SERVICE_UNAVAILABLE` ("Group video is not configured on this server yet.") when LiveKit is
  off.

## Web room view

`apps/web/src/components/GroupVideoPanel.tsx` uses `livekit-client` directly (no React wrapper
library):

- **Honest state:** when `room.groupVideo.configured` is false the panel says "Group video is
  not configured on this server yet." and shows no join button and no grid. If a token request
  returns 503 or the LiveKit server is unreachable, the error is shown with a Retry button;
  nothing is faked.
- **Real connection:** `Join group video` fetches a token, connects `new Room()` to
  `LIVEKIT_URL` with the JWT, and enables mic/camera (device permission errors are reported
  without faking tracks). Leaving disconnects.
- **Tiles:** a grid of local and remote participants with attached camera tracks, camera-off
  placeholder, mic/camera icons, per-participant connection quality and an active-speaker
  highlight (`RoomEvent.ActiveSpeakersChanged`).
- **Controls:** mic and camera toggles, audio/video input device selectors
  (`Room.getLocalDevices` + `room.switchActiveDevice`), leave button, connection state badge
  and automatic LiveKit reconnection state (`reconnecting`/`connected`).
- **Host/mod controls** (Members panel on the room page): ask to mute (`mute_request`),
  remove participant, ban, lock/unlock room, end room for all. Lock and end update Kismet's
  database first (source of truth) and publish `room:action`/`room:closed` on Socket.IO. When
  LiveKit is configured the API also makes best-effort `RoomServiceClient.removeParticipant`
  and `deleteRoom` calls; if that admin call fails it is logged and does not roll back the
  Kismet decision.
- **Room chat:** text chat on the room page uses the existing `messages` table and the
  Socket.IO room channel (see [ROOMS.md](ROOMS.md)); it works even when video is unconfigured.

## Verification: run vs not run

- **Run:** LiveKit adapter unit tests (grant contents, identity, namespaced room scoping,
  host vs participant grants, 2-hour expiry, unconfigured behavior, no secret leakage);
  API tests for the unconfigured token endpoint (503 + message) and unconfigured room detail;
  Playwright room flow asserting the honest unconfigured panel and token refusal; full UI
  build/typecheck/lint.
- **Not run here:** an actual LiveKit media connection (no LiveKit server or Docker in the
  sandbox; the Compose LiveKit service was not started). The browser UI's connected-call path
  is implemented against the real `livekit-client` API and typechecked/built, but a real
  multi-party audio/video call and the LiveKit admin API calls (remove participant, delete
  room) were not exercised against a running SFU. Run the Compose profile on a Docker host
  and test with two browsers before relying on group video in production.
