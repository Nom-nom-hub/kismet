# Kismet HTTP API

Base URL (local direct): `http://localhost:4000` · all product routes are under `/api/v1`.
Health routes are outside the version prefix so probes stay stable across API versions.

**Phase 3 status**: Phase 2 identity, sessions, profiles, privacy, avatar upload, data export
and account deletion remain implemented and tested. Phase 3 adds `GET /api/v1/rtc/ice-servers`
and the 1:1 call signaling events on the Socket.IO connection (see
[WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md)). There are no HTTP endpoints for call signaling.
Passkeys (`/passkeys/*`) are **planned**, not implemented.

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
`UNAUTHENTICATED` 401, `FORBIDDEN` 403, `EMAIL_NOT_VERIFIED` 403, `ACCOUNT_SUSPENDED` 403,
`ACCOUNT_BANNED` 403, `CSRF_FAILED` 403, `ORIGIN_NOT_ALLOWED` 403, `NOT_FOUND` 404,
`CONFLICT` 409, `INVALID_TOKEN` 400, `TOKEN_EXPIRED` 400, `PAYLOAD_TOO_LARGE` 413,
`UNSUPPORTED_MEDIA_TYPE` 415, `RATE_LIMITED` 429, `SERVICE_UNAVAILABLE` 503,
`INTERNAL_ERROR` 500. 5xx messages are always generic; details are logged server-side with
the request id.

## Common headers, cookies and request rules

- Request: `x-request-id` (optional; accepted only if `[A-Za-z0-9_-]{8,64}`, otherwise a UUID
  is generated). Echoed on the response and included as `error.requestId`.
- Response: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri
'none'; form-action 'none'; …` (helmet), `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-site`,
  `Permissions-Policy: camera=(self), microphone=(self), display-capture=(self),
fullscreen=(self), geolocation=(), payment=(), usb=(), browsing-topics=()`,
  `Strict-Transport-Security` in production, `x-request-id`. `x-powered-by` is not sent.
- CORS: exact allowlist from `CORS_ORIGINS`, credentials allowed, methods
  `GET, POST, PUT, PATCH, DELETE, OPTIONS`, allowed headers
  `content-type, x-request-id, x-csrf-token`.
- Limits: JSON body ≤ 256 KB; avatar upload ≤ 2 MB (`UPLOAD_DIR` local disk); global rate
  limit `RATE_LIMIT_MAX` per `RATE_LIMIT_WINDOW` (default 300 / minute); auth routes have
  their own limit `AUTH_RATE_LIMIT_MAX` per `AUTH_RATE_LIMIT_WINDOW` (default 10 / 15
  minutes). 429 responses use the error envelope with code `RATE_LIMITED`.
- **Origin check**: every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) under
  `/api/v1` must send an `Origin` header that is in `CORS_ORIGINS`; otherwise `403
ORIGIN_NOT_ALLOWED`.
- **Sessions**: `POST /auth/login` sets two cookies. `kismet_session` is `HttpOnly`,
  `SameSite=Lax`, `Secure` in production, `Path=/`, with the session lifetime. `kismet_csrf`
  is readable by JavaScript (double-submit token), same lifetime.
- **CSRF**: authenticated state-changing routes (`POST /auth/logout`, `POST
/auth/change-password`, `PATCH /me/*`, `POST/DELETE /me/avatar`, `DELETE
/me/sessions/:id`, `POST /me/sessions/revoke-all`, `DELETE /me`) require the
  `x-csrf-token` header to equal the `kismet_csrf` cookie; otherwise `403 CSRF_FAILED`.
  `GET /auth/csrf` re-issues the cookie and returns `{ csrfToken }`.

## Health endpoints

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

- `200`: `{ status, service, version, environment, uptimeSeconds, checks: { database, redis } }`.
- `503` (database fail or configured Redis fail) — error envelope with
  `code: "SERVICE_UNAVAILABLE"`, `message: "Service is not ready."`, `details.checks`.

### `GET /api/v1/health` — public health document

Query: `verbose` = `"true"` | `"false"` (default false). `200` returns `{ status, service,
version, environment, timestamp, uptimeSeconds }`; `verbose=true` adds `checks` and sets
`status: "degraded"` if a check fails. `400 VALIDATION_ERROR` for other values.

## Auth endpoints

| Method & path                    | Auth           | Body / notes                                                                                                                                                                                                                                                                                                                                                                                               | Success                                                |
| -------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `POST /auth/register`            | origin         | `{ email, password, username, displayName, dateOfBirth: "YYYY-MM-DD", acceptTerms: true, acceptAgePolicy: true }`. Adult-only (18+) gate; consent versions recorded (`2026-01`). **Duplicate email returns the same `201` shape, creates nothing, and emails the existing owner instead** (no enumeration). Duplicate username → `409 CONFLICT`. Weak/common/identifier password → `400 VALIDATION_ERROR`. | `201 { status: "verification_sent", email, devLink? }` |
| `POST /auth/verify-email`        | origin         | `{ token }` from the email link. Single use, 24 h.                                                                                                                                                                                                                                                                                                                                                         | `200 { verified: true, username }`                     |
| `POST /auth/resend-verification` | origin         | `{ email }`. Always `202`; creates a new token only for an existing unverified account.                                                                                                                                                                                                                                                                                                                    | `202 { status: "verification_sent", email, devLink? }` |
| `POST /auth/login`               | origin         | `{ email, password }`. Unknown email and wrong password both return `401 UNAUTHENTICATED` "Email or password is incorrect." (dummy Argon2id verify equalises timing). Suspended/deactivated or active `suspension` restriction → `403 ACCOUNT_SUSPENDED`; active `ban` → `403 ACCOUNT_BANNED`; unverified email → `403 EMAIL_NOT_VERIFIED`. Each login creates a new session token and sets cookies.       | `200 { user, csrfToken }` + `Set-Cookie`               |
| `POST /auth/logout`              | session + CSRF | Revokes the current session.                                                                                                                                                                                                                                                                                                                                                                               | `200 { loggedOut: true }` + cookies cleared            |
| `POST /auth/forgot-password`     | origin         | `{ email }`. Always `202` with the same shape (no enumeration); creates a 60-minute single-use token for an existing active account and invalidates older unused tokens.                                                                                                                                                                                                                                   | `202 { status: "verification_sent", email, devLink? }` |
| `POST /auth/reset-password`      | origin         | `{ token, password }`. Marks the token used, updates the password, marks email verified if it was not, and revokes **all** sessions.                                                                                                                                                                                                                                                                       | `200 { reset: true }`                                  |
| `POST /auth/change-password`     | session + CSRF | `{ currentPassword, newPassword }`. Policy-checked; revokes all **other** sessions; current session stays valid.                                                                                                                                                                                                                                                                                           | `200 { changed: true }`                                |
| `GET /auth/csrf`                 | session        | Re-issues the readable CSRF cookie for the current session.                                                                                                                                                                                                                                                                                                                                                | `200 { csrfToken }`                                    |

`devLink` appears **only** outside production when `EMAIL_TRANSPORT=console`: email delivery is
not configured, so the API returns the real link and says so. With SMTP configured the link is
only in the email and `devLink` is absent.

`user` (SessionUser): `{ id, email, username, role, status, emailVerified, dateOfBirth,
ageAssuranceStatus, createdAt, termsVersion, agePolicyVersion }`.

## Account ("me") endpoints

All require a session cookie; mutations also require CSRF.

| Method & path                  | Body / notes                                                                                                                                                                                                                                                                                                                                                                | Success                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /me`                      | The signed-in member's account, profile and preferences.                                                                                                                                                                                                                                                                                                                    | `200 MeResponse = { user, profile, preferences, onboardingComplete }`                           |
| `PATCH /me/profile`            | Any subset of `{ displayName, bio, countryCode (2 letters or null), city, timezone, socialLinks: [{ label, url }] (≤5, http/https), languages: string[] (≤8 codes like "en"), interests: uuid[] (≤12 seeded interests) }`. Unknown interest ids → `400 VALIDATION_ERROR`. Onboarding completes once display name, ≥1 interest and ≥1 language exist (`profileCompletedAt`). | `200 MeResponse`                                                                                |
| `PATCH /me/privacy`            | Any subset of `{ visibility: public\|members\|friends\|private, discoverable, showOnlineStatus, dmPolicy: everyone\|friends\|nobody, friendRequestPolicy, roomInvitePolicy: everyone\|mutual_friends\|nobody, allowDiscovery }`.                                                                                                                                            | `200 MeResponse`                                                                                |
| `POST /me/avatar`              | `multipart/form-data`, field `avatar`. JPEG/PNG/WebP/GIF/AVIF, ≤2 MB, 64–4096 px per side. Re-encoded to 512×512 WebP; old file deleted. `415` wrong type, `413` too large, `400` unreadable/too small.                                                                                                                                                                     | `200 MeResponse` (new `profile.avatarUrl`)                                                      |
| `DELETE /me/avatar`            | Removes the avatar file and clears `avatarUrl`.                                                                                                                                                                                                                                                                                                                             | `200 MeResponse`                                                                                |
| `GET /me/sessions`             | Active (not revoked, not expired) sessions, newest activity first.                                                                                                                                                                                                                                                                                                          | `200 { sessions: [{ id, current, userAgent, deviceLabel, createdAt, lastSeenAt, expiresAt }] }` |
| `DELETE /me/sessions/:id`      | Revokes one of your own sessions. `404 NOT_FOUND` otherwise.                                                                                                                                                                                                                                                                                                                | `200 { revoked: true }`                                                                         |
| `POST /me/sessions/revoke-all` | Revokes every session except the current one.                                                                                                                                                                                                                                                                                                                               | `200 { revoked: number }`                                                                       |
| `GET /me/export`               | JSON copy of your own data: user, profile, preferences, sessions (metadata), restrictions, last 200 audit entries. Never includes password hash or token hashes.                                                                                                                                                                                                            | `200 AccountExport`                                                                             |
| `DELETE /me`                   | `{ password, confirm: "DELETE" }`. Wrong password/confirm → `400 VALIDATION_ERROR`. Soft-deletes: status `deleted`, `deletedAt` set, email → `deleted+<id>@deleted.kismet.local`, username → `deleted_<id>`, password cleared, profile anonymised, interests/languages/tokens removed, all sessions revoked, avatar file deleted.                                           | `200 { deleted: true }` + cookies cleared                                                       |

`OwnProfile`: `{ displayName, bio, avatarUrl, countryCode, city, timezone, socialLinks,
visibility, discoverable, showOnlineStatus, profileCompletedAt, languages, interests }`.
`OwnPreferences`: `{ theme, locale, dmPolicy, friendRequestPolicy, roomInvitePolicy,
allowDiscovery, notify* }`.

## Public profile and files

### `GET /interests`

Public, no session. Returns the seeded interest catalogue:
`200 { interests: [{ id, slug, name, description, category }] }`.

### `GET /profiles/:username`

Public with optional session. Visibility rules:

- `public` — anyone, including guests.
- `members` (default) — signed-in members only.
- `friends` — only accepted friends and the owner.
- `private` — only the owner.

A block in either direction hides the profile. Anything not visible returns
`404 NOT_FOUND` ("Profile not found.") so existence is not leaked. Response (`PublicProfile`):
`{ username, displayName, bio, avatarUrl, countryCode, city, socialLinks, languages,
interests, memberSince, onlineStatus, visibility }`. `onlineStatus` is `"online"`/`"offline"`
only when `showOnlineStatus` is on and the viewer is signed in (or the owner); otherwise
`null`. **Never returned**: email, date of birth, preferences, role, account status, IP
hashes, token data.

### `GET /files/avatars/:filename`

Serves a stored avatar as `image/webp` with `Cache-Control: public, max-age=31536000,
immutable`. Invalid or missing filenames → `404 NOT_FOUND`.

### `GET /dev/inbox`

Exists **only** when `NODE_ENV !== "production"` and `EMAIL_TRANSPORT=console`; otherwise
`404`. Returns `{ transport: "console", delivered: false, messages: [{ id, to, subject, text,
createdAt }] }` (last 50 captured messages). `delivered` is always `false` for this transport.

## Error examples

```jsonc
// 404 unknown route
{ "error": { "code": "NOT_FOUND", "message": "Route GET /api/v1/nope was not found.", "requestId": "…" } }

// 400 validation
{ "error": { "code": "VALIDATION_ERROR", "message": "The request contains invalid input.",
  "details": [{ "path": "dateOfBirth", "message": "Kismet is for adults only. You must be at least 18 years old.", "code": "custom" }],
  "requestId": "…" } }

// 403 CSRF
{ "error": { "code": "CSRF_FAILED", "message": "Your security token is missing or invalid. Refresh the page and try again.", "requestId": "…" } }

// 429 rate limited
{ "error": { "code": "RATE_LIMITED", "message": "Too many requests. Try again in 1 minute.", "requestId": "…" } }
```

## RTC ICE configuration (Phase 3)

`GET /api/v1/rtc/ice-servers` — session-cookie authenticated (`UNAUTHENTICATED` without a
valid session). No CSRF header is needed for GET. Response headers include
`Cache-Control: no-store`. The endpoint is rate limited by the global API limit.

```jsonc
// 200
{
  "data": {
    "iceServers": [
      { "urls": ["stun:stun.example.org:3478"] },
      {
        "urls": ["turn:turn.example.org:3478?transport=udp"],
        "username": "1766000000:u3f9a1c2b7d4e",
        "credential": "base64-hmac-sha1",
      },
    ],
    "iceTransportPolicy": "relay", // 'relay' (default) or 'all'
    "ttlSeconds": 3600,
  },
}
```

- TURN entries are omitted when `TURN_URLS` is empty (local stack without TURN).
- TURN credentials are short-lived REST-style HMAC credentials. The username label is
  `u` plus the first 12 hex characters of `sha256(userId)`, never the raw user id. The static
  secret never leaves the server.
- `iceTransportPolicy` mirrors `ICE_TRANSPORT_POLICY`. The default is `relay`; operators opt
  down with `ICE_TRANSPORT_POLICY=all`. See [WEBRTC.md](WEBRTC.md) and
  [ADR-0012](docs/adr/0012-call-signaling-and-webrtc.md).

## Matchmaking (Phase 4)

Matchmaking is realtime-only: there are **no REST routes** for queueing, leaving, skipping or
status. Clients use the authenticated Socket.IO connection from Phase 3 with the
`matchmaking:*` events documented in [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md). This keeps
one source of truth for queue state and lets the engine run without the web frontend. The
frontend calls `GET /api/v1/me` (profile interests and languages for filters) and
`GET /api/v1/rtc/ice-servers` (call configuration), then uses WebSocket events only.

Error codes returned in matchmaking acks use the shared envelope codes:
`VALIDATION_ERROR` (bad filters), `FORBIDDEN` (banned, suspended or matchmaking-restricted),
`CONFLICT` (already queued, already matched, busy), `NOT_FOUND` (no longer waiting/active
match), `RATE_LIMITED` (event rate or daily skip limit), `UNAUTHENTICATED` (session ended),
`INTERNAL_ERROR`.

## Planned route map (by phase)

| Phase         | Routes                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 Passkeys    | `POST /api/v1/auth/passkeys/register/options`, `/register/verify`, `/login/options`, `/login/verify` (WebAuthn; schema table `webauthn_credentials` exists — **not implemented, Planned**)                                        |
| 4 Matchmaking | **Implemented via Socket.IO events only** (`matchmaking:*`; no REST routes) — see [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md) and [docs/MATCHMAKING.md](docs/MATCHMAKING.md)                                                       |
| 5 Social      | `GET/POST /api/v1/friends/*`, `GET/POST /api/v1/conversations/*/messages`, `GET /api/v1/discovery/*`, `GET /api/v1/notifications`, `POST /api/v1/notifications/read`                                                              |
| 6 Rooms       | `GET/POST /api/v1/rooms`, `GET/PATCH /api/v1/rooms/:id`, `POST /api/v1/rooms/:id/join`, `/invite`, `/members`, `/bans`, `POST /api/v1/rooms/:id/token` (SFU token), `GET/POST /api/v1/communities/*`, `GET/POST /api/v1/events/*` |
| 7 Safety      | `POST /api/v1/reports`, `POST /api/v1/blocks`, `DELETE /api/v1/blocks/:userId`, `POST /api/v1/appeals`                                                                                                                            |
| 8 Admin       | `POST /api/v1/admin/auth/login`, `GET /api/v1/admin/reports`, `/cases`, `/users`, `/audit-logs`, `/health` (admin-authenticated, RBAC)                                                                                            |

Request/response schemas live in `@kismet/validation` and shared DTO types in `@kismet/shared`.

## Versioning

`/api/v1` is the only version. Breaking changes require `/api/v2` or an explicit deprecation
window documented in this file and `CHANGELOG.md`.
