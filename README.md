# Kismet

**Meet someone new. Stay for the people.**

Kismet is a browser-based social video network: spontaneous 1:1 video discovery plus the
persistent identity, friends, messages, group rooms, circles, communities, events, reputation,
safety tooling and admin console that keep people talking. It is an original product with its
own brand, visual identity and architecture.

> **Current state: Phase 10 — Production readiness (v0.10.0).**
> Accounts, onboarding, 1:1 matchmaking and calls, messaging, rooms (optional LiveKit group
> video), events, circles, safety/moderation and the admin console are implemented and covered
> by unit, API, database and Playwright tests. Phase 10 adds production hardening: per-account
> login backoff, Redis-backed rate limits, Prometheus `/metrics`, an optional error-tracking
> webhook, a safe-log serializer, retention cleanup, CSP/TLS production proxy config, a
> measured load harness and a tested backup/restore drill. Production still needs external
> services (SMTP, TURN, optional LiveKit/SFU, domain/TLS, optional age assurance). See
> [PROJECT_STATUS.md](PROJECT_STATUS.md) for the exact, honest state of every area.

---

## What is in the repository

```
apps/
  web/        Member app + public site (React, Vite, Tailwind, TanStack Query, React Router)
  admin/      Separate admin console with RBAC (React, Vite, Tailwind)
  api/        Fastify HTTP API + Socket.IO gateway + migrate/cleanup CLIs (TypeScript)
packages/
  ui/         Kismet design system "Nocturne": tokens, fonts, components, tests
  shared/     Brand constants, error/success envelopes, product limits
  config/     Typed environment config loaders (server + client)
  validation/ Zod input schemas shared by API and apps
  database/   Drizzle schema, SQL migrations, seed, migrator, embedded-Postgres test helper
  auth/       Argon2id hashing, password policy, opaque session tokens
  security/   Permissions-Policy, CORS origin check, IP hashing, safe log fields, redaction
  realtime/   Socket.IO wire contract, channel names, rate limit budgets
  webrtc/     ICE server config, coturn time-limited credentials, relay policy
  matchmaking/ Compatibility scoring + queue key helpers
  messaging/  Message normalization + direct-conversation key
  moderation/ Report categories, priorities, restriction taxonomy
load/           Phase 10 load smoke harness (real HTTP + Socket.IO + embedded PostgreSQL)
scripts/        Brand assets, logical DB backup/restore and the restore drill
infra/docker/   Local + production Compose, Dockerfiles, Caddy/Caddyfile.prod, coturn/LiveKit
docs/           ADRs, load report, browser support, cost model, phase screenshots
brand/          Logo mark, wordmarks, favicon, PNG app icons, BRAND.md
```

## Requirements

- **Node.js 22+** (tested on Node 24) and **npm 10+** (npm workspaces)
- **Docker + Docker Compose** (optional) for the full local stack
- No paid services are needed for local development

## Quickstart A — run on your machine (no Docker required to boot the UI/API)

```bash
# 1. Install dependencies
npm install

# 2. Either start PostgreSQL + Redis from Compose...
docker compose --env-file .env.example -f infra/docker/docker-compose.yml up -d postgres redis
cp .env.example .env

# ...or skip all infrastructure and use the self-contained stack:
#    embedded PostgreSQL (migrated + seeded) + API :4000 + web :3000
npm run stack:local

# 3. With your own Postgres/Redis: create the schema and load demo data
npm run db:migrate
npm run db:seed

# 4. Start everything (API :4000, web :3000, admin :3001)
npm run dev
```

Open <http://localhost:3000>. Demo member: `mira@kismet.local` / `kismet-demo-password`
(non-production seed). Local staff: `moderator@kismet.local` and `admin@kismet.local` with
the same password (admin console at <http://localhost:3001/admin/>).

| URL                                   | What                                            |
| ------------------------------------- | ----------------------------------------------- |
| <http://localhost:3000>               | Member app + public landing page                |
| <http://localhost:3000/styleguide>    | Design system style guide                       |
| <http://localhost:3001/admin/>        | Admin console                                   |
| <http://localhost:4000/healthz>       | API liveness                                    |
| <http://localhost:4000/readyz>        | API readiness (PostgreSQL + Redis)              |
| <http://localhost:4000/metrics>       | Prometheus metrics (Bearer token if configured) |
| <http://localhost:4000/api/v1/health> | Public API health (`?verbose=true` adds checks) |

The Vite dev servers proxy `/api`, `/healthz`, `/readyz` and `/socket.io` to
`http://127.0.0.1:4000`, so an empty `VITE_API_URL` works without CORS.

## Quickstart B — full local Docker Compose stack

```bash
cp .env.example .env
docker compose --env-file .env -f infra/docker/docker-compose.yml up --build
```

Services: `postgres`, `redis`, `coturn`, `migrate` (one-shot), `api`, `web`, `admin`,
`proxy` (Caddy edge on :8080), `mailpit`, and optional `livekit` (profile `livekit`). Open
<http://localhost:8080> (member app), <http://localhost:8080/admin/> (admin).

## Production

The production topology is `infra/docker/docker-compose.prod.yml` with `Caddyfile.prod`
(automatic HTTPS), one-shot `migrate`, health checks, graceful shutdown, read-only API
container and persistent volumes. Copy [.env.production.example](.env.production.example) to
`.env.production`, fill every required value, then follow [DEPLOYMENT.md](DEPLOYMENT.md).
The Compose production stack and Caddy TLS config were **not executed in the build sandbox**
(no Docker there); the backup/restore scripts were tested against real embedded PostgreSQL.

## Quality checks

```bash
npm run format:check   # Prettier
npm run lint           # ESLint (flat config, TypeScript + React hooks)
npm run typecheck      # tsc --noEmit in every workspace
npm run test           # Vitest in every workspace (unit + embedded-PostgreSQL tests)
npm run build          # Vite builds for web/admin + tsup bundle for the API
npm run check          # all of the above, in order
npm run load:smoke     # Phase 10 real load harness, writes docs/PHASE10_LOAD_REPORT.json
npx tsx scripts/verify-backup-restore.ts   # real backup -> fresh DB restore drill
```

Tests boot a real, throwaway PostgreSQL server from the embedded-postgres dev dependency; no
Docker or system Postgres is needed. `npm run test:e2e` runs the Playwright browser flows
against `e2e/stack.ts` (needs Playwright Chromium and system libraries).

| Command                                                     | Purpose                                                        |
| ----------------------------------------------------------- | -------------------------------------------------------------- |
| `npm run dev`                                               | API + web + admin together                                     |
| `npm run stack:local`                                       | Embedded PG + API + web for manual use                         |
| `npm run build`                                             | Production builds for all apps                                 |
| `npm run typecheck` / `lint` / `format` / `format:check`    | Static checks                                                  |
| `npm run test`                                              | All Vitest suites                                              |
| `npm run check`                                             | format:check + lint + typecheck + test + build                 |
| `npm run db:generate` / `db:migrate` / `db:seed`            | Schema workflow                                                |
| `npm run db:verify`                                         | Print server version, table count and applied migrations       |
| `npm run db:cleanup`                                        | Purge expired sessions, tokens, notifications, logins, invites |
| `npx tsx scripts/db-backup.ts`                              | Logical gzip JSONL backup (no pg_dump needed)                  |
| `npx tsx scripts/db-restore.ts <file>`                      | Restore into `TARGET_DATABASE_URL` (single transaction)        |
| `npm run load:smoke -- --out docs/PHASE10_LOAD_REPORT.json` | Measured load baseline                                         |
| `npm run test:e2e`                                          | Playwright flows (tested on CI)                                |
| `npm run screenshots:phase9`                                | Phase 9 screenshots (needs Chromium)                           |
| `npm run brand:assets`                                      | Regenerate PNG icons from `brand/*.svg`                        |

## External configuration needed for production

Everything below is listed with exact variable names in
[.env.production.example](.env.production.example) and [DEPLOYMENT.md](DEPLOYMENT.md):
domain + DNS + TLS (Caddy), PostgreSQL, Redis, SMTP, TURN (and optional SFU/LiveKit), object
storage for avatars (currently a persistent disk), VAPID/web-push (not implemented), an age
assurance provider (adapter exists, default `none`), an error-tracking webhook (optional) and
a metrics scraper token. Secrets never belong in git.

## Documentation

- Product: [PRD.md](PRD.md) · [ROADMAP.md](ROADMAP.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md) · [brand/BRAND.md](brand/BRAND.md)
- Engineering: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATABASE.md](DATABASE.md) · [API.md](API.md) · [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md) · [WEBRTC.md](WEBRTC.md)
- Operations: [DEPLOYMENT.md](DEPLOYMENT.md) · [OPERATIONS.md](OPERATIONS.md) · [TESTING.md](TESTING.md) · [COST_MODEL.md](COST_MODEL.md) · [BROWSER_SUPPORT.md](BROWSER_SUPPORT.md) · [PHASE10_LOAD_REPORT.md](PHASE10_LOAD_REPORT.md)
- Safety & legal: [SECURITY.md](SECURITY.md) · [PRIVACY.md](PRIVACY.md) · [TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md)
- Decisions: [docs/adr/](docs/adr/) (Phase 10: [ADR-0019](docs/adr/0019-production-hardening.md))
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md) · [CHANGELOG.md](CHANGELOG.md)

## Secrets

Never commit a real `.env`. Every app and the repository root have an `.env.example`; copy it
to `.env` (or `.env.local` for Vite apps) and edit locally. Production uses
`.env.production.example` as a template stored outside git. See [SECURITY.md](SECURITY.md).

## License

Private and proprietary for now (UNLICENSED). Third-party dependencies keep their own
open-source licenses.
