# ADR-0012: 1:1 call signaling over authenticated Socket.IO and relay-first WebRTC

- Status: Accepted
- Date: 2026-12-18
- Phase: 3
- Amends: [ADR-0006](0006-turn-policy.md) (the default ICE transport policy is now `relay`)

## Context

Phase 3 needs real 1:1 video calls between two members in the browser, with no recording and
no stored media. The Socket.IO gateway already authenticates the handshake from the session
cookie (Phase 2). Calls need per-event validation, participant authorization, rate limits,
clear recovery when signaling or media drops, and a privacy-preserving default for peer IP
addresses. The build environment has no Docker and no TURN server, so a relayed call through a
real TURN relay cannot be verified here.

## Decision

- **Signaling is plain Socket.IO events on the existing authenticated connection.** Client
  events: `call.invite` (`{ calleeUsername }`), `call.accept`, `call.reject`, `call.cancel`,
  `call.offer` (`{ callId, sdp }`), `call.answer` (`{ callId, sdp }`), `call.ice`
  (`{ callId, candidate }`), `call.hangup`, `call.rejoin`. Server events: `call.incoming`
  (`{ callId, from }`), `call.accepted`, `call.rejected`, `call.cancelled`, `call.offer`,
  `call.answer`, `call.ice`, `call.peer_rejoined`, `call.active`, `call.ended`.
  Every client event carries a validated payload and returns an ack
  `{ ok: true, ... } | { ok: false, error: { code, message } }`.
- **Validation** uses shared Zod schemas in `@kismet/validation` (`callInviteInputSchema`,
  `callIdInputSchema`, `callOfferInputSchema`, `callAnswerInputSchema`, `callIceInputSchema`).
  SDP is capped at 20,000 characters; an ICE candidate string at 4,096 characters; `sdpMid`
  at 64 characters; the other candidate fields at 256 characters. Bad input is rejected with
  `VALIDATION_ERROR`; it never throws on the server.
- **Authorization** is enforced on every event from the PostgreSQL `calls` row: only the caller
  or the callee may signal for a call; `call.offer` is caller-only, `call.answer` and
  accept/reject are callee-only, `call.cancel` is caller-only. Non-participants get
  `FORBIDDEN`; an unknown call id gets `NOT_FOUND`. Invites require an active, non-restricted
  target profile that is not the caller. A user can only take part in one active call at a
  time (`CONFLICT`); the active row is guarded by partial unique indexes.
- **Rate limits** are in-memory per user: 120 signals per 10 s, 10 invites per minute, 80 ICE
  candidates per 10 s. Exceeding them returns `RATE_LIMITED` and does not end the call.
- **Session binding**: each signaling event re-checks that the socket's session is still
  active. When a session is revoked, logged out or expires, its sockets are closed and any
  call it takes part in ends with `call.ended` (reason `session_ended` or `session_expired`).
- **Storage**: migration `0002` adds a `calls` table (`caller_id`, `callee_id`, `status` in
  `ringing`/`accepted`/`ended`, `ended_reason`, `created_at`, `accepted_at`, `ended_at`,
  **no SDP, ICE, audio or video**). Ringing calls time out after 60 s; a disconnect during a
  call is held for 15 s before the call ends with `peer_left`, so a page refresh can rejoin.
  On connect the server tells a member about their active call (`call.active`).
- **ICE configuration** comes from `GET /api/v1/rtc/ice-servers` (session-cookie
  authenticated, CSRF not needed for GET, `Cache-Control: no-store`). TURN credentials are
  short-lived REST-style HMAC credentials from `@kismet/webrtc` (TTL from
  `TURN_CREDENTIAL_TTL_SECONDS`, label `u<first 12 hex of sha256(userId)>` so TURN logs do
  not hold a raw user id). Secrets stay on the server.
- **Default transport policy is `relay`.** `ICE_TRANSPORT_POLICY` defaults to `relay` in
  `@kismet/config` and `@kismet/webrtc`, so clients gather only relay candidates and neither
  peer learns the other's IP address. Operators opt down with `ICE_TRANSPORT_POLICY=all`
  (direct host/STUN candidates, TURN as fallback). Production configuration with policy
  `relay` requires `TURN_URLS` and `TURN_STATIC_AUTH_SECRET`. The local self-contained stack
  (`e2e/stack.ts`) and the Playwright E2E test set `ICE_TRANSPORT_POLICY=all` with
  `STUN_URLS=''` and `TURN_URLS=''` because they have no TURN relay. Compose defaults to
  `relay` and includes the TURN service.
- **Web call layer** (`apps/web/src/lib/call-engine.ts`, `call.tsx`,
  `components/CallOverlay.tsx`): a reducer with phases `idle`, `requesting-media`, `incoming`,
  `ringing`, `connecting`, `connected`, `reconnecting`, `ended`, `media-denied`, `failed`.
  Camera and microphone are requested only when the caller starts a call or the callee
  accepts. Mute and camera toggles change `track.enabled` only. `RTCRtpSender.replaceTrack`
  switches devices mid-call; when a track ends (device unplugged) the engine re-acquires the
  default device for that kind and keeps the call up. `onicecandidate` events are relayed;
  remote candidates that arrive before the remote description are queued and flushed after
  it. ICE `failed` triggers `restartIce()` and a fresh offer/answer, up to three attempts,
  then the call fails cleanly. A signaling disconnect shows `reconnecting` and rejoins on
  reconnect. On page load the client asks for `call.active`; an accepted call is restored,
  the callee sends `call.rejoin`, the caller builds a new peer connection and sends a new
  offer; ringing calls are restored as incoming/ringing. No `MediaRecorder` and no server
  media path exist; the UI states that calls are not recorded.
- **No design change**: the overlay uses existing Nocturne tokens and `@kismet/ui` components
  only.

## Alternatives considered

- **Envelope-wrapped signaling events** (the reserved `{ event, id, payload }` form): kept for
  the matchmaking and room phases. Plain named events with typed payloads are simpler for the
  call flow and still validated per event.
- **Persisting SDP/ICE for resume**: rejected; it would store call metadata that is not needed.
  A refreshed page renegotiates instead.
- **Default `all` transport policy**: rejected; it exposes peer IP addresses by default. The
  cost of `relay` is TURN bandwidth, which the operator accepts by default or opts out of.

## Consequences

- Calls work end to end in Chromium with fake media devices in CI. **Not verified here:** a
  relayed call through a real TURN relay, TLS TURN, and the Compose stack — these need a
  machine with Docker or a reachable TURN server.
- Ring and disconnect timers are in-process; a multi-replica deployment would need shared
  timers or a periodic database sweep (the session sweep is also in-process).
- The `calls` table keeps metadata (participants, times, status, end reason) for safety and
  audit; it never stores SDP, ICE candidates, audio or video.
