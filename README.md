# Kismet

**Meet someone new. Stay for the people.**

Kismet is a browser-based social video network: spontaneous 1:1 video discovery plus the
persistent identity, friends, messages, group rooms, communities, events, safety tooling and
admin console that make people stay. It is an original product with its own brand, visual
identity and architecture.

> **Current state: Phase 1 — Foundation (v0.1.0).**
> Brand, monorepo, design system, database schema, dev infrastructure, core API bootstrap
> and documentation are in place. Accounts, video, matchmaking, messaging, rooms, safety
> workflows and the admin tools are **planned** in later phases. See
> [PROJECT_STATUS.md](PROJECT_STATUS.md) for the exact, honest state of every area.

---

## What is in the repository

```
apps/
  web/        Member app + public site (React, Vite, Tailwind, TanStack Query, React Router)
  admin/      Separate admin console shell (React, Vite, Tailwind) — RBAC lands in Phase 8
  api/        Fastify HTTP API + Socket.IO gateway (TypeScript)
packages/
  ui/         Kismet design system "Nocturne": tokens, fonts, components, tests
  shared/     Brand constants, error/success envelopes, product limits
  config/     Typed environment config loaders (server + client)
  validation/ Zod input schemas shared by API and apps
  database/   Drizzle schema, SQL migrations, seed, migrator, embedded-Postgres test helper
  auth/       Argon2id hashing, password policy, opaque session tokens (Phase 2 builds on this)
  security/   Permissions-Policy, CORS origin check, IP hashing, log redaction
  realtime/   Socket.IO wire contract, channel names (server wiring lands in Phase 3)
  webrtc/     ICE server config, coturn time-limited credentials, relay policy
  matchmaking/ Compatibility scoring + queue key helpers (queue engine in Phase 4)
  messaging/  Message normalization + direct-conversation key (DMs in Phase 5)
  moderation/ Report categories, priorities, restriction taxonomy (workflows in Phase 7)
infra/docker/   docker-compose, Dockerfiles, Caddy configs, coturn template
brand/          Logo mark, wordmarks, favicon, PNG app icons, BRAND.md
docs/adr/       Architecture decision records
scripts/        Brand asset generator
```

## Requirements

- **Node.js 22+** (tested on Node 24) and **npm 10+** (npm workspaces)
- **Docker + Docker Compose** (optional) for the full local stack
- No paid services are needed for local development

## Quickstart A — run on your machine (no Docker required to boot the UI/API)

```bash
# 1. Install dependencies
npm install

# 2. Start PostgreSQL + Redis (Docker is the easiest way to get them locally)
docker compose --env-file .env.example -f infra/docker/docker-compose.yml up -d postgres redis
cp .env.example .env   # then edit if your local passwords/ports differ

# 3. Create the schema and load demo data
npm run db:migrate
npm run db:seed

# 4. Start everything (API :4000, web :3000, admin :3001)
npm run dev
```

Open:

| URL                                   | What                                            |
| ------------------------------------- | ----------------------------------------------- |
| <http://localhost:3000>               | Public site (landing) with live API health pill |
| <http://localhost:3000/styleguide>    | Design system style guide (all live components) |
| <http://localhost:3001/admin/>        | Admin console shell (Phase 1 scaffold)          |
| <http://localhost:4000/healthz>       | API liveness                                    |
| <http://localhost:4000/readyz>        | API readiness (PostgreSQL + Redis)              |
| <http://localhost:4000/api/v1/health> | Public API health (`?verbose=true` adds checks) |

Useful individual commands: `npm run dev:api`, `npm run dev:web`, `npm run dev:admin`.
The Vite dev servers proxy `/api`, `/healthz`, `/readyz` and `/socket.io` to
`http://127.0.0.1:4000`, so leaving `VITE_API_URL=` empty works even without CORS.

## Quickstart B — full Docker Compose stack

```bash
cp .env.example .env
docker compose --env-file .env -f infra/docker/docker-compose.yml up --build
```

Services: `postgres`, `redis`, `coturn`, `migrate` (one-shot), `api`, `web`, `admin`,
`proxy` (Caddy edge on :8080), and an optional `livekit` SFU behind the `livekit` profile
(`docker compose ... --profile livekit up --build`).

Then open <http://localhost:8080> (member app), <http://localhost:8080/admin/> (admin),
<http://localhost:4000/healthz> (API).

> The Compose stack was written but **not executed** in the build environment because Docker is
> unavailable there (and no YAML parser was available to validate it). See
> [DEPLOYMENT.md](DEPLOYMENT.md); verify it on first run.

## Quality checks

```bash
npm run format:check   # Prettier
npm run lint           # ESLint (flat config, TypeScript + React hooks)
npm run typecheck      # tsc --noEmit in every workspace
npm run test           # Vitest in every workspace (unit + embedded-Postgres DB tests)
npm run build          # Vite builds for web/admin + tsup bundle for the API
npm run check          # all of the above, in order
```

Tests boot a real, throwaway PostgreSQL 19 server from the `embedded-postgres` dev
dependency — no Docker or system database is needed for `npm run test`. See
[TESTING.md](TESTING.md) for exact coverage and what is not tested yet.

## Demo data (local only)

`npm run db:seed` is idempotent and creates three demo accounts
(`mira@kismet.local`, `noah@kismet.local`, `kai@kismet.local`) with the password from
`SEED_DEMO_PASSWORD` (default `kismet-demo-password`), 16 interests, one community, one
scheduled room + event, one DM conversation, one match, one report + case, and a notification.
Sign-in does not exist yet in Phase 1; the accounts exist for Phase 2 onward. The seed
refuses to run with `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true`.

## Scripts

| Command                                                  | Purpose                                                         |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| `npm run dev`                                            | API + web + admin together                                      |
| `npm run build`                                          | Production builds for all apps                                  |
| `npm run typecheck` / `lint` / `format` / `format:check` | Static checks                                                   |
| `npm run test`                                           | All Vitest suites                                               |
| `npm run check`                                          | format:check + lint + typecheck + test + build                  |
| `npm run db:generate`                                    | Generate a new SQL migration from schema changes                |
| `npm run db:migrate`                                     | Apply pending migrations (`DATABASE_URL`)                       |
| `npm run db:seed`                                        | Load demo data (idempotent)                                     |
| `npm run db:verify`                                      | Print server version, table count and applied migrations        |
| `npm run brand:assets`                                   | Regenerate PNG icons from `brand/*.svg` and copy into both apps |
| `npm run docker:up` / `docker:down` / `docker:livekit`   | Compose helpers (use `.env`)                                    |

## Documentation

- Product: [PRD.md](PRD.md) · [ROADMAP.md](ROADMAP.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md) · [brand/BRAND.md](brand/BRAND.md)
- Engineering: [ARCHITECTURE.md](ARCHITECTURE.md) · [DATABASE.md](DATABASE.md) · [API.md](API.md) · [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md) · [WEBRTC.md](WEBRTC.md)
- Operations: [DEPLOYMENT.md](DEPLOYMENT.md) · [OPERATIONS.md](OPERATIONS.md) · [TESTING.md](TESTING.md)
- Safety & legal: [SECURITY.md](SECURITY.md) · [PRIVACY.md](PRIVACY.md) · [TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md)
- Decisions: [docs/adr/](docs/adr/)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · [AGENTS.md](AGENTS.md) · [CHANGELOG.md](CHANGELOG.md)

## Secrets

Never commit a real `.env`. Every app and the repository root have an `.env.example`; copy it
to `.env` (or `.env.local` for Vite apps) and edit locally. Production secrets belong in your
hosting provider's secret store. See [SECURITY.md](SECURITY.md).

## License

Private and proprietary for now (UNLICENSED). Third-party dependencies keep their own
open-source licenses.
