# Kismet Architecture

Status: **Phase 1 foundation implemented and tested** (see [PROJECT_STATUS.md](PROJECT_STATUS.md)).
This document describes the target architecture and marks what exists today versus what is
planned. ADRs for the major choices are in [docs/adr/](docs/adr/).

## 1. Shape of the system

Kismet is a **modular monolith** with three deployable apps and a set of shared libraries.
We avoid microservices until a measured boundary (TURN/SFU bandwidth, media processing,
moderation queues) genuinely needs separate scaling.

```
                       ┌──────────────────────────── Browser ────────────────────────────┐
                       │   apps/web (member app + public site)      apps/admin (/admin/) │
                       │   React 19 · Vite · Tailwind 4 · TanStack Query · Router        │
                       └───────────────┬──────────────────────────────┬─────────────────┘
                                       │ HTTPS /api/v1 (JSON)         │ WSS /socket.io
                                       ▼                              ▼
                       ┌──────────────────────────── Edge reverse proxy (Caddy) ─────────┐
                       │   / → web    /admin → admin    /api, /socket.io, /health → api │
                       └───────────────────────────────┬─────────────────────────────────┘
                                                       ▼
                       ┌───────────────────── apps/api (Fastify 5 + Socket.IO) ──────────┐
                       │  config · helmet/CORS/rate-limit · request id · error envelope  │
                       │  routes (/api/v1/*, /healthz, /readyz) · Socket.IO gateway      │
                       │  Phase 2+: auth/sessions · Phase 3+: signaling · Phase 4+: queue │
                       └───────┬───────────────────────────┬────────────────────┬────────┘
                               │ SQL (pg pool + Drizzle)   │ ephemeral          │ REST/Twirp (Phase 6)
                               ▼                           ▼                    ▼
                       ┌───────────────┐          ┌───────────────┐     ┌──────────────────┐
                       │ PostgreSQL 17 │          │    Redis      │     │ LiveKit SFU      │
                       │ durable state │          │ queues/       │     │ group video      │
                       │ 33 tables     │          │ presence/     │     │ (optional        │
                       └───────────────┘          │ rate limits   │     │  profile, Ph. 6) │
                                                  └───────────────┘     └──────────────────┘
                       ┌──────────────────────────────┐
                       │ coturn (STUN/TURN, Ph. 3)    │  time-limited HMAC credentials from apps/api
                       └──────────────────────────────┘
```

## 2. Applications

### apps/web — member app + public site

- React 19 + TypeScript + Vite 8, Tailwind CSS 4 (CSS-first tokens), React Router 7,
  TanStack Query 5, Zustand (planned for local realtime UI state in Phase 3).
- Phase 1 pages: public landing page (`/`), design-system style guide (`/styleguide`),
  not-found page. The landing page calls the real API health endpoint and shows the actual
  state.
- Later phases add: auth flows, video match screen, friends/messages, discovery, rooms,
  communities, events, settings, safety centre.

### apps/admin — separate admin console

- Its own Vite bundle, served under `/admin/` on the same origin, never linked from the
  member navigation. `X-Robots-Tag: noindex, nofollow`.
- Phase 1 is an honest scaffold (no sign-in, no tools). Phase 8 adds admin auth, RBAC,
  moderation queues, cases, accounts, rooms, audit log and system health.

### apps/api — Fastify + Socket.IO

- Fastify 5 with `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, pino structured
  logs with redaction, UUID request ids (incoming `x-request-id` accepted only if it matches
  `[A-Za-z0-9_-]{8,64}`), and a central error handler that always emits the shared error
  envelope.
- Health endpoints: `/healthz` (liveness, no dependencies), `/readyz` (PostgreSQL `select 1`
  - optional Redis `PING`, 503 when unhealthy), `/api/v1/health` (public document,
    `?verbose=true` validated by Zod adds checks).
- Socket.IO server attached to the same HTTP server at `/socket.io` with CORS allowlist,
  64 KB max frame, 20 s ping interval. **No client events are registered in Phase 1**; the
  authenticated gateway lands in Phase 3.
- Built with `tsup` into `dist/server.js` (+ `dist/migrate-cli.js`) as a single ESM bundle;
  workspace packages are inlined, CommonJS/native deps (`pg`, `drizzle-orm`,
  `@node-rs/argon2`) stay external.

## 3. Shared libraries

| Package               | Phase 1 responsibility                                                                                                | Later phases                                                       |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `@kismet/shared`      | Brand constants, error codes, envelopes, limits, pagination                                                           | Shared DTO types                                                   |
| `@kismet/config`      | `loadServerConfig` (Zod, fail-fast, no value echoing), `loadClientConfig`                                             | New keys per phase                                                 |
| `@kismet/validation`  | Zod schemas: username, display name, bio, email, password, pagination, health query, report draft                     | Every new input schema                                             |
| `@kismet/database`    | 33-table Drizzle schema, SQL migrations, seed, pool/health helpers, migrator, embedded-Postgres test helper           | New tables/columns + migrations                                    |
| `@kismet/auth`        | Argon2id hash/verify/rehash (OWASP 19 MiB, t=2, p=1), password policy, opaque 256-bit session tokens (SHA-256 stored) | Registration, login, sessions, recovery, passkeys, deletion/export |
| `@kismet/security`    | Permissions-Policy, exact-origin allowlist, HMAC IP hashing, pino redaction paths + object redactor                   | CSRF, abuse controls, threat-model helpers                         |
| `@kismet/realtime`    | Event envelope schema, channel naming with UUID validation                                                            | Authenticated gateway, presence, delivery                          |
| `@kismet/webrtc`      | `buildIceServers`, coturn HMAC credential generator, relay policy, default media constraints                          | Peer lifecycle, signaling state machine, recovery                  |
| `@kismet/matchmaking` | Symmetric compatibility score, region rule, namespaced Redis queue keys                                               | Atomic queue engine, timeouts, recently-met avoidance              |
| `@kismet/messaging`   | Message body normalization (NFC, control chars, code-point limit), canonical DM key                                   | DM delivery, receipts, reactions, notifications                    |
| `@kismet/moderation`  | Report category taxonomy, default priorities, restriction scopes/types, priority escalation                           | Cases, actions, appeals, queues                                    |
| `@kismet/ui`          | "Nocturne" tokens, fonts, 20+ components, tests                                                                       | New components as screens demand                                   |

## 4. Data architecture

- **PostgreSQL** is the source of truth: identity, profiles, friendships, blocks, matches,
  conversations, messages, communities, rooms, invitations, events, notifications,
  preferences, reports, moderation cases/actions, restrictions, audit logs.
- **Redis** is ephemeral only: matchmaking queues and locks, presence, Socket.IO adapter fan-out,
  rate-limit buckets, short-lived caches. Loss of Redis must never lose durable data.
- **No media storage** in Phase 1–8 scope except optional user-uploaded avatars/covers (object
  storage decision deferred). Video and audio are never recorded.
- Migrations are generated SQL files in `packages/database/drizzle/`, applied by drizzle's
  migrator (`npm run db:migrate`, container `migrate` service, or `runMigrations(pool)` in
  tests). Details: [DATABASE.md](DATABASE.md).

## 5. Cross-cutting contracts

**HTTP envelopes** (`@kismet/shared`):

```jsonc
// 2xx
{ "data": { /* payload */ }, "meta": { /* optional */ } }
// non-2xx
{ "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [ … ], "requestId": "…" } }
```

**Configuration**: the API reads `process.env` once through `loadServerConfig`; missing or
invalid values abort startup with a list of variable names (never values). Production
requires `IP_HASH_SECRET` and forbids wildcard CORS. Vite apps use `loadClientConfig` (only
`VITE_*` values; safe to expose).

**Security headers** on every API response: helmet defaults (CSP `default-src 'none'`,
`frame-ancestors 'none'`, `nosniff`, COOP/CORP, referrer policy), plus
`Permissions-Policy: camera=(self), microphone=(self), display-capture=(self),
fullscreen=(self), geolocation=(), payment=(), usb=(), browsing-topics=()`; HSTS in
production.

**Realtime wire contract**: every client→server message is an envelope
`{ event, id?, payload? }` validated by `parseRealtimeEnvelope` before dispatch. Channel
names are built with `userChannel`, `conversationChannel`, `roomChannel`, `matchChannel`
(UUID-checked to prevent channel injection). See [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md).

## 6. Video and realtime architecture (target)

- **1:1 calls**: WebRTC P2P with STUN + self-hosted coturn TURN. Signaling over authenticated
  Socket.IO. ICE servers and short-lived TURN credentials are issued by the API
  (`generateTurnCredentials`, HMAC-SHA1, ≤ 1 h TTL). Default ICE transport policy is `all`;
  a privacy-focused `relay` mode is configurable. Relay hides peer IPs from each other but
  costs bandwidth — see [WEBRTC.md](WEBRTC.md).
- **Group rooms**: LiveKit SFU (ADR-0005), one room per Kismet room, server-minted join
  tokens. No full mesh. Local development can enable LiveKit via the optional Compose profile.
- **Matchmaking**: Redis-backed queue engine with atomic pop (Lua or `LMOVE`/set-based
  claim), per-user single-queue lock, recently-met avoidance from `matches`, and fair
  weighted compatibility using `scoreCompatibility` (Phase 4).

## 7. Deployment topology (target)

- Local: Docker Compose (PostgreSQL, Redis, coturn, migrate, api, web, admin, Caddy proxy,
  optional LiveKit profile).
- Production: stateless API containers behind a TLS proxy/load balancer, managed PostgreSQL
  with backups + PITR, managed Redis, at least one TURN host with a public IP and TLS
  (`turns:`), SFU instances (LiveKit Cloud or self-hosted) with TURN over UDP/TCP/TLS.
- Scaling boundaries: API replicas (sticky sessions not required if Socket.IO uses the Redis
  adapter), read replicas for discovery later, separate SFU nodes by room load, TURN by
  relay bandwidth. Cost model is tracked in [DEPLOYMENT.md](DEPLOYMENT.md).

## 8. Phase boundaries (how later phases slot in)

| Phase               | Slots into                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 2 Identity          | `packages/auth` → `apps/api` routes + session middleware; `users/sessions/devices/...` tables; web auth pages            |
| 3 Realtime + WebRTC | `apps/api/src/socket.ts` handlers using `@kismet/realtime` + `@kismet/webrtc`; web call UI with `VideoTile`, `ChatPanel` |
| 4 Matchmaking       | `packages/matchmaking` queue engine + Redis; `matches`/`matchmaking_preferences`; Socket.IO match events                 |
| 5 Social            | `friendships`, `conversations`, `messages`, `notifications`; discovery queries; web pages                                |
| 6 Communities       | `communities`, `rooms`, `room_*`, `events`; LiveKit token endpoint; group UI                                             |
| 7 Safety            | `reports`, `moderation_*`, `account_restrictions`, `audit_logs`; age-assurance adapter boundary; reporting/blocking UI   |
| 8 Admin             | `apps/admin` auth + RBAC + queues using the Phase 7 tables                                                               |
| 9 Advanced          | Circles, discovery, language exchange, badges, events, challenges (new tables)                                           |
| 10 Production       | Load tests, metrics/observability dashboards, backups, accessibility audit, deployment hardening                         |
