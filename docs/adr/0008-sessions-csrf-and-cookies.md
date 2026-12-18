# ADR-0008: Opaque server-side sessions, cookie flags, Origin check and double-submit CSRF

- Status: Accepted
- Date: 2026-12-18
- Phase: 2

## Context

The member web app is a browser SPA served from a different origin than the API in local
development (`localhost:3000` → `localhost:4000`) and from a sibling subdomain in production.
Accounts need login, logout, "sign out everywhere", prompt revocation when an account is
suspended or banned, and protection against session theft and cross-site request forgery. The
schema already had `sessions` (hashed token, device, user agent, IP hash, expiry, revoke
reason) and `packages/auth` already had opaque token generation and hashing.

Alternatives considered: stateless JWTs (fast, but revocation and idle timeout need a
denylist anyway, and tokens are harder to rotate/limit); Redis-only sessions (fast, but Redis
is optional and sessions must survive a Redis restart); a separate CSRF token table.

## Decision

- **Opaque server-side sessions in PostgreSQL.** The client receives a 32-byte random token in
  the `kismet_session` cookie; only its SHA-256 hash is stored in `sessions.token_hash`.
  Every authenticated request hashes the cookie and resolves the session + user with one
  join. Invalid, revoked, expired, idle-expired or restricted sessions resolve to "no
  session".
- **Rotation on login.** Every successful login inserts a new session row and a new token.
  Logout revokes the current session. Password change revokes all other sessions. Password
  reset and account deletion revoke all sessions. Suspended/banned accounts have existing
  sessions revoked lazily on the next request (with a reason) and cannot log in again.
- **Expiry.** Absolute expiry `SESSION_TTL_DAYS` (default 30) and idle timeout
  `SESSION_IDLE_TIMEOUT_MINUTES` (default 1440). `lastSeenAt` and `users.lastActiveAt` are
  touched at most once per minute. Idle expiration revokes the row with reason
  `idle_timeout`.
- **Cookie flags.** `kismet_session`: `HttpOnly`, `SameSite=Lax`, `Secure` when
  `NODE_ENV=production`, `Path=/`, optional `COOKIE_DOMAIN`, `Max-Age` matching expiry.
  `SameSite=Lax` is required because the web app and API are same-site (same host, different
  port locally; sibling subdomains in production), and it still blocks cookies on cross-site
  POSTs.
- **Strict Origin validation.** Every state-changing request (`POST`, `PUT`, `PATCH`,
  `DELETE`) under `/api/v1` must send an `Origin` header that matches the `CORS_ORIGINS`
  allowlist. Missing or other origins get `403 ORIGIN_NOT_ALLOWED`. This applies to login and
  register too (they are state-changing even before a session exists).
- **Double-submit CSRF token.** Login also sets a readable `kismet_csrf` cookie. Every
  authenticated mutation must send the same value in `x-csrf-token`; the server compares them
  in constant time and returns `403 CSRF_FAILED` otherwise. No server-side CSRF table is
  needed. `GET /auth/csrf` re-issues the cookie for the current session.

## Consequences

- Sessions survive API restarts and Redis outages; revocation is immediate and auditable.
- One extra indexed database round-trip per authenticated request (token hash unique index).
- Expired sessions are ignored and lazily revoked; a scheduled cleanup job is still planned.
- Rate limiting stays in-process memory in Phase 2; shared Redis-backed limits and lockout
  backoff remain Phase 10 work.
- Any future cookie-authenticated mutation must use the `requireAuth` + `requireCsrf`
  preHandlers and the shared Origin hook; this is covered by tests for profile updates and
  by code review for new routes.
