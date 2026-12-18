# Kismet Security

Status: **Phase 1 controls + Phase 2 identity and profiles.** This document lists what exists
today, what is planned, and the known limitations. It will grow with every phase.

Report a vulnerability privately to the founder (do not open a public issue). Include steps to
reproduce and impact. We aim to acknowledge within 72 hours.

## 1. Controls implemented

### Phase 1 foundation

| Control                      | Where                                         | Notes                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Argon2id password hashing    | `packages/auth/src/password.ts`               | OWASP baseline: m=19456 KiB, t=2, p=1, 32-byte output, random 16-byte salt; rehash detection                                                                                   |
| Password policy              | `packages/auth/src/policy.ts`                 | 10–128 chars, common-password blocklist, rejects account identifiers                                                                                                           |
| Opaque tokens                | `packages/auth/src/session.ts`, `tokens.ts`   | 256-bit random session token; 256-bit random verification/reset tokens; only SHA-256 hashes stored; constant-time comparison helper                                            |
| Server config validation     | `packages/config/src/server.ts`               | Fail-fast; messages names variables only, never values; production requires `IP_HASH_SECRET`, forbids wildcard CORS, and requires `EMAIL_TRANSPORT=smtp`                       |
| Security headers             | `apps/api/src/app.ts` + `@kismet/security`    | CSP `default-src 'none'`, `frame-ancestors 'none'`, nosniff, CORP/COOP, Referrer-Policy, Permissions-Policy (camera/mic self only), HSTS in production, `x-powered-by` removed |
| CORS allowlist               | `@fastify/cors` + `isOriginAllowed`           | Exact-origin matching, credentials allowed only for listed origins                                                                                                             |
| Rate limiting                | `@fastify/rate-limit`                         | Global limit (default 300 / minute) + per-route auth limits. **In-memory only until Phase 10**                                                                                 |
| Body limit                   | Fastify `bodyLimit`                           | 256 KB JSON; Socket.IO `maxHttpBufferSize` 64 KB; avatar uploads ≤ 2 MB via multipart limits                                                                                   |
| Input validation             | `@kismet/validation` + `parseOrThrow`         | Every untrusted input parsed with Zod; errors returned as field details without stack traces                                                                                   |
| Error envelope / no leak     | `apps/api/src/errors.ts`                      | 5xx messages are replaced with a generic message; internal error logged with request id only                                                                                   |
| Request ids                  | `apps/api/src/app.ts`                         | UUID generated per request; incoming `x-request-id` only accepted if `[A-Za-z0-9_-]{8,64}`                                                                                     |
| Structured log redaction     | pino redact + `redactObject`                  | Cookies, authorization, tokens, passwords, emails, DOB redacted; request bodies are not logged                                                                                 |
| IP privacy                   | `hashIp` (HMAC-SHA256, truncated)             | IPs stored/logged only as keyed hashes (session `ip_hash`, reset `requested_ip_hash`, audit `ip_hash`); raw IPs are not in the schema                                          |
| UUID-validated channel names | `@kismet/realtime`                            | Prevents channel-name injection                                                                                                                                                |
| TURN credential design       | `@kismet/webrtc`                              | Short-lived HMAC credentials (≤ 24 h hard cap, default 1 h), never static passwords in clients                                                                                 |
| Secrets hygiene              | `.gitignore`, `.env.example`, `.dockerignore` | No real `.env` committed; env values are not echoed in config errors                                                                                                           |

### Phase 2 identity and profiles

| Control                               | Where                                                                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server-side sessions in PostgreSQL    | `apps/api/src/services/auth-service.ts`, `sessions` table                                  | Opaque 32-byte token in the `kismet_session` cookie; SHA-256 hash at rest; absolute expiry (`SESSION_TTL_DAYS`, default 30) and idle timeout (`SESSION_IDLE_TIMEOUT_MINUTES`, default 1440, revoked with reason `idle_timeout`); new token on every login (rotation); `lastSeenAt`/`lastActiveAt` touched at most once per minute                                                             |
| Cookie flags                          | `apps/api/src/plugins/auth.ts`                                                             | `kismet_session`: `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`, optional `COOKIE_DOMAIN`. `kismet_csrf`: readable double-submit token, same attributes except `HttpOnly`                                                                                                                                                                                                      |
| Session listing and revocation        | `GET /me/sessions`, `DELETE /me/sessions/:id`, `POST /me/sessions/revoke-all`              | Only your own sessions; `deviceLabel` derived from User-Agent; password change revokes all other sessions; password reset and account deletion revoke all sessions; logout revokes the current one                                                                                                                                                                                            |
| Account restrictions enforced on auth | `auth-service.ts` (`activeRestriction`, `resolveSession`, `login`)                         | Active `account_restrictions` of type `ban` or `suspension` (not lifted, not expired) or `users.status` `suspended`/`deactivated` block sign-in with `ACCOUNT_SUSPENDED`/`ACCOUNT_BANNED` and invalidate existing sessions on the next request (revoked with reason `account_ban`/`account_suspension`/`account_status`)                                                                      |
| Strict Origin validation              | `apps/api/src/plugins/auth.ts` (`onRequest` hook)                                          | Every state-changing `/api/v1` request must carry an `Origin` header listed in `CORS_ORIGINS`; missing or other origins → `403 ORIGIN_NOT_ALLOWED`                                                                                                                                                                                                                                            |
| CSRF double-submit                    | `requireCsrf` preHandler on authenticated mutations                                        | `x-csrf-token` header must equal the `kismet_csrf` cookie (constant-time compare); otherwise `403 CSRF_FAILED`. Combined with `SameSite=Lax` and the Origin check                                                                                                                                                                                                                             |
| Auth rate limits                      | route config on register/verify/resend/login/forgot/reset                                  | `AUTH_RATE_LIMIT_MAX` (default 10) per `AUTH_RATE_LIMIT_WINDOW` (default 15 minutes) per client IP; shared `RATE_LIMITED` envelope                                                                                                                                                                                                                                                            |
| Anti-enumeration                      | `register`, `login`, `forgot-password`, `resend-verification`                              | Login: one generic `401` for unknown email and wrong password; unknown email still runs a dummy Argon2id verify to equalise timing. Register with an existing email returns the same `201` shape, creates nothing, and emails the existing owner. Forgot-password/resend always return the same `202` shape                                                                                   |
| Verified email required to sign in    | `login`                                                                                    | Unverified accounts get `403 EMAIL_NOT_VERIFIED`; verification links are single-use, 24 h, hashed at rest                                                                                                                                                                                                                                                                                     |
| Password reset tokens                 | `forgot-password`, `reset-password`                                                        | Single-use, 60 min, hashed at rest, stored with `requested_ip_hash`; requesting a new link invalidates older unused ones; a successful reset revokes every session and marks the email verified if it was not                                                                                                                                                                                 |
| Password change                       | `POST /auth/change-password`                                                               | Requires the current password; policy check; new password must differ; revokes other sessions                                                                                                                                                                                                                                                                                                 |
| Consent and age-policy record         | `users.terms_accepted_at/terms_version`, `users.age_policy_accepted_at/age_policy_version` | Recorded at registration (`2026-01`); `age_assurance_status` stays `self_declared` — self-declared DOB is not proof of age; provider adapter is Phase 7 ([ADR-0007](docs/adr/0007-age-assurance-boundary.md))                                                                                                                                                                                 |
| Public profile projection             | `profile-service.ts` (`getPublicProfile`)                                                  | Visibility (`public`/`members`/`friends`/`private`), blocks hide in both directions, non-visible returns `404`; response is a field allowlist that never includes email, DOB, preferences, role, status or IP data; `onlineStatus` only when enabled and viewer is signed in (or owner)                                                                                                       |
| Avatar upload pipeline                | `apps/api/src/services/storage.ts`                                                         | Multipart field `avatar`; MIME must be `image/*`; ≤ 2 MB; readable image in JPEG/PNG/WebP/GIF/AVIF; 64–4096 px; sharp re-encodes to 512×512 WebP and strips metadata; random server filename; original bytes discarded; old file deleted on replace/remove/delete account                                                                                                                     |
| Account deletion                      | `DELETE /me`                                                                               | Requires current password + `confirm: "DELETE"`; soft-delete with anonymised email/username, cleared password hash, anonymised profile, interests/languages/tokens removed, all sessions revoked, avatar file deleted; audit entry `account.deleted`                                                                                                                                          |
| Data export                           | `GET /me/export`                                                                           | Own data only; JSON; no password hash or token hashes; `cache-control: no-store`                                                                                                                                                                                                                                                                                                              |
| Audit trail for auth events           | `writeAudit` → `audit_logs`                                                                | `auth.register`, `auth.email_verified`, `auth.verification_resent`, `auth.login`, `auth.login_failed`, `auth.login_blocked`, `auth.logout`, `auth.password_changed`, `auth.password_reset_requested`, `auth.password_reset`, `auth.session_revoked`, `auth.sessions_revoked_all`, `profile.updated`, `profile.avatar_updated`, `profile.avatar_removed`, `privacy.updated`, `account.deleted` |
| Socket.IO handshake authentication    | `apps/api/src/socket.ts`                                                                   | Handshake resolves the same `kismet_session` cookie against `sessions`; rejects missing/revoked/expired/idle/restricted sessions with `connect_error: unauthorized`; only `hello` and `presence:ping` exist (no product events)                                                                                                                                                               |
| Email adapter without false claims    | `apps/api/src/services/email.ts`, `GET /dev/inbox`                                         | `console` transport (local default) logs the full message, keeps the last 50 in an in-memory dev inbox and returns `delivered: false`; the dev inbox route exists only outside production with the console transport; `smtp` transport (nodemailer) is required in production and logs failures without claiming delivery                                                                     |

## 2. Planned controls by phase

- **Phase 2 passkeys**: WebAuthn register/login endpoints and UI (`webauthn_credentials` table
  exists; **Planned, not implemented, not faked**).
- **Phase 3 (Realtime)**: per-event authorization, per-socket rate limits, payload validation
  via `@kismet/realtime`, signaling abuse limits, no private data in signaling payloads, relay
  policy option.
- **Phase 4 (Matchmaking)**: per-user queue locks, atomic pairing in Redis, IP/participant
  abuse limits, no private data in match events.
- **Phase 5 (Social)**: messaging authorization on every read/write, block enforcement
  everywhere, DM privacy policy checks, reaction/message rate limits, unread count integrity.
- **Phase 6 (Rooms)**: room authorization on join/publish, SFU token minting scoped to one
  room and identity, host/mod permission checks, invite-token hashing + expiry, room bans.
- **Phase 7 (Safety)**: report/abuse rate limits, moderation RBAC, append-only audit logs in
  the database, evidence access controls, age-assurance provider adapter, restrictions
  enforced on every protected route.
- **Phase 8 (Admin)**: separate admin sessions, strict RBAC (least privilege), every
  privileged action authorized + audited, admin route isolation from member app.
- **Phase 10 (Production)**: Redis-backed shared rate limiting and login lockout backoff,
  dependency audit + SCA, secret manager, CSP for web apps with hashes/nonces if inline
  scripts are ever added, penetration test / threat-model review, backup encryption,
  least-privilege DB roles, retention jobs for expired sessions/tokens.

## 3. Threat model (working list)

| Threat                                                 | Impact | Current posture                                                                                   | Planned mitigation                                                         |
| ------------------------------------------------------ | ------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Account takeover (credential stuffing, weak passwords) | High   | Argon2id + password policy + email verification + auth rate limits + generic errors               | Lockout backoff (Redis), 2FA/passkeys                                      |
| Session theft (XSS, cookie theft)                      | High   | HttpOnly/SameSite/Secure cookie, hashed tokens at rest, rotation on login, revocation, CSP on API | Web CSP via proxy, passkeys                                                |
| CSRF                                                   | Medium | Strict Origin check + double-submit token + SameSite=Lax                                          | Same controls on every new cookie-authenticated route                      |
| Session fixation                                       | Medium | New session token on every login; logout/reset revoke                                             | —                                                                          |
| Account enumeration                                    | Medium | Generic login/reset responses, dummy hash verify, same-shape register response                    | Timing review if the surface grows                                         |
| Malicious WebSocket events                             | High   | Handshake authenticated from session cookie; only `hello`/`presence:ping` exist                   | Envelope + payload schemas, per-event authz/limits in Phase 3              |
| Unauthorized room access                               | High   | No rooms yet                                                                                      | Server-side membership checks, scoped SFU tokens                           |
| Matchmaking manipulation / duplicate matches           | Medium | No queue yet                                                                                      | Atomic Redis claim, one queue per user, rate limits                        |
| Signaling abuse                                        | Medium | No signaling yet                                                                                  | Authenticated signaling, payload validation, size/rate limits              |
| Peer IP exposure                                       | Medium | Policy + TURN config only                                                                         | TURN relay mode for privacy; STUN default documented; relay hides peer IPs |
| Spam / impersonation / harassment                      | High   | Taxonomy only; blocks hide profiles                                                               | Block/report UI, rate limits, human moderation, audit                      |
| Data leakage in logs/errors                            | Medium | Redaction + envelope + public-profile allowlist                                                   | Keep review in each PR; no PII in logs                                     |
| Admin privilege escalation                             | High   | Admin app has no functions                                                                        | Separate auth, RBAC, audit, least privilege                                |
| SQL injection                                          | High   | Drizzle parameterized queries only; no raw string SQL with input                                  | Keep parameterized queries; review raw SQL                                 |
| XSS                                                    | High   | React escaping by default; no `dangerouslySetInnerHTML`; profile fields are plain text; API CSP   | Web CSP via proxy; sanitize any user HTML                                  |
| Malicious avatar upload                                | Medium | MIME check + size cap + sharp decode/validate + re-encode to WebP + random filename               | Object storage with same pipeline when added                               |
| Secret leakage                                         | High   | Only `.env.example`; config errors hide values                                                    | Secret manager in production; rotate leak immediately                      |
| Age bypass                                             | High   | Adult-only policy at registration; consent/version recorded; no assurance yet                     | Age-assurance provider adapter + human escalation (Phase 7)                |
| Abuse of exports/deletion                              | Medium | Auth + CSRF + password confirmation + audit; not separately rate limited                          | Rate limits when abuse is observed                                         |

## 4. Known limitations (read before any public exposure)

1. **Email delivery is not configured by default.** The `console` transport never delivers
   mail; in development the link is shown in the UI/dev inbox. Production refuses to start
   with `EMAIL_TRANSPORT=console`, but a real SMTP provider and verified sender domain must be
   supplied (see `PROJECT_STATUS.md`).
2. **No admin authentication yet.** The admin app has no sign-in and no privileged functions
   (Phase 8).
3. **Passkeys are not implemented.** The `webauthn_credentials` table exists; no endpoints or
   UI exist.
4. Rate limiting and login throttling are in-process memory; they reset on restart and are
   not shared across replicas. There is no account lockout backoff yet.
5. Web app CSP (headers/meta via reverse proxy) is still configured only on the API; the web
   apps rely on React escaping and the proxy config in `infra/docker`.
6. No automated dependency-vulnerability scanning or SAST is wired into CI yet.
7. Docker/Compose, Caddy, coturn and LiveKit configs have not been executed in this
   environment.
8. Sessions/token rows are not purged by a scheduled job yet; expired rows are ignored and
   revoked lazily (`idle_timeout`, account status) but remain in the database.
9. No security-question/2FA recovery flow, and no email-change flow yet.

## 5. Secret management

- Local: copy `.env.example` → `.env`; never commit `.env`.
- Production: inject secrets as environment variables from your hosting secret store. Keep
  `IP_HASH_SECRET`, `EMAIL_SMTP_URL`, `TURN_STATIC_AUTH_SECRET`, `LIVEKIT_API_SECRET`,
  database and Redis passwords out of images and logs. Rotate `IP_HASH_SECRET` to break
  linkability of old IP hashes. Rotate the TURN secret (short-lived credentials expire on
  their own).
- If a secret is ever committed: rotate it immediately, then purge history.
