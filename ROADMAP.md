# Kismet Roadmap

Phase 1 is complete. Later phases are **planned**; each phase ends with green checks, updated
`PROJECT_STATUS.md`, an ADR for new decisions, and a push to `main`.

## Phase 1 — Foundation (done, v0.1.0)

Brand identity ("The Crossing" mark, "Nocturne" design system, Fraunces × Instrument Sans ×
JetBrains Mono, dark-first palette); npm-workspaces monorepo with `apps/web`, `apps/admin`,
`apps/api` and 12 packages; design system components + live style guide; 33-table PostgreSQL
schema with constraints/indexes/migration/seed; Docker Compose stack (Postgres, Redis, coturn,
API, web, admin, proxy, optional LiveKit); Fastify + Socket.IO bootstrap (health, logs,
security headers, CORS, rate limits, error envelope, validation); docs + ADRs; 158 unit and
embedded-Postgres integration tests.

## Phase 2 — Identity

- Registration (email, username, password, DOB 18+, adult-only policy), email verification,
  login/logout, HttpOnly cookie sessions, session list/revoke, password reset/change, Argon2id
  - policy enforcement, rate limits/lockout backoff, CSRF protection.
- Profiles (display name, bio, avatar upload policy, country/city, languages, interests,
  social links, visibility), preferences (privacy, notifications, matching), presence visibility.
- Account deletion with grace period, data export. Optional passkeys (storage exists).
- Web: auth pages, onboarding, profile editor, settings, account security page.
- Email delivery boundary (requires provider config: SMTP/API key + sender domain).

## Phase 3 — Realtime + WebRTC

- Authenticated Socket.IO gateway (handshake auth, per-event validation/authz, rate limits,
  Redis adapter boundary).
- `packages/webrtc` client layer: peer connection lifecycle, negotiation, trickle ICE, ICE
  restart, stats/quality, device management, interruption recovery.
- API `/api/v1/rtc/ice-servers` with time-limited TURN credentials.
- Web: preview screen, matching call UI, skip/next/end, reconnect, chat during video,
  permission error states. Real browser tests with two contexts.

## Phase 4 — Matchmaking

- Redis queue engine: atomic claim, one queue per user, modes (random, interest, language,
  topic, region, community, event), compatibility weights via `scoreCompatibility`,
  recently-met avoidance from `matches`, position estimates, timeouts, skip/requeue,
  disconnect recovery, fairness, expiry.
- Match lifecycle persistence + Socket.IO events. Concurrency tests (no duplicate matches).

## Phase 5 — Social network

- Friends (request/accept/decline/cancel/remove), recently met, suggestions, mutual friends
  with privacy.
- Blocks enforced across matchmaking, messaging, rooms, discovery.
- DMs: real-time delivery, history, read receipts, typing, reactions, delete, report, unread
  counts, notification preferences, block enforcement.
- Discovery: people, interests, rooms, communities, events, search, filters, language and
  interest categories respecting privacy/visibility/age/blocks.
- Notifications: in-app, unread counts, history, preferences; optional browser push (VAPID).

## Phase 6 — Communities, rooms, events (SFU)

- Communities (public/private, member roles), rooms (public/private/invite-only; open,
  interest, topic, temporary, scheduled, community), invitations + invite links, room bans,
  host/mod controls, capacity, expiry.
- LiveKit SFU integration: token endpoint, room sync, tiles, active speaker, reconnect,
  removal. Local LiveKit profile; production requires config.
- Events with RSVP, reminders, featured events.

## Phase 7 — Safety

- Reporting UI + API, block management, safety centre, appeals.
- Age assurance provider adapter boundary (requires external config) + jurisdiction policy.
- Moderation backend: queues, cases, actions, restrictions, audit logs, evidence, escalation;
  abuse rate limits and signals.

## Phase 8 — Administration

- Admin auth + RBAC (least privilege), separate admin sessions, audit of every privileged
  action.
- Admin app: reports queue, cases, account search/history, restrictions/bans, appeals, rooms,
  sessions, matchmaking metrics, WebRTC health, infra health, abuse metrics, audit log viewer,
  moderator management, configuration.

## Phase 9 — Advanced product

- Circles, shared-interest discovery, conversation starters/challenges, daily discovery,
  language exchange, favourites, recently met, badges, non-gaming reputation, user events,
  themed rooms, mutual interests, profile customisation, activity controls, group activities.

## Phase 10 — Production readiness

Status (2026-12-18): implemented and tested locally; see PROJECT_STATUS.md. Docker/Caddy/coturn/LiveKit topologies were not executed in the sandbox; external services still required for production. Dependency/SCA scanning, zero-downtime migration orchestration and dashboards/alerting backends were not added (hooks + runbook documented).

- Security review + penetration test, dependency/SCA scanning, CSP hardening for web.
- Load tests: concurrent matchmaking, WebSocket connections, message fan-out, auth, room
  membership; performance measurement and tuning.
- Observability: metrics (API latency, DB, Redis, WS counts, queue depth, matchmaking latency,
  ICE failures, TURN usage, SFU load), dashboards, alerting, error tracking.
- Backup/restore drills, retention/cleanup jobs, zero-downtime migrations.
- Browser compatibility matrix, accessibility audit, deployment hardening, docs review.
