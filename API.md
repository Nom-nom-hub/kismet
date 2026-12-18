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

| Phase         | Routes                                                                                                                                                                                                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 Passkeys    | `POST /api/v1/auth/passkeys/register/options`, `/register/verify`, `/login/options`, `/login/verify` (WebAuthn; schema table `webauthn_credentials` exists — **not implemented, Planned**)                                                          |
| 4 Matchmaking | **Implemented via Socket.IO events only** (`matchmaking:*`; no REST routes) — see [WEBSOCKET_EVENTS.md](WEBSOCKET_EVENTS.md) and [docs/MATCHMAKING.md](docs/MATCHMAKING.md)                                                                         |
| 5 Social      | **Implemented**: `/api/v1/friends/*`, `/api/v1/blocks`, `/api/v1/conversations/*`, `/api/v1/messages/*`, `/api/v1/discover/*`, `/api/v1/recently-met`, `/api/v1/notifications/*`, `PATCH /api/v1/me/notifications` (see Social layer section above) |
| 6 Rooms       | `GET/POST /api/v1/rooms`, `GET/PATCH /api/v1/rooms/:id`, `POST /api/v1/rooms/:id/join`, `/invite`, `/members`, `/bans`, `POST /api/v1/rooms/:id/token` (SFU token), `GET/POST /api/v1/communities/*`, `GET/POST /api/v1/events/*`                   |
| 7 Safety      | `POST /api/v1/reports`, `POST /api/v1/blocks`, `DELETE /api/v1/blocks/:userId`, `POST /api/v1/appeals`                                                                                                                                              |
| 8 Admin       | **Implemented**: `/api/v1/admin/*` (admin-cookie auth + RBAC) — auth, cases, appeals, users, rooms, events, metrics and audit logs (see Phase 8 section below)                                                                                      |

Request/response schemas live in `@kismet/validation` and shared DTO types in `@kismet/shared`.

## Versioning

`/api/v1` is the only version. Breaking changes require `/api/v2` or an explicit deprecation
window documented in this file and `CHANGELOG.md`.

## Social layer (Phase 5)

All routes below require a signed-in member session (`kismet_session` cookie). State-changing
requests also require the `kismet_csrf` double-submit header and an allowed `Origin`. List
queries use cursor pagination (`limit`, `cursor`) and include `nextCursor` when more rows
exist. Errors use the shared envelope. Blocked pairs get `404` on profile, friend-request and
discovery surfaces, and `403` on messaging/invite actions.

### Friends, blocks and suggestions

| Method   | Path                                   | Notes                                                                                                                        |
| -------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/friends`                      | `{ friends, incoming, outgoing, onlineCount }`; presence from `last_active_at` when `show_online_status` is on               |
| `POST`   | `/api/v1/friends/requests`             | Body `{ username }`; enforces target `friendRequestPolicy` (`everyone`, `mutual_friends`, `nobody`) and blocks               |
| `POST`   | `/api/v1/friends/requests/:id/accept`  | Addressee only; creates a `friend_accepted` notification                                                                     |
| `POST`   | `/api/v1/friends/requests/:id/decline` | Addressee only                                                                                                               |
| `DELETE` | `/api/v1/friends/requests/:id`         | Requester cancels a pending request                                                                                          |
| `DELETE` | `/api/v1/friends/:userId`              | Remove an accepted friendship                                                                                                |
| `GET`    | `/api/v1/friends/suggestions`          | Shared interests, language, country/timezone and recently met; respects discoverability, visibility, blocks and restrictions |
| `GET`    | `/api/v1/friends/status/:userId`       | `{ status, blocked, isFriend, pendingRequestId }`                                                                            |
| `GET`    | `/api/v1/friends/:userId/mutual`       | Mutual friends where visibility allows (private profiles omitted)                                                            |
| `GET`    | `/api/v1/blocks`                       | Caller's block list                                                                                                          |
| `POST`   | `/api/v1/blocks`                       | Body `{ userId, reason? }`; removes existing friendship rows both ways                                                       |
| `DELETE` | `/api/v1/blocks/:userId`               | Unblock                                                                                                                      |

Blocks are one-directional rows enforced both ways for contact: requests, messages,
discovery, suggestions, profiles, invites and matchmaking treat either direction as blocked.

### Direct messages

| Method   | Path                                    | Notes                                                                                                                                            |
| -------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/v1/conversations`                 | Cursor list with peer summary, last message preview, unread count, mute state                                                                    |
| `POST`   | `/api/v1/conversations`                 | Body `{ username }`; one direct conversation per pair (`direct_key`); enforces blocks, restrictions and recipient `dmPolicy` (default `friends`) |
| `GET`    | `/api/v1/conversations/:id`             | Participant only, otherwise `403`                                                                                                                |
| `GET`    | `/api/v1/conversations/:id/messages`    | Cursor pagination, oldest-to-newest page, reactions, `readByPeer`; soft-deleted messages return `deleted: true` and `body: ""`                   |
| `POST`   | `/api/v1/conversations/:id/messages`    | Body `{ body, clientId? }`; normalized, max 2000 code points, per-user send rate limit, returns message with echoed `clientId`                   |
| `POST`   | `/api/v1/conversations/:id/read`        | Body `{ messageId? }`; advances caller's `last_read_at` and emits `message:read`                                                                 |
| `POST`   | `/api/v1/conversations/:id/block`       | Blocks the peer and stops further messages                                                                                                       |
| `POST`   | `/api/v1/messages/:id/reactions`        | Body `{ emoji }`; idempotent add                                                                                                                 |
| `DELETE` | `/api/v1/messages/:id/reactions/:emoji` | Remove caller's reaction                                                                                                                         |
| `DELETE` | `/api/v1/messages/:id`                  | Sender only; soft delete (`deleted_at`, body replaced with `[deleted]`)                                                                          |
| `POST`   | `/api/v1/messages/:id/report`           | Body `{ category, description? }`; stores a `reports` row with `context_type = message` (content is not logged)                                  |

### Discovery

| Method | Path                      | Notes                                                                                                                                                                                                                                                                                                                     |
| ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/discover/people` | Query `q`, `interest` (slug), `language`, `country` (2-letter), `timezone`, `online=true`, `limit`, `cursor`; excludes self, non-discoverable members, `allowDiscovery=false`, private profiles, blocks and restricted accounts; returns only public/member-safe fields (never email, links, city, DOB or exact location) |
| `GET`  | `/api/v1/discover/meta`   | Interest categories, trending interests with real member counts, and honest discoverable/online totals                                                                                                                                                                                                                    |

### Recently met

| Method   | Path                                  | Notes                                                                                                            |
| -------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/recently-met`                | Entries recorded when a matchmaking call is accepted; hides peers with `showRecentlyMet=false` and blocked pairs |
| `DELETE` | `/api/v1/recently-met`                | Clear caller's entries only                                                                                      |
| `DELETE` | `/api/v1/recently-met/:userId`        | Remove one caller-side entry                                                                                     |
| `POST`   | `/api/v1/recently-met/:userId/invite` | Sends a `matchmaking_reconnect` notification (respects blocks and `notifyReconnects`, deduplicated while unread) |

### Notifications

| Method  | Path                                 | Notes                                                                                                                                                                                                |
| ------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/notifications`              | Cursor history with `unreadCount`; `data` carries ids only (never message bodies)                                                                                                                    |
| `GET`   | `/api/v1/notifications/unread-count` | `{ count }`                                                                                                                                                                                          |
| `POST`  | `/api/v1/notifications/:id/read`     | Owner only                                                                                                                                                                                           |
| `POST`  | `/api/v1/notifications/read-all`     | Marks all unread as read                                                                                                                                                                             |
| `PATCH` | `/api/v1/me/notifications`           | Categories: `notifyFriendRequests`, `notifyMessages`, `notifyReconnects`, `notifySecurity`, `notifyModeration`, `notifyRoomInvites`, `notifyEventReminders`; enforced when a notification is created |

Notification types created today: `friend_request`, `friend_accepted`, `message` (one unread
notice per conversation, coalesced), `matchmaking_reconnect`, and `security` (password change,
password reset, all sessions revoked). Browser push is not built; only in-app history and
Socket.IO live push are active.

## Phase 6 — Rooms, events and invites

All routes below require a normal authenticated member session and CSRF rules for mutations
(`POST`/`PATCH`/`DELETE`). Responses use the standard `{ data }` envelope. Room visibility and
membership are enforced server-side; private and invite-only rooms return `404` to
non-members. See [ROOMS.md](docs/ROOMS.md) and [GROUP_VIDEO.md](docs/GROUP_VIDEO.md).

### Rooms

| Method   | Path                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/rooms`                                      | Discovery of active public rooms (`q`, `category`, `tag`, `language`, `limit`, `cursor`); returns `{ items, nextCursor, categories, upcomingEvents }`; excludes private/invite-only/ended rooms and rooms whose host blocked the caller                                                                                                                                |
| `POST`   | `/api/v1/rooms`                                      | Create a room: `name` (3–60), `description?`, `category?`, `tags?`, `interests?`, `language?` (2-letter), `visibility` (`public`/`private`/`invite_only`), `joinPolicy` (`open`/`approval`/`invite_only`), `capacity?` (2–100, default 12), `isTemporary?`, `expiresAt?` (required and future for temporary), `scheduledStartAt?`; creator becomes `host`; returns 201 |
| `GET`    | `/api/v1/rooms/:id`                                  | Room detail including `members` with roles, `myRole`, `groupVideo: { configured, url }`, `upcomingEvents`, `inviteCount`, `pendingRequestCount` for privileged members; `404` for non-members of private/invite-only rooms or blocked pairs                                                                                                                            |
| `PATCH`  | `/api/v1/rooms/:id`                                  | Host/co-host: edit name, description, category, tags, interests, language, capacity, visibility/joinPolicy, `isTemporary`/`expiresAt`, scheduled start; `joinPolicy` must be valid for the visibility                                                                                                                                                                  |
| `DELETE` | `/api/v1/rooms/:id`                                  | Host only: cancel scheduled events, delete room (cascades memberships, invites, bans, join requests, room chat), publish `room:closed` reason `deleted`, best-effort delete LiveKit room; 204                                                                                                                                                                          |
| `POST`   | `/api/v1/rooms/:id/join`                             | Open rooms: joins immediately (`joined`); approval rooms: creates pending request (`pending`, 409 if the room is full or locked); rejects blocked, restricted, banned, existing members and hosts                                                                                                                                                                      |
| `POST`   | `/api/v1/rooms/:id/leave`                            | Members leave; host cannot leave (409/closed instead)                                                                                                                                                                                                                                                                                                                  |
| `GET`    | `/api/v1/rooms/:id/join-requests`                    | Host/co-host/moderator: pending join requests                                                                                                                                                                                                                                                                                                                          |
| `POST`   | `/api/v1/rooms/:id/join-requests/:requestId/approve` | Approve pending request (capacity and lock re-checked; creates notification)                                                                                                                                                                                                                                                                                           |
| `POST`   | `/api/v1/rooms/:id/join-requests/:requestId/reject`  | Reject pending request                                                                                                                                                                                                                                                                                                                                                 |
| `POST`   | `/api/v1/rooms/:id/members/:userId/kick`             | Host/co-host/moderator per role rules; body `{ reason? }`; host cannot be kicked; emits `room:member_left`                                                                                                                                                                                                                                                             |
| `POST`   | `/api/v1/rooms/:id/members/:userId/ban`              | Adds room ban (`reason?`, `expiresAt?`), removes membership; host cannot be banned; room-banned users cannot rejoin while the ban is active                                                                                                                                                                                                                            |
| `DELETE` | `/api/v1/rooms/:id/bans/:userId`                     | Unban (privileged members)                                                                                                                                                                                                                                                                                                                                             |
| `PATCH`  | `/api/v1/rooms/:id/members/:userId/role`             | Host only: set `co_host`, `moderator` or `participant`; cannot change the host                                                                                                                                                                                                                                                                                         |
| `GET`    | `/api/v1/rooms/:id/invites`                          | Privileged: invite metadata (`id`, `invitee`, `status`, `expiresAt`, `maxUses`, `useCount`, `revokedAt`, token hash never returned)                                                                                                                                                                                                                                    |
| `POST`   | `/api/v1/rooms/:id/invites`                          | Privileged: create `{ username?, expiresInHours? (1–720, default 72), maxUses? (1–100) }`; without username returns a link token once and the URL `/rooms/join/<token>`; with username requires an accepted friendship and sends a `room_invite` notification; rate limit 20/hour per member                                                                           |
| `DELETE` | `/api/v1/rooms/:id/invites/:inviteId`                | Privileged: revoke an invite (`status = revoked`)                                                                                                                                                                                                                                                                                                                      |
| `GET`    | `/api/v1/rooms/invites`                              | Caller's username invitations (`pending`/`accepted`/`declined`/`revoked`/`expired`)                                                                                                                                                                                                                                                                                    |
| `POST`   | `/api/v1/rooms/invites/:id/accept`                   | Accept a username invitation addressed to the caller                                                                                                                                                                                                                                                                                                                   |
| `POST`   | `/api/v1/rooms/invites/:id/decline`                  | Decline a username invitation addressed to the caller                                                                                                                                                                                                                                                                                                                  |
| `GET`    | `/api/v1/room-invites/:token`                        | Authenticated preview of a link invite: `{ valid, room?, reason? }`; expired → `TOKEN_EXPIRED`, revoked/reused/unknown → `INVALID_TOKEN`                                                                                                                                                                                                                               |
| `POST`   | `/api/v1/room-invites/:token/accept`                 | Accept link invite; checks blocks, ban, capacity, lock, expiry and max uses; increments `use_count`; joins the room                                                                                                                                                                                                                                                    |
| `POST`   | `/api/v1/rooms/:id/livekit-token`                    | Active member only: returns `{ token, url, roomName, identity, expiresAt }`; `503 SERVICE_UNAVAILABLE` "Group video is not configured on this server yet." when LiveKit is not configured; never returns the API secret                                                                                                                                                |
| `POST`   | `/api/v1/rooms/:id/moderation`                       | Privileged: `{ action: "mute_request" \| "remove_participant" \| "lock" \| "unlock" \| "end_room", targetUserId? }`; server applies role rules, updates DB, publishes `room:action`/`room:updated`/`room:closed`, best-effort LiveKit admin action when configured                                                                                                     |
| `GET`    | `/api/v1/rooms/:id/messages`                         | Members only: room chat history (`limit`, `cursor`)                                                                                                                                                                                                                                                                                                                    |
| `POST`   | `/api/v1/rooms/:id/messages`                         | Members only: `{ body, clientId? }`; stored in the room's group conversation; rate-limited (20 / 10 s); emits `room:message:new`; returns 201                                                                                                                                                                                                                          |

### Events

| Method   | Path                        | Notes                                                                                                                                                                                                                                                                                   |
| -------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/events`            | Upcoming/visible events (`roomId?`, `limit`, `cursor`); visibility filtered to public-room public events plus rooms the caller belongs to or hosts                                                                                                                                      |
| `POST`   | `/api/v1/events`            | Create event: `title` (3–100), `description?`, `roomId?` or `createRoom?` (creates a room with the event as host), `startsAt`, `durationMinutes` (15–720), `timezone?`, `capacity?` (2–5000), `visibility` (`public`/`community`/`invite_only`); creator or room moderator; returns 201 |
| `GET`    | `/api/v1/events/:id`        | Event detail with room summary, host, `myRsvp`, RSVP counts, `isLive`, `canJoinRoom`, `reminderSentAt`, cancellation info; non-member/non-visible → 404                                                                                                                                 |
| `PATCH`  | `/api/v1/events/:id`        | Event creator or room host/co-host/moderator: edit fields; cancelled events cannot be edited (409)                                                                                                                                                                                      |
| `POST`   | `/api/v1/events/:id/rsvp`   | Body `{ status: "going" \| "interested" \| "not_going" }`; upsert; capacity enforced for `going` (409 when full); cancelled/ended event → 409                                                                                                                                           |
| `POST`   | `/api/v1/events/:id/cancel` | Event creator or room host/co-host/moderator: sets `status = cancelled`, notifies `going`/`interested` RSVPs with `event_cancelled`, returns updated event                                                                                                                              |
| `DELETE` | `/api/v1/events/:id`        | Event creator or room host: delete event (204)                                                                                                                                                                                                                                          |

### Notifications

New notification types: `room_invite` (username room invite), `event_reminder` (sent
`EVENT_REMINDER_LEAD_MINUTES` before start, default 15), `event_cancelled` (event cancelled),
plus room moderation notices where applicable. They use the existing notification preference
system and are delivered over `notification:new` like earlier phases.

Phase 6 integration tests: `apps/api/src/__tests__/rooms.test.ts` and
`apps/api/src/__tests__/livekit.test.ts`.

## Phase 7 — trust and safety

All endpoints use the shared success/error envelopes, session cookie + CSRF for mutations,
`parseOrThrow` validation and server-side authorization. Moderator endpoints require role
`moderator`, `admin` or `super_admin` (403 otherwise).

| Method  | Path                                       | Notes                                                                                                                                                                                                                                         |
| ------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`   | `/api/v1/me/safety`                        | Own active/expired restrictions (with reason and expiry), appeals, age-assurance overview and recent reports                                                                                                                                  |
| `POST`  | `/api/v1/reports`                          | Create a report and a linked moderation case: `category`, `reportedUserId`, `contextType` (`video_match`/`message`/`profile`/`room`/`event`/`community`/`other`), `contextId`, optional `description`; returns `{ reportId, caseId, status }` |
| `GET`   | `/api/v1/me/age-assurance`                 | Age-assurance status, provider configured/mode/notice, date of birth and recent checks                                                                                                                                                        |
| `POST`  | `/api/v1/me/age-assurance/birthday`        | Self-declared 18+ `dateOfBirth` (`YYYY-MM-DD`); never marks provider verified                                                                                                                                                                 |
| `POST`  | `/api/v1/me/age-assurance/start`           | `{ consent: true }`; unconfigured provider returns `{ configured: false, status: 'unconfigured' }`; test adapter returns `verified` and records a check                                                                                       |
| `GET`   | `/api/v1/appeals/mine`                     | Own appeals with status and decision reason                                                                                                                                                                                                   |
| `POST`  | `/api/v1/appeals`                          | `{ reason (10–2000), restrictionId? }`; allowed for active non-warning restriction or suspended account; one open appeal per restriction                                                                                                      |
| `GET`   | `/api/v1/moderation/cases`                 | Moderator queue (`status?`, `priority?`, `limit?`) with report count, categories and open appeals                                                                                                                                             |
| `GET`   | `/api/v1/moderation/cases/:id`             | Case detail with evidence references, notes, actions, restrictions and appeals                                                                                                                                                                |
| `POST`  | `/api/v1/moderation/cases/:id/assign`      | Assign self or `{ moderatorId }` (must be a moderator)                                                                                                                                                                                        |
| `POST`  | `/api/v1/moderation/cases/:id/notes`       | `{ note }` → moderation action `note`                                                                                                                                                                                                         |
| `PATCH` | `/api/v1/moderation/cases/:id`             | Enforced transition `{ status, resolution? }`; closing requires a resolution; invalid transitions return 409                                                                                                                                  |
| `POST`  | `/api/v1/moderation/cases/:id/enforce`     | `{ type, scopes?, reason, notes?, expiresAt? }`; creates action + restriction (except warning), moves case to `actioned`, notifies subject                                                                                                    |
| `POST`  | `/api/v1/moderation/restrictions/:id/lift` | `{ reason }`; lifts restriction, logs action and audit, notifies subject                                                                                                                                                                      |
| `GET`   | `/api/v1/moderation/appeals`               | Appeal queue (`status?`, `limit?`)                                                                                                                                                                                                            |
| `POST`  | `/api/v1/moderation/appeals/:id/decide`    | `{ decision: 'uphold'                                                                                                                                                                                                                         | 'overturn', reason }`; overturn lifts the linked restriction and restores access |
| `GET`   | `/api/v1/moderation/audit-logs`            | Append-only audit trail (`action?`, `entityType?`, `limit?`) with actor, role, action, entity, metadata and timestamp                                                                                                                         |

Existing endpoints with Phase 7 changes: `POST /api/v1/messages/:id/report` now creates a
moderation case through the trust service. Blocks (`POST/GET /api/v1/blocks`,
`DELETE /api/v1/blocks/:userId`) remain the source of block state and are enforced on call
signaling (`call.invite`/`call.accept`), discovery, DMs, rooms and matchmaking.

Phase 7 integration tests: `apps/api/src/__tests__/safety.test.ts`.

## Phase 8 — admin console API

Separate admin console app (`apps/admin`, served under `/admin/`) and `/api/v1/admin/*` routes.
Admin sessions are independent from member sessions:

- `POST /api/v1/admin/auth/login` sets `kismet_admin_session` (`HttpOnly`, `SameSite=Strict`,
  `Secure` in production) and `kismet_admin_csrf` (readable double-submit token). Session TTL
  and idle timeout come from `ADMIN_SESSION_TTL_HOURS` (default 12) and
  `ADMIN_SESSION_IDLE_TIMEOUT_MINUTES` (default 60). Staff logins for moderator/admin accounts
  are seeded only outside production; production has no default staff credentials.
- Member cookies never authenticate admin routes and admin cookies never authenticate member
  or `/api/v1/moderation/*` routes. Admin mutations also require an allowed `Origin`, the
  admin CSRF cookie matching `x-csrf-token` and the stored CSRF hash, and the route permission.
- Missing/invalid admin session → `401 UNAUTHENTICATED`; missing permission → `403 FORBIDDEN`;
  member account at staff login → `403 FORBIDDEN` (audited as `admin.login_denied`).
- Permissions: `moderation:read/write`, `appeals:read/write`, `users:read`,
  `oversight:read/write`, `audit:read`, `metrics:read`. Moderator has all except
  `oversight:write` and `metrics:read`; admin and super_admin have all. See
  [ADR-0017](docs/adr/0017-admin-roles-and-permissions.md).

| Method  | Path                                  | Permission         | Notes                                                                                                                                                                                                        |
| ------- | ------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST`  | `/api/v1/admin/auth/login`            | origin             | `{ email, password }`; staff/active check; creates admin session, sets admin cookies; audits success/failure/denial                                                                                          |
| `GET`   | `/api/v1/admin/auth/me`               | admin session      | `{ user: { id, email, username, role, permissions, lastActiveAt } }`                                                                                                                                         |
| `POST`  | `/api/v1/admin/auth/logout`           | admin session+CSRF | Revokes the admin session, clears cookies, audits `admin.logout`                                                                                                                                             |
| `GET`   | `/api/v1/admin/cases`                 | `moderation:read`  | Queue filters: `status?`, `priority?`, `category?`, `assigned=any\|me\|unassigned`, `limit?`; includes subject/assigned usernames and open appeal count                                                      |
| `GET`   | `/api/v1/admin/cases/:id`             | `moderation:read`  | Detail with evidence (reporter username), notes, actions (moderator username), restrictions and appeals                                                                                                      |
| `POST`  | `/api/v1/admin/cases/:id/assign`      | `moderation:write` | Assign self or `{ moderatorId }` (must be staff); audits `moderation.case_assigned` with `targetUserId`                                                                                                      |
| `POST`  | `/api/v1/admin/cases/:id/notes`       | `moderation:write` | `{ note }` → moderation action `note`; audits with `targetUserId`                                                                                                                                            |
| `PATCH` | `/api/v1/admin/cases/:id`             | `moderation:write` | Enforced transition `{ status, resolution? }`; closing needs a resolution; invalid → `409`; audits with `targetUserId`                                                                                       |
| `POST`  | `/api/v1/admin/cases/:id/enforce`     | `moderation:write` | `{ type: warning\|feature_restriction\|suspension\|ban, scopes?, reason, notes?, expiresAt? }`; creates action + restriction (not for warning), actioned status, notification, audit                         |
| `POST`  | `/api/v1/admin/restrictions/:id/lift` | `moderation:write` | `{ reason }`; lifts restriction, logs action + audit, notifies member                                                                                                                                        |
| `GET`   | `/api/v1/admin/appeals`               | `appeals:read`     | List (`status?`, `limit?`) with username, case summary and restriction summary                                                                                                                               |
| `GET`   | `/api/v1/admin/appeals/:id`           | `appeals:read`     | `{ appeal, case, subject }` including original evidence, actions and restriction                                                                                                                             |
| `POST`  | `/api/v1/admin/appeals/:id/decide`    | `appeals:write`    | `{ decision: 'uphold'\|'overturn', reason }`; returns `{ appeal, restored: { restrictionLifted, restrictionLiftedAt, accountStatus } }`; audits and notifies                                                 |
| `GET`   | `/api/v1/admin/users`                 | `users:read`       | Search `q`, `role?`, `status?`, `limit?`; returns list items with active restrictions and open cases                                                                                                         |
| `GET`   | `/api/v1/admin/users/:id`             | `users:read`       | Profile, account, active sessions, restriction history, cases as subject, related audit entries                                                                                                              |
| `GET`   | `/api/v1/admin/rooms`                 | `oversight:read`   | Search `q`, `status?`, `limit?`; room list with owner/host and member counts                                                                                                                                 |
| `GET`   | `/api/v1/admin/rooms/:id`             | `oversight:read`   | Room detail with members (role, membership, joined/left timestamps)                                                                                                                                          |
| `POST`  | `/api/v1/admin/rooms/:id/close`       | `oversight:write`  | `{ reason }`; ends/locks room, cancels scheduled events, emits `room:closed`, ends LiveKit room if configured, audits `admin.room_closed`; already closed → `409`                                            |
| `GET`   | `/api/v1/admin/events`                | `oversight:read`   | Search `q`, `status?`, `limit?`; event list with RSVP counts                                                                                                                                                 |
| `GET`   | `/api/v1/admin/events/:id`            | `oversight:read`   | Event detail with RSVPs and cancellation info                                                                                                                                                                |
| `POST`  | `/api/v1/admin/events/:id/cancel`     | `oversight:write`  | `{ reason }`; sets cancelled, notifies going/interested RSVPs, audits `admin.event_cancelled`; already cancelled → `409`                                                                                     |
| `GET`   | `/api/v1/admin/metrics`               | `metrics:read`     | `{ counts, health }`: real database counts (users, sessions, matches, calls, rooms, events, reports, cases, appeals backlog, active restrictions) plus DB/Redis health checks and honest configuration flags |
| `GET`   | `/api/v1/admin/audit-logs`            | `audit:read`       | Read-only; filters `actor`, `target`, `action` (partial match), `entityType`, `from`, `to` (ISO datetimes), `limit`; returns actor username/role and metadata                                                |

Phase 8 integration tests: `apps/api/src/__tests__/admin.test.ts`. The existing
`/api/v1/moderation/*` routes stay on member-cookie auth for Phase 7 compatibility.

## Phase 9 — Advanced product layer

All routes are under `/api/v1`, require a member session, and mutations require the CSRF
header. Request/response shapes are typed in `@kismet/shared/advanced.ts`.

### Circles

| Method       | Path                                                  | Purpose                                                                                                                |
| ------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GET`        | `/circles`                                            | Browse discoverable active circles (`q?`, `interest?`, `mine=true`, `limit?`); blocks hide circles                     |
| `GET`        | `/circles/mine`                                       | Circles you belong to plus pending invitations                                                                         |
| `POST`       | `/circles`                                            | Create a circle `{ name, description?, joinPolicy?: open\|request\|invite, maxMembers?: 3..25, discoverable?, tags? }` |
| `GET`        | `/circles/:id`                                        | Detail: members, linked rooms/events, pending requests for managers; non-discoverable/closed hidden from non-members   |
| `PATCH`      | `/circles/:id`                                        | Update name/description/join policy/size/discoverable/tags (owner or moderator)                                        |
| `POST`       | `/circles/:id/close`                                  | Owner closes the circle (read-only, hidden from non-members)                                                           |
| `POST`       | `/circles/:id/join`                                   | Join (open), request (`{ message? }`), or 403 for invite-only                                                          |
| `DELETE`     | `/circles/:id/requests/mine`                          | Cancel your pending join request                                                                                       |
| `POST`       | `/circles/:id/requests/:requestId/approve` / `reject` | Manager answers a join request                                                                                         |
| `POST`       | `/circles/:id/invitations`                            | Manager invites `{ username }` (blocks enforced)                                                                       |
| `POST`       | `/circle-invitations/:id/accept` / `decline`          | Invitee answers an invitation                                                                                          |
| `POST`       | `/circles/:id/leave`                                  | Member leaves (owner must close instead)                                                                               |
| `DELETE`     | `/circles/:id/members/:userId`                        | Owner/moderator removes a member (owner never removable)                                                               |
| `PATCH`      | `/circles/:id/members/:userId`                        | Owner sets role `{ role: moderator\|member }`                                                                          |
| `POST`       | `/circles/:id/links`                                  | Manager links `{ roomId }` they own/host or `{ eventId }` they created                                                 |
| `GET`/`POST` | `/circles/:id/posts`                                  | Member-only feed; create `{ body }`                                                                                    |
| `DELETE`     | `/circles/:id/posts/:postId`                          | Author or manager soft-deletes a post                                                                                  |
| `POST`       | `/circles/:id/posts/:postId/replies`                  | Member replies `{ body }`                                                                                              |

### Interest discovery

| Method | Path                         | Purpose                                                                     |
| ------ | ---------------------------- | --------------------------------------------------------------------------- |
| `GET`  | `/discovery/interests`       | Browse/search active interests with member and room counts (`q?`, `limit?`) |
| `GET`  | `/discovery/interests/:slug` | Interest detail with matching people, public rooms and circles              |
| `GET`  | `/discovery/suggestions`     | People and public rooms by shared profile interests                         |

`GET /api/v1/profiles/:username` now includes `sharedInterests` when a signed-in member views
another profile.

### Reputation

| Method | Path                   | Purpose                                                                                                           |
| ------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/me/reputation`       | `{ totalPoints, breakdown, badges, rules, note }`; awards idempotent standing/report events lazily                |
| `GET`  | `/reputation/matches`  | Completed matches you can rate (positive feedback only)                                                           |
| `POST` | `/reputation/feedback` | `{ matchId, helpful }`; helpful awards `positive_feedback` to the peer, neutral awards nothing; duplicate → `409` |

### Prompts and conversation preferences

| Method      | Path                           | Purpose                                                                                                     |
| ----------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `GET`       | `/prompts/daily`               | Deterministic UTC-day discovery prompt                                                                      |
| `GET`       | `/prompts/decks`               | Decks with prompts; filtered by saved depth when preferences are enabled (`deck?`)                          |
| `GET`/`PUT` | `/me/conversation-preferences` | Opt-in `{ enabled, topics: slug[], depth: light\|medium\|deep }`; topics validated against active interests |

### Community activities

| Method          | Path                       | Purpose                                                                                                      |
| --------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET`           | `/activities`              | Active activities with favorite state/count (`kind?`: themed_room\|group_activity\|language_exchange\|event) |
| `GET`           | `/activities/daily`        | Deterministic UTC-day activity                                                                               |
| `POST`/`DELETE` | `/activities/:id/favorite` | Favorite or unfavorite an activity                                                                           |
| `GET`/`PUT`     | `/me/language-exchange`    | Opt-in `{ enabled, nativeLanguage, learningLanguage? }`; languages must differ                               |

### Advanced matching preference

| Method | Path                    | Purpose                                                                           |
| ------ | ----------------------- | --------------------------------------------------------------------------------- |
| `GET`  | `/me/matching/advanced` | `{ enabled, weights, fifoWindow, reputationScoreCap, note }`                      |
| `PUT`  | `/me/matching/advanced` | `{ enabled }`; applies only when both members opted in (see `docs/REPUTATION.md`) |

Phase 9 integration tests: `apps/api/src/__tests__/advanced.test.ts`.

## Phase 10 operational endpoints and behavior

| Method | Path                 | Purpose                                                                                                                                                                                                                        |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`  | `/metrics`           | Prometheus text metrics; internal-only in production proxy. When `METRICS_TOKEN` is set, requires `Authorization: Bearer <token>` (timing-safe compare); otherwise 401.                                                        |
| `POST` | `/api/v1/auth/login` | Adds per-account backoff: after `LOGIN_MAX_ATTEMPTS` failures the account is locked; responses are `429 RATE_LIMITED` with `error.details.retryAfterSeconds` until `locked_until` passes. Successful login clears the counter. |

Other Phase 10 changes:

- Request/response logs contain method, path without query, host and status only; credential
  fields are redacted. Raw IPs are never logged; stored IPs are keyed HMAC hashes.
- Unhandled 5xx errors can be POSTed to `ERROR_TRACKING_WEBHOOK_URL` (metadata only, no PII).
- `npm run db:cleanup` / `node apps/api/dist/cleanup-cli.js` purges expired sessions, admin
  sessions, verification/reset tokens, notifications, stale login rows and expired
  invitations. Retention overrides: `REVOKED_RETENTION_DAYS`.
- Rate limits use the Redis store when `REDIS_URL` is configured; in-memory otherwise.

Phase 10 integration tests: `apps/api/src/__tests__/production.test.ts`.
