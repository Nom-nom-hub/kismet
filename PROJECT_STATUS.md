# Kismet — Project Status

Last updated: 2026-12-18 · Version 0.1.0 · **Phase 1 — Foundation: complete**

Legend: **Implemented** = code exists · **Tested** = covered by passing automated tests that
were actually run · **Partial** = some real functionality, not complete · **Planned** = not
built · **Blocked** = waiting on external input · **Requires external configuration** = code
boundary exists but needs credentials/services to function.

Nothing below is marked tested unless the test was run in the Phase 1 verification session.

## Phase 1 summary

| Area                                                                                                       | State                                     | Notes                                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Brand identity (mark, wordmark, favicon, icons, palette, type, tone)                                       | **Implemented + Tested (assets render)**  | `brand/`, `brand/BRAND.md`, favicon + PNG icons in both apps; mark viewed as rendered PNG                |
| Monorepo (npm workspaces, 3 apps, 12 packages)                                                             | **Implemented + Tested**                  | typecheck, lint, format:check, tests and builds pass                                                     |
| Design system `@kismet/ui` ("Nocturne")                                                                    | **Implemented + Tested**                  | 20+ components, 32 component tests; visually checked on `/` and `/styleguide`                            |
| Public site (landing) + style guide page                                                                   | **Implemented + Tested**                  | renders real components; calls live `/api/v1/health`; 4 web tests; screenshots reviewed                  |
| Database schema (33 tables, 28 enums, FKs, checks, indexes)                                                | **Implemented + Tested**                  | migration applied to real PostgreSQL 19 (embedded) in tests; 11 DB tests                                 |
| Seed script                                                                                                | **Implemented + Tested**                  | idempotent; verified via CLI and tests                                                                   |
| Migrations (generate / apply / verify)                                                                     | **Implemented + Tested**                  | `db:generate`, `db:migrate`, `db:verify`; container `migrate` bundle tested locally against embedded PG  |
| Core API bootstrap (Fastify, health, logs, security headers, CORS, rate limit, error envelope, validation) | **Implemented + Tested**                  | 13 API tests + live `curl` checks on source and bundled production server                                |
| Socket.IO transport attached                                                                               | **Implemented + Tested (handshake only)** | polling handshake verified with `curl`; **no events or auth yet** (Phase 3)                              |
| Docker Compose stack + Dockerfiles + Caddy                                                                 | **Implemented, NOT run**                  | Docker is not available in the build environment; images, networking, Caddy and coturn were not executed |
| Admin app                                                                                                  | **Partial (scaffold)**                    | separate Vite app, honest "planned" shell, live API health badge; no sign-in (Phase 8)                   |
| Documentation + ADRs (0001–0007)                                                                           | **Implemented**                           | review for accuracy welcome                                                                              |
| CI workflow (GitHub Actions)                                                                               | **Implemented, NOT run**                  | `.github/workflows/ci.yml`; will run on push to GitHub                                                   |

## Verification snapshot (commands actually run, 2026-12-18)

| Command                                                                         | Result                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run format:check`                                                          | passed (exit 0) — "All matched files use Prettier code style!"                                                                                                                                                                 |
| `npm run lint`                                                                  | passed (exit 0) — ESLint 10, 0 errors, 0 warnings                                                                                                                                                                              |
| `npm run typecheck`                                                             | passed for all 15 workspaces (exit 0)                                                                                                                                                                                          |
| `npm run test`                                                                  | passed (exit 0): 15 workspaces, 19 test files, 158 tests — shared 7, moderation 5, messaging 8, auth 14, security 8, realtime 6, webrtc 7, matchmaking 8, config 11, validation 22, database 11, ui 32, api 13, web 4, admin 2 |
| `npm run build`                                                                 | passed (exit 0) — web and admin (Vite) and api (tsup) built                                                                                                                                                                    |
| `npm run db:migrate` / `db:seed` / `db:verify` (against embedded PostgreSQL 19) | 33 tables, 1 migration, seed summary users 3, interests 16, messages 3                                                                                                                                                         |
| Live API `curl` (source tsx server and bundled `dist/server.js`)                | `/healthz` 200, `/readyz` 200, `/api/v1/health?verbose=true` database ok / redis skipped, invalid query 400 envelope, unknown route 404 envelope, CORS allow/deny, Socket.IO handshake, HSTS in production mode                |
| Docker Compose `up`                                                             | **NOT RUN** — Docker unavailable in build environment                                                                                                                                                                          |

The exact final numbers and results are in the hand-off report and in [CHANGELOG.md](CHANGELOG.md).

## Phase 1 detail

### Brand — Implemented + Tested (visual)

- "The Crossing" mark: K formed by an ivory stem and two arms (Ember + Tide) meeting at a spark.
- Assets: `brand/logo-mark.svg`, `brand/favicon.svg`, `brand/logo-wordmark.svg`,
  `brand/logo-wordmark-on-light.svg`, PNG exports (`logo-mark-192/512/1024.png`), app icons in
  `apps/web/public` and `apps/admin/public` (16/32/48 favicons, apple-touch, 192/512).
- Tokens: Ink, Cream, Ember, Tide, Iris, semantic colors; Fraunces + Instrument Sans +
  JetBrains Mono (self-hosted via Fontsource); motion, radius, shadow tokens.
- **Not done**: `og-image.png` social card (meta tags exist without image); PNG wordmark with
  outlined text (the SVG wordmark uses live text).

### Packages — what is real in Phase 1

| Package               | Implemented now                                                                                                                                                                                                                                    | Tested   | Still planned                           |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------- |
| `@kismet/shared`      | Brand constants, error codes, envelopes, limits, pagination, health types                                                                                                                                                                          | Yes (7)  | DTO types per phase                     |
| `@kismet/config`      | Server + client config loading with Zod, production hardening                                                                                                                                                                                      | Yes (11) | New keys per phase                      |
| `@kismet/validation`  | Username, display name, bio, email, password, uuid, pagination, health query, report draft                                                                                                                                                         | Yes (22) | Per-feature schemas                     |
| `@kismet/auth`        | Argon2id hash/verify/rehash, password policy, session tokens + constant-time compare                                                                                                                                                               | Yes (14) | All auth flows (Phase 2)                |
| `@kismet/security`    | Permissions-Policy, CORS allowlist, HMAC IP hash, log redaction                                                                                                                                                                                    | Yes (8)  | CSRF, abuse detection helpers           |
| `@kismet/realtime`    | Envelope validation, channel builders                                                                                                                                                                                                              | Yes (6)  | Gateway wiring (Phase 3)                |
| `@kismet/webrtc`      | ICE servers builder, coturn HMAC credentials, relay policy, media constraints                                                                                                                                                                      | Yes (7)  | Peer lifecycle (Phase 3)                |
| `@kismet/matchmaking` | Compatibility scoring, region rule, queue keys                                                                                                                                                                                                     | Yes (8)  | Queue engine (Phase 4)                  |
| `@kismet/messaging`   | Message normalization, direct conversation key                                                                                                                                                                                                     | Yes (8)  | Delivery, receipts, reactions (Phase 5) |
| `@kismet/moderation`  | Report categories, priorities, restriction taxonomy                                                                                                                                                                                                | Yes (5)  | Cases, actions, appeals (Phase 7)       |
| `@kismet/database`    | 33-table schema, migration, seed, pool/health, migrator, embedded test helper                                                                                                                                                                      | Yes (11) | Data access for each phase              |
| `@kismet/ui`          | Tokens/fonts + Button, Input, Textarea, Select, Field, Badge, PresenceDot, Avatar, Panel, Dialog, Menu, Toast, NavBar, ProfileCard, VideoTile, ChatPanel/Composer/Message, Spinner, Skeleton, Loading/Empty/Error states, KismetLogo/Mark/Wordmark | Yes (32) | More components as screens need them    |

### API — Implemented + Tested

- `GET /healthz`, `GET /readyz`, `GET /api/v1/health[?verbose=true]`.
- Structured JSON logs (pino) with redaction of cookies, auth headers, tokens, emails, DOB.
- Security headers (helmet + Permissions-Policy + HSTS in production), CORS exact allowlist,
  in-memory rate limiting (global), 256 KB body limit, UUID request ids.
- Error envelope for validation, 404, 4xx, 5xx and rate limits; internal 5xx messages hidden.
- Graceful shutdown on SIGINT/SIGTERM; optional Redis client with failure-safe health check.
- **Not implemented (by design)**: auth, sessions, CSRF, product routes, Socket.IO events,
  Redis-backed rate limiting, metrics endpoint, OpenTelemetry/error-tracking integration.

### Database — Implemented + Tested

- 33 tables / 28 enums / 114 constraints. See [DATABASE.md](DATABASE.md) for the full list.
- Real PostgreSQL 19 integration tests cover migrations, seed idempotency, unique/FK/check
  constraints, canonical friendship uniqueness, direct-key invariant, message length, cascade
  deletes + `SET NULL` message senders, health check success/failure.
- **Retention jobs** (expired tokens, sessions, notifications, audit retention) are planned
  (Phase 10 ops job); no triggers enforce audit append-only in the DB yet.

### Local infrastructure — Implemented, NOT run

- `infra/docker/docker-compose.yml`: postgres, redis, coturn, migrate, api, web, admin, proxy,
  optional `livekit` profile; health checks on every long-running service.
- Dockerfiles: `api.Dockerfile`, `web.Dockerfile`, `admin.Dockerfile`; Caddy configs for edge,
  web and admin.
- Verified locally: API bundle builds, migrates and serves; web/admin build. **Not verified**:
  Compose YAML syntax (no YAML parser available), image builds, container networking, Caddy
  configs, coturn, LiveKit (Docker absent from the build VM). Run
  `docker compose ... up --build` before relying on it.

## Phase 2–10 — Planned

All product functionality beyond the foundation is planned. See [ROADMAP.md](ROADMAP.md). The
database schema, package boundaries and UI primitives are ready for it.

## Blocked / requires external configuration

| Item                                                                | What is needed                                          | Blocking phase   |
| ------------------------------------------------------------------- | ------------------------------------------------------- | ---------------- |
| Transactional email (verification, password reset, security alerts) | Provider choice + API key/SMTP + verified sender domain | Phase 2          |
| Production domain + TLS                                             | Domain name(s) and DNS access                           | Phase 2 / deploy |
| Custom domain email / DKIM                                          | DNS records                                             | Phase 2          |
| Age assurance provider                                              | Provider choice + contract/API key + jurisdictions      | Phase 7          |
| Push notifications (optional)                                       | VAPID keys                                              | Phase 5+         |
| TURN production host                                                | Public IP/host + TLS certs + strong secret              | Phase 3 / deploy |
| LiveKit production (Cloud or self-hosted)                           | Hosted credentials or server + TURN                     | Phase 6          |
| Object storage for avatars/covers                                   | S3-compatible bucket or local-disk policy               | Phase 2 / 6      |
| Error tracking / metrics backend                                    | Sentry/OTel endpoint (hooks not implemented yet)        | Phase 10         |
| GitHub Actions execution                                            | Push to GitHub, then observe first workflow run         | n/a              |

## Known limitations / honest gaps (Phase 1)

- **No authentication anywhere.** Every route is public health output; admin app has no login
  and no privileged function. Do not expose beyond local development until Phase 2.
- Socket.IO accepts unauthenticated connections but registers **no event handlers**; it can do
  nothing yet. Phase 3 must add handshake authentication and event authorization.
- Rate limiting is per-process in memory; multiple API replicas do not share counters yet.
- No CSRF protection yet (no cookie-authenticated state-changing routes exist yet).
- `og:image` social card is not generated.
- Compose stack and Caddy/coturn/LiveKit configs have not been executed in a Docker environment.
- `npm audit` not run as part of the checks; dependency review is planned before production.
- `package-lock.json` (322 KB) and `brand/logo-mark-1024.png` (72 KB) exist in the local commit
  but are not yet in the GitHub repository (upload size limit). CI and the Dockerfiles therefore
  use `npm install --no-audit --no-fund` instead of `npm ci` until the lockfile is added.
