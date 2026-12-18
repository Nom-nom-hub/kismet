# Kismet WebRTC

Status: **1:1 peer-to-peer calls implemented and tested (Phase 3)** — signaling, ICE config,
call state, devices and call UI are in the code. A relayed call through a real TURN relay and
the Compose stack are **not verified** in this environment (no Docker, no TURN server). Group
video SFU integration is planned for Phase 6. See ADRs
[0005](docs/adr/0005-sfu-livekit.md), [0006](docs/adr/0006-turn-policy.md) and
[0012](docs/adr/0012-call-signaling-and-webrtc.md).

## 1. What exists now (`@kismet/webrtc`)

| Primitive                                                               | Purpose                                                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `buildIceServers({ stunUrls, turnUrls, turnUsername, turnCredential })` | Builds the `RTCIceServers` array; deduplicates URLs; STUN first, TURN with credentials; throws if TURN URLs lack a username/credential pair                        |
| `resolveIceTransportPolicy(value)`                                      | `'all'` only when explicitly configured as `all`, otherwise default `'relay'`                                                                                      |
| `generateTurnCredentials({ secret, ttlSeconds, label, now })`           | coturn REST-style time-limited credentials: `username = "<unix-expiry>:<label>"`, `credential = base64(HMAC-SHA1(secret, username))`; TTL 1–86400 s (default 3600) |
| `DEFAULT_MEDIA_CONSTRAINTS`                                             | 720p/30 ideal video, echo cancellation + noise suppression + auto gain, `facingMode: 'user'`                                                                       |
| `DEFAULT_ICE_TRANSPORT_POLICY`                                          | `'relay'`                                                                                                                                                          |

The API issues ICE configuration from server config (`STUN_URLS`, `TURN_URLS`,
`TURN_STATIC_AUTH_SECRET`, `TURN_CREDENTIAL_TTL_SECONDS`, `ICE_TRANSPORT_POLICY`) via
`GET /api/v1/rtc/ice-servers` (session-cookie authenticated, `no-store`). Clients never embed
TURN secrets.

## 1a. What exists now (Phase 3 call layer)

- `apps/api/src/signaling.ts`: Socket.IO 1:1 call signaling with payload validation
  (`@kismet/validation`), participant/role/state authorization against the `calls` table,
  per-user rate limits, session checks, ring timeout (60 s) and disconnect grace (15 s).
  Contract in [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md).
- `apps/api/src/services/call-service.ts`: the `calls` table operations (no SDP/ICE/media).
- `apps/api/src/routes/rtc.ts`: `GET /api/v1/rtc/ice-servers` with short-lived HMAC TURN
  credentials labelled `u<sha256(userId)[0..12]>`.
- `apps/web/src/lib/call-engine.ts`: framework-free call reducer and engine
  (`idle`, `requesting-media`, `incoming`, `ringing`, `connecting`, `connected`,
  `reconnecting`, `ended`, `media-denied`, `failed`); `getUserMedia` permission handling,
  local/remote streams, mute/camera toggles, device listing and switching, unplug fallback,
  ICE candidate queue, ICE restart with up to three renegotiation attempts, socket
  reconnect/rejoin and `call.active` restore after a page refresh. No `MediaRecorder`.
- `apps/web/src/lib/call.tsx`: `CallProvider` owns the authenticated Socket.IO connection
  (`path: '/socket.io'`, `withCredentials: true`) and the engine.
- `apps/web/src/components/CallOverlay.tsx`: call UI using existing Nocturne tokens and
  `@kismet/ui` components (incoming ring, waiting, connecting, connected, reconnecting,
  ended, permission denied, failed; device selects; mute/camera/hang up). A member starts a
  call from another member's public profile with **Start video call**.

## 2. 1:1 call architecture (Phase 3)

- **Transport**: WebRTC P2P when NAT traversal succeeds; TURN relay as fallback.
- **Signaling**: authenticated Socket.IO (see [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md));
  trickle ICE; offer/answer with perfect negotiation roles (polite/impolite) to avoid glare.
- **ICE**: STUN for server-reflexive candidates, TURN (UDP, TCP, TLS) for relay candidates.
  ICE restart on `failed`/`disconnected` with backoff and a cap; give up → `reconnecting` →
  error state with retry.
- **State machine** (to implement in `packages/webrtc` client layer): `idle → previewing →
connecting → connected (live) → reconnecting → ended | failed`. Duplicate connection
  prevention: one peer connection per match id; ignore stale signaling by session epoch.
- **Devices**: enumerate devices after permission grant; device selection before call; mid-call
  switch via `RTCRtpSender.replaceTrack` for camera/mic, with graceful fallback when a device
  disappears (devicechange listener).
- **Permissions**: handle `NotAllowedError`, `NotFoundError`, `NotReadableError` with clear UI
  states and a retry path; never show a broken black tile.
- **Controls**: mic/cam toggle (track.enabled), fullscreen, picture-in-picture where supported,
  timer, connection quality (from `getStats()`: RTT, packet loss, jitter, candidate pair),
  skip/next, end call.
- **No recording**: no `MediaRecorder`, no server-side capture.

## 3. TURN policy and privacy

- **Default policy** `relay` (changed in Phase 3, see ADR-0012): both peers only use TURN
  relay candidates, so neither peer learns the other's IP address. Cost: all media flows
  through TURN bandwidth. In production with `relay`, `TURN_URLS` and
  `TURN_STATIC_AUTH_SECRET` are required by config validation.
- **Opt down** (`ICE_TRANSPORT_POLICY=all`): direct host/STUN candidates are allowed and TURN
  is a fallback. Peer IP addresses can then be learned through ICE candidates (inherent to
  P2P WebRTC). The local self-contained stack and the Playwright tests use `all` with empty
  STUN/TURN URLs because they have no TURN relay; Compose defaults to `relay`.
- **Credentials**: time-limited HMAC credentials, default 1 hour, never static. Rotate the
  shared `TURN_STATIC_AUTH_SECRET` to invalidate. Label usernames with a non-identifying tag
  (for example a hashed user id) so TURN logs are not directly identifying.
- **coturn**: see `infra/docker/turnserver.conf` (TLS on 5349 in production, restricted relay
  ports, denied private-range peers, bandwidth caps). TURN relays encrypted DTLS-SRTP media;
  the TURN operator cannot read media content but can see metadata (IPs, timing, volume).

## 4. Group video (Phase 6, LiveKit SFU)

- One LiveKit room per Kismet room (`rooms.sfu_room_name`); tokens are minted by the API after
  membership + restriction checks, scoped to room + user identity, short TTL, never sent to
  other participants.
- Participants subscribe to a bounded set of tracks (server-side adaptive subscription);
  **no full mesh** — a mesh of N participants needs O(N²) connections and collapses quickly.
- Host/moderator controls (mute, remove, promote, ban) are applied through API authorization
  then reflected to the SFU (mute/remove) and room state.
- Active speaker from LiveKit; tiles, quality, reconnect handled by LiveKit client SDK inside
  `packages/ui` `VideoTile` and a Phase 6 room UI layer.
- Local alternative: Compose `--profile livekit` (dev mode); production requires LiveKit Cloud
  credentials or a self-hosted LiveKit deployment with its own TURN/UDP ports — **requires
  external configuration** and is not tested yet.

## 5. Tests in Phase 3

- **Unit**: ICE config assembly, credential expiry/HMAC, state machine transitions, stats →
  quality mapping, device selection logic.
- **Integration**: signaling event authz and payload validation with authenticated sockets.
- **Real browser (Playwright, multiple contexts)**: peer connection establishes; media flows
  (verify via `getStats()` inbound/outbound bytes); skip/end; disconnect/reconnect; ICE restart
  after network interruption; camera/mic permission denied; device switch; refresh mid-call;
  remote departure; TURN relay-only path (with local coturn); mobile viewport.
- **Never** accept mocked RTCPeerConnection tests as proof that video works.

What was actually run for Phase 3:

- `apps/api/src/__tests__/signaling.test.ts` (17 tests against real embedded PostgreSQL and
  real Socket.IO clients): unauthenticated handshake rejection, payload validation, role and
  participant authorization, state checks, invite to unknown/self/busy member, ICE relay,
  hangup/cancel/reject, rate limits, session revocation/expiry ending a call, disconnect
  grace, restore via `call.active`, and the ICE config endpoint (policy, TURN credentials,
  label hashing, no-store, unauthenticated rejection).
- `apps/web/src/__tests__/call-engine.test.ts` (11 tests with fake peer connections and
  media streams): reducer transitions; denied permission sends no signal; caller and callee
  negotiation; ICE candidate queue; mute/camera toggles; rejection/hangup/remote end;
  ICE restart and give-up; refresh restore (`call.active` + `call.rejoin` / peer rejoin);
  device switch and unplug fallback; signaling socket loss.
- `e2e/call-flow.spec.ts` (Chromium with `--use-fake-device-for-media-stream` and
  `--use-fake-ui-for-media-stream`, two browser contexts on the local stack): a real call
  connects with live remote video on both sides, mute/camera toggles, camera switch, hang up,
  a declined call, and a page refresh mid-call. Run in the CI `e2e` job.
- **Not run here**: a relayed call through a real TURN server, TLS TURN (`turns:`) and the
  Compose stack. These need a machine with Docker or a reachable TURN server.

## 6. Browser support target

Current Chrome/Edge, Firefox, Safari (desktop and iOS Safari) with WebRTC, `RTCPeerConnection`,
`getUserMedia`, `replaceTrack`, `RTCRtpSender.setParameters` (for bitrate caps), PiP where
available. Feature detection with graceful fallback messages; test matrix in Phase 10.
