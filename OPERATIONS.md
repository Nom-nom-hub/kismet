# Kismet Operations Runbook

Phase 1 covers local development operations. Production operations (metrics, alerting,
backups, on-call) are planned for Phase 10; this file records the commands and behaviours that
exist now.

## Health endpoints

| Endpoint             | Purpose                | Behaviour                                                                                                                                                                                                                                                                                |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /healthz`       | Liveness probe         | Always 200 when the process serves HTTP. No dependency checks. `cache-control: no-store`                                                                                                                                                                                                 |
| `GET /readyz`        | Readiness probe        | Checks PostgreSQL (`select 1`, 3 s timeout) and Redis (`PING`, 2 s timeout) if `REDIS_URL` is set. 200 with checks on success; **503** with `SERVICE_UNAVAILABLE` error envelope and `details.checks` when the database fails or Redis is configured and fails. Redis absent = `skipped` |
| `GET /api/v1/health` | Public health document | `{ data: { status, service, version, environment, timestamp, uptimeSeconds } }`; `?verbose=true` adds `checks` and sets `status: "degraded"` (still 200) if a dependency fails                                                                                                           |

Readiness returns 503 when Redis is configured but unreachable because matchmaking, presence
and rate-limit sharing depend on it. During a Redis outage you can remove `REDIS_URL` and
restart the API to serve DB-backed routes only (Phase 1 has only health routes).

## Logs

- Structured JSON on stdout (pino): `level`, `time`, `service`, `version`, `env`, `reqId`,
  `req` (method, url, host), `res` (statusCode), `responseTime`.
- Redacted: cookies, `authorization`, `x-api-key`, `set-cookie`, password/token/secret/apiKey
  fields, emails and dates of birth (see `REDACT_PATHS` in `@kismet/security`).
- Request bodies are not logged.
- Errors: 5xx logged at `error` with the stack; 4xx logged at `info` with code/status only.
- Set `LOG_LEVEL` (`debug` locally; `info` in production).

## Graceful shutdown

`SIGINT` / `SIGTERM` → stops accepting connections, closes Fastify (including Socket.IO),
quits Redis, ends the PostgreSQL pool, exits 0. Forced exit after `SHUTDOWN_TIMEOUT_MS`
(default 10 s). Unhandled promise rejections are logged; uncaught exceptions are logged at
`fatal` and exit 1 (let the orchestrator restart).

## Common tasks

```bash
# Start everything locally (no Docker for API/web/admin)
npm run dev

# Database
npm run db:migrate           # apply pending migrations (DATABASE_URL)
npm run db:seed              # idempotent demo data (local only)
npm run db:verify            # server version, table count, applied migrations

# Backups (Compose Postgres)
docker compose --env-file .env -f infra/docker/docker-compose.yml exec postgres \
  pg_dump -U kismet -d kismet -Fc > kismet-$(date +%F).dump

# View container logs / status
docker compose --env-file .env -f infra/docker/docker-compose.yml ps
docker compose --env-file .env -f infra/docker/docker-compose.yml logs -f api

# Restart only the API after a config change
docker compose --env-file .env -f infra/docker/docker-compose.yml up -d --build api
```

## Troubleshooting

| Symptom                                                             | Likely cause                                                                              | Action                                                                                                                         |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| API exits at start with `Invalid configuration:`                    | Missing/invalid env var                                                                   | The message lists variable names and rules (never values). Check `.env` against `.env.example`                                 |
| `Invalid configuration: IP_HASH_SECRET is required in production`   | `NODE_ENV=production` without the hash secret                                             | Set a long random `IP_HASH_SECRET`                                                                                             |
| `/readyz` 503 with `checks.database.status = "fail"`                | Postgres down, wrong `DATABASE_URL`, or migrations not run                                | Check Postgres health; verify URL; run `npm run db:migrate`                                                                    |
| `/readyz` 503 with `checks.redis.status = "fail"`                   | `REDIS_URL` set but Redis unreachable                                                     | Start Redis or unset `REDIS_URL`                                                                                               |
| `db:migrate` cannot connect                                         | `.env` root file missing or wrong host (`postgres` vs `localhost`)                        | For host commands use `localhost` in `DATABASE_URL`; inside Compose use `postgres`                                             |
| Seed refuses to run                                                 | `NODE_ENV=production`                                                                     | Expected guard; use local env or `SEED_ALLOW_PRODUCTION=true` deliberately                                                     |
| Web page shows "API unreachable"                                    | API not running on :4000, or CORS/host mismatch                                           | Start API (`npm run dev:api`); keep `VITE_API_URL` empty to use the Vite proxy; check `CORS_ORIGINS` when calling cross-origin |
| Vite dev server returns "Blocked request. This host is not allowed" | Accessing through a non-local hostname                                                    | Add the host via `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=<host>` in your environment (do not commit it)                        |
| 429 responses during local testing                                  | Global rate limit                                                                         | Raise `RATE_LIMIT_MAX` in `.env` for local use                                                                                 |
| Tests fail to start embedded Postgres                               | Missing `@embedded-postgres/linux-x64` optional dependency or no write access to temp dir | Re-run `npm install`; ensure `/tmp` is writable; tests run as non-root                                                         |

## Security incident quick steps (Phase 1)

1. Rotate `IP_HASH_SECRET` and any exposed secret; restart the API.
2. If a token/secret was committed: rotate first, then purge repository history.
3. Since there is no authentication yet, there are no user sessions to revoke; take the API
   offline if it was exposed publicly.
4. Record the incident and follow up in `SECURITY.md`.
