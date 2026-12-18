# ADR-0015: LiveKit SFU for group rooms and token security

- Status: Accepted
- Date: 2026-12-18
- Phase: 6

## Context

Kismet Phase 5 shipped 1:1 calls with WebRTC P2P signaling and deferred group video and in-call
text chat. Phase 6 needs group video rooms that are self-hostable, work behind NAT with a
single media server per room, and keep the API server as the authority for who may join or
moderate. The project cannot rely on paid hosted accounts or external credentials; every
credential-dependent part must be an honest integration boundary.

## Decision

1. **Use LiveKit (open-source SFU)** via `livekit-server-sdk` on the API and `livekit-client`
   in the browser. LiveKit is self-hostable with a single container (Compose profile
   `livekit`), has official server and browser SDKs, and provides SFU routing, active-speaker
   events, connection quality, reconnection and server-side admin APIs without building an
   SFU.
2. **No full-mesh P2P for group rooms.** Mesh calls do not scale past a handful of
   participants and expose every participant's IP; the existing P2P signaling stays for 1:1
   matching calls only. There is no P2P fallback for rooms.
3. **Adapter boundary.** Route and room services depend on `LiveKitAdapter`
   (`apps/api/src/services/livekit.ts`) with `configured`, `getPublicConfig()`,
   `roomNameFor()`, `mintToken()`, `removeParticipant()` and `endRoom()`. A real LiveKit server
   or a test adapter can be swapped in without touching HTTP handlers. `LIVEKIT_ENABLED`,
   `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` come from validated config.
4. **Honest unconfigured state.** When LiveKit is disabled or incomplete, the room API reports
   `groupVideo: { configured: false, url: null }`, the token endpoint returns 503 with
   "Group video is not configured on this server yet.", and the web panel shows that message
   with no join button and no fake grid.
5. **Token security rules.**
   - Mint tokens only on the server with the LiveKit server SDK. The API secret never leaves
     the server; only the JWT and public WebSocket URL reach the browser.
   - Room names are namespaced `kismet_room_<uuid without dashes>` and stored per room.
   - `identity` is the Kismet user id; `name` is the display name; metadata holds only
     `{ role, roomId }`.
   - Grants are scoped to that one room: `roomJoin`, `room`, `canPublish`, `canSubscribe`,
     `canPublishData: false`; `roomAdmin` only for host, co-host and moderator. No room list,
     create, ingress, recording or other-room grants.
   - Token TTL is 2 hours; tokens are minted only for active room members of an active,
     unlocked/ended-checked room, and never for banned members or members who blocked the
     host.
6. **Kismet owns authorization and role state.** Socket.IO room events and REST moderation
   endpoints update Kismet's database first and publish room state. LiveKit admin calls
   (`removeParticipant`, `deleteRoom`) are best-effort follow-ups when configured; failures
   are logged and never roll back the Kismet decision. Clients never grant themselves roles.
7. **Room chat uses the existing messaging layer**, not LiveKit data channels: one group
   `conversations` row per room, `messages` rows, Socket.IO room channel; authorization by
   room membership. This keeps history, moderation and deletion in one place.

## Alternatives considered

- **Full-mesh P2P (WebRTC):** rejected for group rooms (bandwidth/NAT/IP exposure, no server
  moderation).
- **Hosted-only video SaaS:** rejected as the only path; Kismet must be self-hostable and
  work without external accounts. LiveKit's SDK contract also works with LiveKit Cloud if an
  operator chooses it later.
- **Build an SFU or use raw mediasoup/Janus:** too much media infrastructure for this phase;
  LiveKit provides the needed client/server SDKs and operational model.
- **LiveKit data channels for room chat:** rejected so chat stays in Kismet's message store
  and authorization model.

## Consequences

- Operators must run LiveKit (Compose profile provided) and set the three LiveKit variables
  for group video; without them the product clearly says video is unavailable while chat and
  events still work.
- The live media path, device switching and LiveKit admin API calls are not verified in CI
  (no LiveKit server on the runner). CI verifies token minting/grants/secret isolation, the
  unconfigured boundary, room state sync and room chat; a Docker host is required for a real
  SFU smoke test.
- `LIVEKIT_URL` is both the browser WebSocket URL and the admin API host, so a deployment
  where the API container cannot reach the browser-facing URL will log best-effort admin
  failures while media still works.
- Room video and LiveKit rooms have a 1:1 lifetime with Kismet rooms; ending/deleting/expiring
  a room calls `deleteRoom` and always closes Kismet access regardless of SFU reachability.
