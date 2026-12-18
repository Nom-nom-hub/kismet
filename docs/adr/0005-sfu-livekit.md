# ADR-0005: SFU for group video — LiveKit (adapter boundary, local dev profile)

- Status: Accepted (boundary + local dev profile); production provider **requires external configuration**
- Date: 2026-12-18
- Phase: 1 (integration in Phase 6)

## Context

1:1 random video uses peer-to-peer WebRTC with TURN fallback (Phase 3). Group rooms need a
different topology: a full mesh of N peers opens N×(N−1)/2 connections, needs O(N²) upload
bandwidth and breaks down beyond 3–4 participants. Kismet rooms may hold up to 500 people
(`rooms.capacity` check 2–500). The directive asks for a real SFU and an explicit choice.

## Decision

- Group rooms use an **SFU** (Selective Forwarding Unit): each participant sends one upstream
  stream and receives streams managed by the SFU, which forwards and can selectively pause
  layers. Media never goes through Socket.IO or the API process.
- **LiveKit** is the SFU: open-source, self-hostable, mature browser SDKs, Simulcast, active
  speaker, server-side mute/remove APIs, TURN included, and a managed cloud option. A single
  free/open-source server is in the Compose `livekit` profile for local development.
- Kismet talks to LiveKit through a **backend adapter boundary**: the API verifies room
  membership/restrictions and mints a short-lived, room-scoped access token; the SFU room
  name is stored in `rooms.sfu_room_name` (unique). Clients receive tokens over the
  authenticated API only. The SFU is never trusted for authorization decisions.
- **Recording is disabled** and must remain disabled (configuration and product promise).
- Selection of LiveKit Cloud vs self-hosted is deferred to the founder; both fit the
  boundary. Enabling SFU requires `LIVEKIT_ENABLED`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
  `LIVEKIT_API_SECRET`,
  all enforced by config validation.

## Alternatives considered

- **mediasoup**: powerful low-level SFU but requires building and operating a worker pool,
  signaling and scaling; too much undifferentiated work for this team and phase.
- **Janus / Jitsi**: capable but heavier operationally and with less clean SDK ergonomics for
  a custom product UI; Jitsi's UI/brand would have to be fully replaced.
- **Managed-only APIs (Daily, Agora)**: quick, but closed and costlier per minute; rejected
  as the sole option to avoid vendor lock-in.
- **Mesh**: rejected for group rooms (cost/quality collapse); acceptable only for 1:1.

## Consequences

- Local development does not require paid services: the Compose `livekit` profile runs a
  dev-mode server. **It has not been executed in this environment (no Docker).**
- Production needs LiveKit Cloud credentials or a self-hosted deployment with public
  UDP/TCP ports and TURN; SFU minutes dominate group bandwidth cost (see `DEPLOYMENT.md`).
- Phase 6 work is isolated behind the adapter and `rooms.sfu_room_name`; nothing in Phases
  1–5 depends on it.
