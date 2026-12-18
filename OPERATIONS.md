# Kismet Operations Runbook

Status: Phase 10. Use with [DEPLOYMENT.md](DEPLOYMENT.md) (topology, env, backup, rollback)
and [SECURITY.md](SECURITY.md) (security posture, secrets, limitations).

## 1. Routine checks

| Check         | How                                                                                    | Healthy signal                                   |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Liveness      | `GET /healthz`                                                                         | 200 `{status:"ok"}`                              |
| Readiness     | `GET /readyz`                                                                          | 200; checks PostgreSQL and Redis                 |
| Public health | `GET /api/v1/health?verbose=true`                                                      | 200 envelope with dependency checks              |
| Metrics       | `GET /metrics` (Bearer `METRICS_TOKEN` on the internal network)                        | Scrape 200; counters increasing                  |
| Containers    | `docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml ps` | All healthy; `migrate` exited 0                  |
| Logs          | `docker compose ... logs --tail=200 api proxy`                                         | JSON logs, no unexpected 5xx or restart loops    |
| Certificates  | Caddy logs / `curl -vI https://$KISMET_DOMAIN`                                         | Valid TLS, HSTS header present, auto-renew works |

Review these after every deploy and at least daily.

## 2. Monitoring and alerting

Prometheus text on `/metrics` includes:

- `kismet_http_requests_total{method,route,status}` — request counts; route is the Fastify
  route pattern or `unmatched`, never raw paths with query strings.
- `kismet_http_request_duration_seconds_bucket{le,method,route}` and `_sum`/`_count` —
  latency histogram (buckets 5 ms to 10 s).
- `kismet_http_errors_5xx_total` — counter for server errors.
- `kismet_ws_connections` — current Socket.IO client count.
- `kismet_matchmaking_queue_depth` — queued members (read from the database at scrape time).
- `kismet_rooms_active` — rooms in a live/active state.
- `kismet_process_uptime_seconds` — API process uptime.

Suggested starting alerts (tune after a week of baseline): `/readyz` failing for 2 minutes;
5xx rate > 1% over 5 minutes; p95 API latency > 1 s over 10 minutes on read endpoints;
`kismet_ws_connections` dropping to zero during expected peak; disk > 80% full; backup job
missing or older than 26 hours; TLS certificate expiry < 14 days; container restart count
increasing.

Error tracking: set `ERROR_TRACKING_WEBHOOK_URL` to a receiver you control (for example an
internal collector or hosted error tracker). The API POSTs JSON for unhandled 5xx errors only
(request id, method, path without query, error name/message/stack, app version/env). No
cookies, headers, bodies, emails or IPs. Receiver downtime never breaks API responses. A
4xx spike (401/429/403) is visible in `/metrics` and logs, not in error tracking.

## 3. Scheduled cleanup (retention)

Run `cleanup` daily (cron or orchestrator):

```bash
docker compose --env-file .env.production -f infra/docker/docker-compose.prod.yml --profile ops run --rm cleanup
# or from a host checkout:
DATABASE_URL=... npm run db:cleanup
# optional: REVOKED_RETENTION_DAYS (default 7), CLEANUP_CLI flags documented in cleanup-cli.ts
```

It deletes expired or long-revoked sessions and admin sessions, expired email verification
and password reset tokens, expired notifications, stale login backoff rows and expired
non-pending room invitations, and prints per-table counts. It is idempotent and safe to run
repeatedly. Log the counts (no PII) to confirm the job ran.

## 4. Backup and restore procedure

Backup daily and before every deploy that includes a migration:

```bash
DATABASE_URL=... BACKUP_DIR=/var/backups/kismet npx tsx scripts/db-backup.ts
```

Copy archives off-host and set `BACKUP_RETENTION_DAYS`. Test the restore at least monthly and
after any change to the scripts:

```bash
# 1. Create a fresh empty target database (never test restore over production).
# 2. Restore (one transaction; rolls back on any failure):
TARGET_DATABASE_URL=... npx tsx scripts/db-restore.ts /path/to/kismet-latest.jsonl.gz
# 3. Verify counts and sign in to a staging API pointed at the target.
```

The sandbox drill (`npx tsx scripts/verify-backup-restore.ts`) backs up a migrated + seeded
PostgreSQL, restores into a fresh database, compares 57 tables / 104 rows and verifies a new
insert works (sequences reset). Restore needs a role allowed to set
`session_replication_role`; on managed databases without that permission use provider
snapshot/PITR for disaster recovery.

**Real restore during an incident**: stop API traffic (maintenance page or stop `api`), take
a safety backup of the current database, create a fresh database, restore the chosen archive,
point `DATABASE_URL` at it (or swap the database name), start `api`, verify `/readyz` and core
flows, then re-enable traffic.

## 5. Deploy and rollback runbook

**Deploy**

1. Backup the database.
2. Pull/build the new images; run the one-shot `migrate` service and confirm exit 0.
3. Start the new `api` (wait for healthy `/readyz`), then `web`, `admin`, `proxy`.
4. Verify `/healthz`, `/readyz`, sign-in, send a message, join a room, check `/metrics` and
   error logs for 5 minutes.

**Rollback** (see DEPLOYMENT.md §6): redeploy the previous image tag. If the new release
migrated destructively (should never happen with expand-contract), restore the pre-deploy
backup to a fresh database. Never run an ad-hoc down-migration on production.

## 6. Incident response

| Symptom                | First checks                                                            | Action                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `/readyz` fails        | `docker compose ps`, API logs, Postgres/Redis health                    | Restart failed dependency; if DB disk full, expand storage/free space; fail over to managed replica if available                |
| API 5xx spike          | `/metrics` 5xx counter, error tracker, logs by request id               | Roll back last deploy if correlated; otherwise inspect stack and dependency errors                                              |
| Login failures spike   | 401/429 counts, `auth.login_blocked` audit events, SMTP provider status | Confirm SMTP works; check for credential stuffing (per-account backoff + Redis limits activate); block abusive sources at proxy |
| Socket/WebRTC failures | `kismet_ws_connections`, TURN/coturn logs, proxy logs, ICE config       | Verify TURN hostname/secret/ports and `ICE_TRANSPORT_POLICY=relay`; check Caddy WebSocket timeouts                              |
| Safety incident        | Admin reports/moderation queue, audit logs                              | Triage, restrict/ban via admin console, preserve audit records, follow [TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md)               |
| Secret leak            | git history, logs, env                                                  | Rotate affected secret immediately (DB password, SMTP, TURN, LiveKit, IP hash, metrics token), redeploy, audit access logs      |
| Backup failure         | Backup cron logs, disk space                                            | Fix cause and run a backup immediately; do not deploy until a fresh backup exists                                               |
| Admin console exposure | Proxy config, access logs                                               | Restrict `/admin` at edge or enable separate admin host; admin auth uses separate sessions and RBAC                             |

## 7. Logging, privacy and data handling

- Logs are JSON with redaction of credentials, tokens and emails. Request serializers emit
  method, path (query stripped), host and status only — no raw IPs, cookies or auth headers.
  IP addresses are stored only as keyed HMAC hashes (`IP_HASH_SECRET`).
- Never paste member emails, message bodies, cookies or tokens into tickets or chat.
- Account deletion removes personal data per [PRIVACY.md](PRIVACY.md); export is available
  from member settings. Audit logs retain moderation/security actions without message content.
- No call audio/video or recordings are stored by Kismet.

## 8. Known operational limitations

- Single API process unless you validate Redis adapter/Socket.IO sticky sessions and shared
  avatar storage.
- Metrics live only in process memory per instance; each scaled instance must be scraped.
- Logical backup loads tables into memory per table query; for large deployments schedule
  during low traffic or use managed PostgreSQL PITR/snapshots.
- No built-in alerting stack or log aggregation; connect your own scraper/collector.
- Production Compose/Caddy/coturn/LiveKit configs are unexecuted in the build sandbox; verify
  them on first deploy and record the result.
- Matchmaking sweepers and reminder timers run in the API process; only one API instance
  should own sweepers (currently fine with a single instance).
