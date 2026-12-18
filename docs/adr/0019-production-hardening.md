# ADR-0019: Production hardening approach (Phase 10)

Status: accepted (2026-12-18).

## Context

Before Phase 10 the product was functionally complete through Phase 9, but production
readiness gaps remained: login throttling was per-IP only, rate limits were process-local,
request logs and headers were not hardened at the web edge, there was no metrics/error
tracking hook, no retention cleanup job, no production Compose/TLS topology, no tested
backup/restore procedure, no load baseline, and accessibility lacked a skip link and an
automated check. The build sandbox has Node, embedded PostgreSQL and Playwright (Chromium is
only runnable on CI), but no Docker, k6, pg_dump or Redis server.

## Decisions

1. **Login backoff in PostgreSQL, not Redis.** Add a `login_attempts` table keyed by
   SHA-256(lowercased email) with failed count and `locked_until`. Successful login clears
   the row; locks return HTTP 429 `RATE_LIMITED` with `retryAfterSeconds`. This works even
   when Redis is unavailable and survives API restarts. Trade-off: one extra DB round trip on
   login; acceptable because Argon2id dominates login cost. Migration `0009` is additive and
   forward-only; older builds ignore the table.
2. **Redis rate-limit store with memory fallback.** Pass the existing ioredis client to
   `@fastify/rate-limit` so limits are shared across replicas; local development and tests
   without Redis keep working. Matchmaking queue coordination and the Socket.IO Redis adapter
   were already wired.
3. **Safe log serializers.** Request/response logging emits only method, path without query,
   host and status. Never log raw IPs (keyed HMAC only), cookies, authorization headers or
   query strings. Error webhook strips query strings and sends no member data.
4. **Metrics without new dependencies.** Implement a small Prometheus text registry
   (`apps/api/src/metrics.ts`) rather than adding a client library: HTTP request counter,
   duration histogram, 5xx counter, WS connections gauge, matchmaking queue depth, active rooms
   and uptime. `/metrics` is internal-only in the proxy; optional bearer token uses a
   timing-safe compare. Trade-off: minimal metric set; extend as needed.
5. **Optional error-tracking webhook.** `ERROR_TRACKING_WEBHOOK_URL` posts JSON for unhandled
   5xx with timeout and no PII; failures are logged and never affect responses. Avoids
   hard-coding a vendor.
6. **Logical backup/restore in TypeScript, no pg_dump dependency.** Backups are gzip JSONL
   archives inside a repeatable-read transaction; restore applies migrations, loads inside one
   transaction with `session_replication_role=replica`, resets sequences and verifies row
   counts. Tested end-to-end with embedded PostgreSQL (`scripts/verify-backup-restore.ts`).
   Trade-off: requires elevated DB role for restore; document using managed PITR otherwise.
7. **CSP/TLS at the Caddy edge.** Headers are set on the web/admin/prod proxies, with HSTS
   only in `Caddyfile.prod`. CSP forbids inline scripts/objects/frames but allows inline
   styles because React writes style attributes. Production Compose adds a one-shot migrate
   service, health checks, read-only API container, graceful shutdown and persistent volumes.
8. **E2E load harness in Node.** A real in-process harness (HTTP + Socket.IO + embedded PG)
   avoids unavailable k6/Docker and runs anywhere Node runs; results are documented as a
   single-node baseline with explicit limits.
9. **Accessibility fixes.** Skip link (first tab stop), `main` landmarks across layouts,
   focus-visible outlines and reduced-motion already existed; add a Playwright a11y flow and a
   documented browser matrix. UI copy stale "Phase 1/2" labels were corrected.

## Consequences

- New env vars are documented in `.env.example` and `.env.production.example`; config
  validation enforces bounds.
- Production deployment still requires external DNS/TLS, SMTP, TURN, optional LiveKit,
  metrics/error collector and possibly an age-assurance provider.
- Docker/Compose/Caddy configs remain unexecuted in the sandbox; the honest status is tracked
  in `SECURITY.md`, `DEPLOYMENT.md` and `PROJECT_STATUS.md`.
