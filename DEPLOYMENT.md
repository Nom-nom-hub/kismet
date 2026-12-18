# Kismet Deployment

Status: Phase 2. Local development infrastructure is written; the Docker Compose stack has
**not been executed** in the build environment (no Docker there — only the YAML is parsed and
linted). Treat the first `docker compose up --build` as something to verify before depending
on it.

## 1. Local development

### 1.1 Without Docker (fastest for code work)

Requirements: Node 22+ (tested Node 24), npm 10+, a PostgreSQL 17+ instance, optional Redis.

```bash
npm install
cp .env.example .env            # edit DATABASE_URL if your Postgres differs
# with only Postgres/Redis from compose:
docker compose --env-file .env.example -f infra/docker/docker-compose.yml up -d postgres redis
npm run db:migrate
npm run db:seed
npm run dev                     # api :4000, web :3000, admin :3001
```

No Docker at all? Point `DATABASE_URL` at any PostgreSQL 17+. `npm run test` needs no
database server because tests boot an embedded PostgreSQL binary.

No Postgres and no Docker at all? `npm run stack:local` boots a self-contained stack: embedded
PostgreSQL (migrated and seeded), the API on :4000 with `EMAIL_TRANSPORT=console` (links and
tokens are shown in the API log, at `GET /api/v1/dev/inbox` and in the web UI dev notice) and
the web app on :3000. Demo login: `mira@kismet.local` / `kismet-demo-password`. For real email
locally, set `EMAIL_TRANSPORT=smtp` and `EMAIL_SMTP_URL` (for example a local SMTP catcher).

### 1.2 Full Docker Compose stack

```bash
cp .env.example .env
docker compose --env-file .env -f infra/docker/docker-compose.yml up --build
# optional SFU for Phase 6 work:
docker compose --env-file .env -f infra/docker/docker-compose.yml --profile livekit up --build
```

| Service                       | Image / build                                                       | Port(s)                       | Health check                                |
| ----------------------------- | ------------------------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| `postgres`                    | `postgres:17-alpine`                                                | 5432                          | `pg_isready`                                |
| `redis`                       | `redis:7-alpine`                                                    | 6379                          | `redis-cli ping`                            |
| `coturn`                      | `coturn/coturn:latest`                                              | 3478 udp/tcp, 49160–49200 udp | `turnutils_stunclient`                      |
| `mailpit`                     | `axllent/mailpit:latest`                                            | 1025 (SMTP), 8025 (web UI)    | none                                        |
| `migrate`                     | `infra/docker/api.Dockerfile` (`node apps/api/dist/migrate-cli.js`) | —                             | one-shot (`service_completed_successfully`) |
| `api`                         | `infra/docker/api.Dockerfile`                                       | 4000                          | `GET /healthz` from inside container        |
| `web`                         | `infra/docker/web.Dockerfile` (Caddy)                               | 3000                          | `GET /`                                     |
| `admin`                       | `infra/docker/admin.Dockerfile` (Caddy)                             | 3001 (`/admin/`)              | `GET /admin/`                               |
| `proxy`                       | `caddy:2-alpine` + `infra/docker/Caddyfile`                         | 8080                          | `GET /healthz`                              |
| `livekit` (profile `livekit`) | `livekit/livekit-server:latest`                                     | 7880, 7881/tcp, 7882/udp      | none (optional)                             |

Entry points: <http://localhost:8080> (everything same-origin through `proxy`),
<http://localhost:3000>, <http://localhost:3001/admin/>, <http://localhost:4000/healthz>.

Notes and known caveats for the Compose stack:

- The API container runs with `NODE_ENV=production` inside Compose (optimized, HSTS on). It
  gets `IP_HASH_SECRET` from `.env`; change it from the default.
- Production mode requires `EMAIL_TRANSPORT=smtp` with `EMAIL_SMTP_URL` (the console transport
  never delivers mail). Compose defaults to `smtp://mailpit:1025`; open <http://localhost:8025>
  to read verification and reset emails. Set `EMAIL_SMTP_URL` in `.env` to use a real provider.
- `APP_PUBLIC_URL` must be the URL members open in the browser (`http://localhost:8080`
  through `proxy` in Compose). It is the base of verification and reset links in emails.
- Avatars are stored on the local disk (`UPLOAD_DIR`, Compose volume `uploads`). A real
  deployment needs a persistent volume or a switch to object storage (ADR-0010).
- `coturn/coturn` and `livekit/livekit-server` use `:latest`; pin digests for reproducible
  deployments.
- `TURN_URLS` and `LIVEKIT_URL` in `.env` point at `localhost` for clients running on the host
  browser. In a real deployment they must be public hostnames reachable by clients.
- Caddy configs have not been executed here; Caddy validates config on start. Check logs of
  the `web`, `admin`, `proxy` containers on first run.
- The optional LiveKit service in `--dev` mode uses the key/secret from `LIVEKIT_API_KEY` /
  `LIVEKIT_API_SECRET`; Phase 6 will mint join tokens and verify the pairing.

## 2. Environment variables

Root `.env` (Compose): see [.env.example](.env.example). Important variables:

| Variable                                             | Used by                  | Notes                                                                         |
| ---------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------- |
| `NODE_ENV`                                           | api                      | `development` / `test` / `production` (hardening rules apply in production)   |
| `DATABASE_URL`                                       | api, migrate, db scripts | `postgresql://…` required                                                     |
| `REDIS_URL`                                          | api                      | Optional in Phase 1; readiness reports `skipped` when absent                  |
| `API_HOST`, `API_PORT`                               | api                      | default `0.0.0.0:4000`                                                        |
| `LOG_LEVEL`                                          | api                      | pino level, default `info`                                                    |
| `APP_VERSION`                                        | api, web, admin          | shown in health output                                                        |
| `CORS_ORIGINS`                                       | api                      | comma-separated exact origins; no `*` in production                           |
| `TRUST_PROXY`                                        | api                      | `true` behind a reverse proxy                                                 |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW`                | api                      | default 300 / `1 minute`                                                      |
| `IP_HASH_SECRET`                                     | api                      | **required in production**; key for HMAC IP hashing                           |
| `STUN_URLS`, `TURN_URLS`                             | api (Phase 3)            | comma-separated                                                               |
| `TURN_STATIC_AUTH_SECRET`                            | api, coturn              | ≥16 chars; required when `TURN_URLS` is set                                   |
| `TURN_CREDENTIAL_TTL_SECONDS`                        | api (Phase 3)            | default 3600, max 86400                                                       |
| `ICE_TRANSPORT_POLICY`                               | api (Phase 3)            | `all` (default) or `relay` (privacy mode)                                     |
| `LIVEKIT_ENABLED` + `LIVEKIT_URL/API_KEY/API_SECRET` | api (Phase 6)            | enabling requires all three credentials                                       |
| `APP_PUBLIC_URL`                                     | api                      | public web URL used in email links, default `http://localhost:3000`           |
| `COOKIE_DOMAIN`                                      | api                      | optional; set when web and API share a parent domain in production            |
| `SESSION_TTL_DAYS`, `SESSION_IDLE_TIMEOUT_MINUTES`   | api                      | session lifetime, default 30 days / 1440 minutes                              |
| `EMAIL_TRANSPORT`, `EMAIL_FROM`, `EMAIL_SMTP_URL`    | api                      | `console` (default, never delivers) or `smtp`; **production requires `smtp`** |
| `UPLOAD_DIR`                                         | api                      | avatar storage root, default `./data/uploads`                                 |
| `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW`      | api                      | per-IP limits on auth routes, default 10 / `15 minutes`                       |
| `AGE_ASSURANCE_PROVIDER`                             | api (Phase 7)            | `none` now; provider hook is designed, self-declared DOB only                 |
| `SEED_DEMO_PASSWORD`                                 | seed                     | local only                                                                    |
| `VITE_API_URL`, `VITE_WS_URL`, `VITE_APP_VERSION`    | web, admin builds        | empty `VITE_API_URL` = same origin                                            |

Secrets (`POSTGRES_PASSWORD`, `IP_HASH_SECRET`, `TURN_STATIC_AUTH_SECRET`, `LIVEKIT_API_SECRET`,
`EMAIL_SMTP_URL` credentials, any age-assurance key) must come from a secret store in production.

Email delivery is not configured yet: there are no provider credentials. Until Teck supplies an
SMTP URL and a verified sender domain (`EMAIL_FROM`), no verification or reset mail leaves the
server outside local console/SMTP-catcher mode.

## 3. Production build artefacts

```bash
npm install --no-audit --no-fund
npm run build
# apps/api/dist/server.js (+ migrate-cli.js, chunks)  → run with: node apps/api/dist/server.js
# apps/web/dist/                                      → static files
# apps/admin/dist/                                    → static files served under /admin/
```

API runtime requires `node_modules` (production deps) because `pg`, `drizzle-orm`, Fastify,
Socket.IO, ioredis and pino stay external. The API Docker image already lays this out.

## 4. Production topology (target)

1. **DNS/TLS** at the edge (Caddy/ALB/Cloudflare) → web static, admin static (`/admin`,
   IP-restricted or SSO later), API (`/api`, `/socket.io` with WebSocket support and long
   idle timeouts, `/healthz`, `/readyz`).
2. **PostgreSQL** managed, automated backups + PITR, TLS required, separate migration and app
   roles (Phase 10).
3. **Redis** managed or self-hosted with persistence off (ephemeral), TLS/auth, separate
   logical DBs per environment.
4. **API**: ≥2 replicas behind the LB. Phase 3+ requires a Redis adapter for Socket.IO so
   events reach the replica holding the socket. `TRUST_PROXY=true`.
5. **TURN**: coturn on a public IP with `turns:` on 5349, 3478, relay range 49160–49200/UDP,
   `static-auth-secret` from the API's secret store. One TURN host per region eventually.
6. **SFU (Phase 6)**: LiveKit Cloud or self-hosted (with its own TURN/UDP ports) — ADR-0005.
7. **Observability (Phase 10)**: log shipping, metrics, error tracking, alerting on readiness,
   TURN relay usage and SFU load.

## 5. Backup and restore (PostgreSQL)

Local example:

```bash
docker compose --env-file .env -f infra/docker/docker-compose.yml exec postgres \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > kismet-$(date +%F).dump

# restore into a fresh database
docker compose ... exec -T postgres createdb -U "$POSTGRES_USER" kismet_restore
docker compose ... exec -T postgres pg_restore -U "$POSTGRES_USER" -d kismet_restore --no-owner < kismet-YYYY-MM-DD.dump
```

Production: managed daily backups + PITR, encrypt backups, test a restore quarterly.
Redis needs no backup (ephemeral state only).

## 6. Cost model (must not be treated as infrastructure-free)

| Component          | Main cost drivers                                                       | Notes                                                                                               |
| ------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| API/compute        | vCPU/RAM per replica, egress                                            | cheap relative to media                                                                             |
| PostgreSQL         | storage, IOPS, backups, HA                                              | sizes with messages/audit logs                                                                      |
| Redis              | RAM (queues, presence, adapter)                                         | small                                                                                               |
| TURN bandwidth     | **relay traffic in + out**, 1:1 calls that cannot P2P or use relay mode | biggest hidden cost: budget per GB; cap bandwidth per session (`max-bps`), prefer P2P when possible |
| SFU bandwidth      | group minutes × participants (mostly egress)                            | scales with rooms; LiveKit Cloud bills per participant-minute                                       |
| Object storage/CDN | avatars, covers, static assets                                          | small                                                                                               |
| Email              | verification/reset/security volume                                      | per 1k emails                                                                                       |
| Monitoring         | logs/metrics retention                                                  | keep log volume bounded with redaction + sampling                                                   |
| Moderation         | human hours + tooling                                                   | largest non-infra cost                                                                              |

## 7. Not done yet (honest list)

- Compose stack execution and fixes (Docker unavailable during the Phase 1 and Phase 2 build).
- Real email delivery (no provider credentials; only console and SMTP adapter code exist).
- No production deploy pipeline, no domain, no TLS certificates.
- No automated backups, no monitoring/alerting, no metrics endpoint yet.
- No blue/green or zero-downtime migration procedure yet (expand-contract policy to be
  written in Phase 10; Phase 1 migrations are additive baseline).
