# Kismet WebRTC

Status: **design + configuration primitives implemented (Phase 1).** Peer connection lifecycle,
signaling, device management and UI wiring land in Phase 3; SFU integration lands in Phase 6.
See ADRs [0005](docs/adr/0005-sfu-livekit.md) and [0006](docs/adr/0006-turn-policy.md).

## 1. What exists now (`@kismet/webrtc`)

| Primitive                                                               | Purpose                                                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `buildIceServers({ stunUrls, turnUrls, turnUsername, turnCredential })` | Builds the `RTCIceServers` array; deduplicates URLs; STUN first, TURN with credentials; throws if TURN URLs lack a username/credential pair                        |
| `resolveIceTransportPolicy(value)`                                      | `'relay'` only when explicitly configured, otherwise default `'all'`                                                                                               |
| `generateTurnCredentials({ secret, ttlSeconds, label, now })`           | coturn REST-style time-limited credentials: `username = "<unix-expiry>:<label>"`, `credential = base64(HMAC-SHA1(secret, username))`; TTL 1–86400 s (default 3600) |
| `DEFAULT_MEDIA_CONSTRAINTS`                                             | 720p/30 ideal video, echo cancellation + noise suppression + auto gain, `facingMode: 'user'`                                                                       |
| `DEFAULT_ICE_TRANSPORT_POLICY`                                          | `'all'`                                                                                                                                                            |

The API issues ICE configuration from server config (`STUN_URLS`, `TURN_URLS`,
`TURN_STATIC_AUTH_SECRET`, `TURN_CREDENTIAL_TTL_SECONDS`, `ICE_TRANSPORT_POLICY`) via
`GET /api/v1/rtc/ice-servers` in Phase 3. Clients never embed TURN secrets.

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

- **Default policy** `all`: direct or STUN candidates preferred; TURN used when needed. Peer IP
  addresses can be learned by the peer through ICE candidates (inherent to P2P WebRTC).
- **Relay policy** `relay` (`ICE_TRANSPORT_POLICY=relay`): both peers only use TURN relay
  candidates, so neither peer sees the other's IP address. Cost: all media flows through TURN
  bandwidth. Offer it as a per-user privacy option in Phase 3 and document the cost.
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

## 5. Test strategy (from Phase 3)

- **Unit**: ICE config assembly, credential expiry/HMAC, state machine transitions, stats →
  quality mapping, device selection logic.
- **Integration**: signaling event authz and payload validation with authenticated sockets.
- **Real browser (Playwright, multiple contexts)**: peer connection establishes; media flows
  (verify via `getStats()` inbound/outbound bytes); skip/end; disconnect/reconnect; ICE restart
  after network interruption; camera/mic permission denied; device switch; refresh mid-call;
  remote departure; TURN relay-only path (with local coturn); mobile viewport.
- **Never** accept mocked RTCPeerConnection tests as proof that video works.

## 6. Browser support target

Current Chrome/Edge, Firefox, Safari (desktop and iOS Safari) with WebRTC, `RTCPeerConnection`,
`getUserMedia`, `replaceTrack`, `RTCRtpSender.setParameters` (for bitrate caps), PiP where
available. Feature detection with graceful fallback messages; test matrix in Phase 10.
