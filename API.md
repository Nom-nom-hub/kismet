# Kismet HTTP API

Base URL (local direct): `http://localhost:4000` · all product routes are under `/api/v1`.
Health routes are outside the version prefix so probes stay stable across API versions.

**Phase 1 status**: health/readiness endpoints, envelope, validation, error handling, CORS,
security headers and rate limiting are implemented and tested. No product routes exist yet.

## Envelopes

Every response is JSON.

```jsonc
// 2xx
{ "data": { /* payload */ }, "meta": { /* optional */ } }

// non-2xx
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid input.",
    "details": [{ "path": "verbose", "message": "…", "code": "invalid_value" }],
    "requestId": "5a72d9e1-3af1-4047-97a8-aae1151bc242"
  }
}
```

Error codes (`@kismet/shared` `ERROR_CODES`): `BAD_REQUEST` 400, `VALIDATION_ERROR` 400,
`UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `CONFLICT` 409,
`PAYLOAD_TOO_LARGE` 413, `UNSUPPORTED_MEDIA_TYPE` 415, `RATE_LIMITED` 429,
`SERVICE_UNAVAILABLE` 503, `INTERNAL_ERROR` 500. 5xx messages are always generic; details are
logged server-side with the request id.

## Common headers

- Request: `x-request-id` (optional; accepted only if `[A-Za-z0-9_-]{8,64}`, otherwise a UUID
  is generated). Echoed on the response and included as `error.requestId`.
- Response: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri
'none'; form-action 'none'; …` (helmet), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`,
  `Permissions-Policy: camera=(self), microphone=(self), display-capture=(self),
fullscreen=(self), geolocation=(), payment=(), usb=(), browsing-topics=()`,
  `Strict-Transport-Security` in production, `x-request-id`. `x-powered-by` is not sent.
- CORS: exact allowlist from `CORS_ORIGINS`, credentials allowed, methods
  `GET, POST, PUT, PATCH, DELETE, OPTIONS`, allowed headers `content-type, x-request-id`.
- Limits: body ≤ 256 KB; global rate limit `RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW` (default
  300 / minute, in-memory per API process in Phase 1). 429 responses use the error envelope
  with code `RATE_LIMITED`.

## Endpoints (implemented)

### `GET /healthz` — liveness

No dependencies. `200`:

```json
{
  "data": {
    "status": "ok",
    "service": "kismet-api",
    "version": "0.1.0",
    "environment": "development",
    "uptimeSeconds": 42
  }
}
```

### `GET /readyz` — readiness

Checks PostgreSQL (`select 1`, 3 s timeout) and Redis (`PING`, 2 s timeout) if configured.

- `200`:

```json
{
  "data": {
    "status": "ok",
    "service": "kismet-api",
    "version": "0.1.0",
    "environment": "development",
    "uptimeSeconds": 42,
    "checks": {
      "database": { "status": "ok", "latencyMs": 10 },
      "redis": { "status": "skipped", "message": "REDIS_URL is not configured" }
    }
  }
}
```

- `503` (database fail or configured Redis fail) — error envelope with
  `code: "SERVICE_UNAVAILABLE"`, `message: "Service is not ready."`, `details.checks` carrying
  per-check `status` (`ok`/`fail`/`skipped`), `latencyMs`, `message`.

### `GET /api/v1/health` — public health document

Query (validated with `healthQuerySchema`): `verbose` = `"true"` | `"false"` (default false).

- `200` without `verbose`: `{ status, service, version, environment, timestamp, uptimeSeconds }`
- `200` with `verbose=true`: adds `checks` (same structure as `/readyz`); `status` becomes
  `"degraded"` if a check fails.
- `400` `VALIDATION_ERROR` for any other `verbose` value, e.g. `?verbose=maybe`.

## Error examples

```jsonc
// 404 unknown route
{ "error": { "code": "NOT_FOUND", "message": "Route GET /api/v1/nope was not found.", "requestId": "…" } }

// 400 validation
{ "error": { "code": "VALIDATION_ERROR", "message": "The request contains invalid input.",
  "details": [{ "path": "verbose", "message": "Invalid option: expected one of \"true\"|\"false\"", "code": "invalid_value" }],
  "requestId": "…" } }

// 429 rate limited
{ "error": { "code": "RATE_LIMITED", "message": "Too many requests. Try again in 1 minute.", "requestId": "…" } }
```

## Planned route map (by phase — none implemented yet)

| Phase         | Routes                                                                                                                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 Auth        | `POST /api/v1/auth/register`, `/login`, `/logout`, `/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `/change-password`, `/sessions` (GET/DELETE), `/passkeys/*`, `GET/PATCH /api/v1/me`, `/me/preferences`, `/me/export`, `DELETE /me` |
| 2 Profiles    | `GET /api/v1/users/:username`, `PATCH /api/v1/me/profile`, `GET /api/v1/me/interests`, `PUT /api/v1/me/interests`                                                                                                                                                     |
| 3 WebRTC      | `GET /api/v1/rtc/ice-servers` (STUN/TURN config + time-limited TURN credentials)                                                                                                                                                                                      |
| 4 Matchmaking | `POST /api/v1/matchmaking/queue` (join), `DELETE /api/v1/matchmaking/queue` (leave), `POST /api/v1/matchmaking/:matchId/skip` (or Socket.IO events only)                                                                                                              |
| 5 Social      | `GET/POST /api/v1/friends/*`, `GET/POST /api/v1/conversations/*/messages`, `GET /api/v1/discovery/*`, `GET /api/v1/notifications`, `POST /api/v1/notifications/read`                                                                                                  |
| 6 Rooms       | `GET/POST /api/v1/rooms`, `GET/PATCH /api/v1/rooms/:id`, `POST /api/v1/rooms/:id/join`, `/invite`, `/members`, `/bans`, `POST /api/v1/rooms/:id/token` (SFU token), `GET/POST /api/v1/communities/*`, `GET/POST /api/v1/events/*`                                     |
| 7 Safety      | `POST /api/v1/reports`, `POST /api/v1/blocks`, `DELETE /api/v1/blocks/:userId`, `POST /api/v1/appeals`                                                                                                                                                                |
| 8 Admin       | `POST /api/v1/admin/auth/login`, `GET /api/v1/admin/reports`, `/cases`, `/users`, `/audit-logs`, `/health` (admin-authenticated, RBAC)                                                                                                                                |

Contracts will be documented here as they are built; request/response schemas live in
`@kismet/validation`.

## Versioning

`/api/v1` is the only version. Breaking changes require `/api/v2` or an explicit deprecation
window documented in this file and `CHANGELOG.md`.
