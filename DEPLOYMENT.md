# Kismet Deployment

Status: Phase 10. Two supported paths: local development (verified in the sandbox, CI and
Playwright) and a production Compose topology with Caddy TLS. The production Compose file and
Caddy/TLS config were **written and reviewed but not executed in the build sandbox** because
Docker is not available there. The logical backup and restore scripts **were executed and
verified** against real PostgreSQL (see [Backup and restore](#5-backup-and-restore)).

## 1. Local development

Requirements: Node 22+ (tested on Node 24), npm 10+, PostgreSQL 17+ (or the embedded helper),
optional Redis.

```bash
npm install
cp .env.example .env
npm run stack:local   # embedded PG (migrated+seeded) + API :4000 + web :3000
# or with your own Postgres/Redis:
docker compose --env-file .env.example -f infra/docker/docker-compose.yml up -d postgres redis
npm run db:migrate && npm run db:seed && npm run dev
```

`EMAIL_TRANSPORT=console` shows verification and reset links in the UI and at
`GET /api/v1/dev/inbox`; demo login `mira@kismet.local` / `kismet-demo-password`. To use the
full local Docker stack:

```bash
cp .env.example .env
docker compose --env-file .env -f infra/docker/docker-compose.yml up --build
```

Local stack services: `postgres`, `redis`, `coturn`, `mailpit` (:8025), one-shot `migrate`,
`api` (:4000), `web` (:3000), `admin` (:3001), `proxy` Caddy (:8080), optional `livekit`.
Local proxy configs (`infra/docker/{Caddyfile,web.Caddyfile,admin.Caddyfile}`) now set CSP and
security headers; `Caddyfile` does not expose `/metrics` at the public edge.

## 2. Production topology

```
DNS (KISMET_DOMAIN) -> host :80/:443 -> Caddy (Caddyfile.prod, automatic TLS + HSTS)
   /api/* /socket.io/* /healthz /readyz -> api:4000
   /admin /admin/*                      -> admin:3001
   everything else                      -> web:3000
api -> postgres:5432, redis:6379, uploads volume
one-shot migrate -> postgres  (api waits for service_completed_successfully)
optional profiles: coturn (turn), livekit (livekit)
```

### 2.1 First deploy

1. Provision a host with Docker Engine + Compose v2, a persistent disk, and DNS A/AAAA
   records for `KISMET_DOMAIN` pointing at it. Open 80/tcp, 443/tcp, 443/udp (HTTP/3).
2. Create `.env.production` from `.env.production.example` and fill every required value.
   Keep it out of git (`chmod 600`). Required: `POSTGRES_PASSWORD`, `DATABASE_URL`,
   `REDIS_PASSWORD`, `REDIS_URL`, `IP_HASH_SECRET` (32+ random bytes), `CORS_ORIGINS`,
   `APP_PUBLIC_URL`, `EMAIL_FROM`, `EMAIL_SMTP_URL`, `KISMET_DOMAIN`, and TURN values when
   `ICE_TRANSPORT_POLICY=relay` (the product default).
3. Start the stack:

   ```bash
   docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml up -d --build
   ```

   `migrate` runs `dist/migrate-cli.js` once and must finish before `api` starts. The API
   image contains the migration SQL from `packages/database/drizzle` at `/migrations`.
   Migrations are forward-only and append-only; never edit an applied migration.

4. Verify:

   ```bash
   curl -fsS https://$KISMET_DOMAIN/healthz
   curl -fsS https://$KISMET_DOMAIN/readyz
   curl -fsS https://$KISMET_DOMAIN/api/v1/health
   docker compose ... ps
   ```

5. Optional profiles:

   ```bash
   docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml --profile turn up -d
   docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml --profile livekit up -d
   ```

   `livekit.prod.yaml` contains placeholders; replace them and set the same key/secret in
   `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` with `LIVEKIT_ENABLED=true` and a client-reachable
   `LIVEKIT_URL`. Managed LiveKit is a simpler alternative: remove the local service and point
   env vars at the provider.

### 2.2 Containers, health and signals

| Service    | Image / command                                      | Health check               | Notes                                                            |
| ---------- | ---------------------------------------------------- | -------------------------- | ---------------------------------------------------------------- |
| `postgres` | `postgres:17-alpine`                                 | `pg_isready`               | Volume `pgdata`; port not published                              |
| `redis`    | `redis:7-alpine` (password, no persistence)          | `redis-cli ping`           | Rate limits, queue coordination, presence                        |
| `migrate`  | API image, `node apps/api/dist/migrate-cli.js`       | one-shot exit 0            | `depends_on` gate for API                                        |
| `api`      | API image, `node apps/api/dist/server.js`            | `GET /readyz` (DB + Redis) | `init: true`, read-only root, tmpfs `/tmp`, `STOPSIGNAL SIGTERM` |
| `cleanup`  | API image, `node apps/api/dist/cleanup-cli.js` (ops) | one-shot                   | Run on a schedule via cron/orchestrator                          |
| `web`      | `web.Dockerfile` (Caddy static)                      | `GET /`                    | `VITE_API_URL=` empty so requests are same-origin                |
| `admin`    | `admin.Dockerfile` (Caddy static)                    | `GET /admin/`              | Under `/admin`; restrict at edge/identity proxy if needed        |
| `proxy`    | `caddy:2-alpine` + `Caddyfile.prod`                  | `GET /healthz` on :80      | 80/443, volumes `caddy_data`, `caddy_config`                     |
| `coturn`   | `coturn/coturn` (profile `turn`)                     | none                       | 3478 udp/tcp + relay UDP range; mount TLS certs for 5349         |
| `livekit`  | `livekit/livekit-server` (profile `livekit`)         | none                       | 7881/tcp, 7882/udp; signaling behind proxy/TLS if exposed        |

- **Health**: `/healthz` is liveness (no dependencies), `/readyz` checks PostgreSQL and
  Redis, `/api/v1/health` is the public envelope version (`?verbose=true` adds checks).
- **Graceful shutdown**: the API handles SIGTERM/SIGINT, stops accepting connections, closes
  Socket.IO clients and drains Fastify within `SHUTDOWN_TIMEOUT_MS` (default 10000 ms).
  Compose uses `init: true` and `STOPSIGNAL SIGTERM`; give `docker stop` a timeout ≥ 15 s.
- **Migrations on deploy**: `migrate` runs before API start in Compose. On other platforms run
  `node apps/api/dist/migrate-cli.js` as a release/pre-deploy step and only start the new API
  version after it exits 0.
- **Security headers**: CSP, HSTS, X-Content-Type-Options, Referrer-Policy, X-Frame-Options,
  COOP/CORP and Permissions-Policy are set in `Caddyfile.prod` (and local Caddyfiles minus
  HSTS). `style-src` allows `'unsafe-inline'` because React writes inline `style` attributes;
  no `dangerouslySetInnerHTML` or inline scripts exist. Tighten with a nonce/hash if inline
  styles are removed later.
- **API image**: multi-stage Node 24 Alpine build, `npm prune --omit=dev` before copying
  runtime dependencies, non-root `node` user, `UPLOAD_DIR=/app/data/uploads` on a volume.
  Images were not built in this sandbox (no Docker); `npm run build` itself passes locally.

### 2.3 Scaling and external services

- Run one API container by default. In-memory Socket.IO delivery uses the Redis adapter when
  `REDIS_URL` is set; rate limits use the Redis store. Horizontal scaling requires sticky
  sessions at the proxy for Socket.IO long-polling; WebSocket-only transports are less
  sensitive. Check the Redis adapter and load-test before scaling beyond one instance.
- **Postgres**: managed (with automated backups/PITR) is recommended; remove the local service
  and point `DATABASE_URL` at it. PgBouncer in transaction mode is compatible with the pooled
  `pg` queries; migrations require a direct connection.
- **Redis**: managed with TLS (`rediss://`) is recommended.
- **TURN**: public hostnames on ports 3478/5349 plus the relay UDP range. Set
  `TURN_URLS`, `STUN_URLS`, `TURN_STATIC_AUTH_SECRET` (same value in coturn), realm and
  external IP. `ICE_TRANSPORT_POLICY=relay` is the privacy default; `all` leaks host/srflx
  candidates and is for local tests only.
- **SFU**: enable LiveKit only after testing a real two-party group call in a supported
  browser; the API returns honest `SERVICE_UNAVAILABLE` when unconfigured.
- **SMTP**: production refuses the console transport. Use a verified sender domain and
  SPF/DKIM/DMARC; confirm verification and reset emails land.
- **Storage**: avatars are on a local persistent volume. For multiple hosts, move to shared
  object storage before scaling out (see ADR-0010; not implemented).
- **Age assurance**: `AGE_ASSURANCE_PROVIDER=none` is the honest default; no third-party
  provider is integrated by default. Configure an adapter/provider before a public launch that
  requires it.
- **Push (VAPID)**: web push is not implemented; no VAPID keys are needed today.

## 3. Environment variables

Full template: [.env.production.example](.env.production.example). Key groups:

| Group             | Variables                                                                                                                                                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime           | `NODE_ENV`, `LOG_LEVEL`, `APP_VERSION`, `SHUTDOWN_TIMEOUT_MS`                                                                                                                                                                                               |
| Database/Redis    | `DATABASE_URL`, `DB_POOL_MAX`, `REDIS_URL`                                                                                                                                                                                                                  |
| HTTP/security     | `CORS_ORIGINS`, `APP_PUBLIC_URL`, `COOKIE_DOMAIN`, `TRUST_PROXY`, `IP_HASH_SECRET`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_BACKOFF_BASE_SECONDS`, `LOGIN_BACKOFF_MAX_SECONDS` |
| Sessions          | `SESSION_TTL_DAYS`, `SESSION_IDLE_TIMEOUT_MINUTES`, `ADMIN_SESSION_TTL_HOURS`, `ADMIN_SESSION_IDLE_TIMEOUT_MINUTES`                                                                                                                                         |
| Email             | `EMAIL_TRANSPORT`, `EMAIL_FROM`, `EMAIL_SMTP_URL`                                                                                                                                                                                                           |
| WebRTC            | `STUN_URLS`, `TURN_URLS`, `TURN_STATIC_AUTH_SECRET`, `TURN_CREDENTIAL_TTL_SECONDS`, `ICE_TRANSPORT_POLICY`                                                                                                                                                  |
| SFU               | `LIVEKIT_ENABLED`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`                                                                                                                                                                                   |
| Observability     | `METRICS_TOKEN`, `ERROR_TRACKING_WEBHOOK_URL`                                                                                                                                                                                                               |
| Age assurance     | `AGE_ASSURANCE_PROVIDER`                                                                                                                                                                                                                                    |
| Matchmaking/rooms | `EVENT_REMINDER_LEAD_MINUTES`, `MATCHMAKING_*` (see template)                                                                                                                                                                                               |
| Edge/Compose      | `KISMET_DOMAIN`, `POSTGRES_*`, `REDIS_PASSWORD`, `TURN_REALM`, `TURN_EXTERNAL_IP`                                                                                                                                                                           |

Production validation rejects weak/missing secrets and URLs with credentials in unexpected
places; config errors print variable names, not values.

## 4. Monitoring hooks

- **Metrics**: `GET /metrics` on the API (internal network; not routed by the public proxy)
  returns Prometheus text: HTTP request count by method/route/status, request duration
  histogram, 5xx counter, WebSocket connection gauge, matchmaking queue depth, active rooms
  and process uptime. Set `METRICS_TOKEN` and scrape with `Authorization: Bearer <token>`;
  without a token the endpoint is open, so keep it on the private network.
- **Error tracking**: set `ERROR_TRACKING_WEBHOOK_URL` to receive a JSON POST for unhandled
  5xx errors with source/environment/version, request id, method, path (query stripped),
  error name/message and stack. No cookies, headers, request bodies, emails or IPs are sent.
  Delivery failures are logged and never break responses.
- **Logs**: structured JSON (pino). Request logs contain method, path without query, host and
  status — never raw IPs, cookies, authorization headers or query strings. Credential-like
  fields are redacted recursively. Client errors (4xx) are not sent to error tracking.

## 5. Backup and restore

Backups use a logical JSONL gzip archive produced by the app's own database client, so no
`pg_dump`/`pg_restore` binary is required:

```bash
# Backup (single REPEATABLE READ transaction; writes kismet-<timestamp>.jsonl.gz in BACKUP_DIR)
DATABASE_URL=... BACKUP_DIR=/var/backups/kismet npx tsx scripts/db-backup.ts
# Restore into a migrated or empty database (applies migrations first)
TARGET_DATABASE_URL=... npx tsx scripts/db-restore.ts /var/backups/kismet/kismet-latest.jsonl.gz
```

What restore does, in one transaction: applies migrations, truncates all public tables,
loads rows with `session_replication_role=replica`, resets serial/identity sequences, compares
row counts against the backup header and commits. Any failure rolls back and leaves the
target unchanged. The role must be allowed to set `session_replication_role` (superuser, or
`rds_superuser` on RDS-style managed databases); otherwise use the provider's snapshot/PITR
tooling for disaster recovery and treat this script as a migration/verification tool.

**Tested drill** (run in the sandbox on 2026-12-18):

```bash
npx tsx scripts/verify-backup-restore.ts
# backup: .../kismet-latest.jsonl.gz (5852 bytes, 57 tables)
# restore: ok (57 tables, 104 rows, sequences reset)
# backup/restore drill passed
```

The drill migrates and seeds an embedded PostgreSQL, runs a backup, creates a fresh database,
runs restore, compares 57-table / 5-user / 3-message counts and inserts + deletes a new session
row to prove sequences were reset. Keep a copy off-host (for example object storage); local
pruning removes `kismet-*.jsonl.gz` older than `BACKUP_RETENTION_DAYS` (default 14).

Schedule example (cron on the host, daily 03:15 UTC):

```cron
15 3 * * * cd /srv/kismet && DATABASE_URL=... BACKUP_DIR=/var/backups/kismet npx tsx scripts/db-backup.ts >>/var/log/kismet-backup.log 2>&1
```

Containerised equivalent: run the API image with `node_modules/.bin/tsx` unavailable — the
scripts are TypeScript; run them from a checkout/host with Node 24 deps, or adapt the backed-up
SQL into a one-off job. `pg_dump`/`pg_restore` backups made with the same PostgreSQL major
version remain valid for PITR-style restores.

## 6. Rollback

1. **Application rollback**: redeploy the previous image tag (set `APP_VERSION` and rebuild,
   or pin image digests). Schema changes are forward-only: do not delete columns/tables in the
   same release that adds code that reads them (expand-contract). The Phase 10 migration adds
   only `login_attempts`, which older builds ignore safely.
2. **Database rollback**: restore the latest verified backup into a fresh database and point
   `DATABASE_URL` at it, or restore to a point in time with managed PostgreSQL. Never run a
   destructive down-migration on production data.
3. **Proxy/config rollback**: keep the previous `Caddyfile.prod`/Compose file in version
   control; restart `proxy` after reverting. Certificates persist in `caddy_data`.
4. **Verification after rollback**: `/healthz`, `/readyz`, sign in as a test member, send a
   message, join a room, check `/metrics` growth and error logs.

## 7. Known deployment caveats

- Docker, Compose, Caddy, coturn and LiveKit configs are validated by review and syntax
  checks only in this sandbox; first run on a real host is still required.
- Web push/VAPID, object storage and an age-assurance provider are not implemented/integrated.
- `coturn` and `livekit` images use floating tags in the template; pin digests for production.
- Admin console shares `/admin` on the main domain by default; restrict it at the edge or
  enable the commented separate-host block in `Caddyfile.prod`.
