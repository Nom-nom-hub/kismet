# Kismet Security

Status: Phase 10 security review completed on 2026-12-18. This document lists what is
implemented and tested, what is partial, and what is explicitly out of scope or needs external
configuration. Not legal advice. Report a vulnerability privately to the maintainers; do not
open a public issue with exploit details.

## 1. Phase 10 review scope and fixes

The review covered authentication and sessions, CSRF and origin checks, WebSocket auth and
authorization, room/circle/event access, admin RBAC, validation, rate limits, security
headers/CSP, secrets, logs, account deletion/export and IP exposure.

| Finding                                                                                 | Severity | Fix in Phase 10                                                                                                                                                                                                                                                  | Test                                                                  |
| --------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Login throttling was per-IP only; distributed guessing against one account was possible | High     | Per-account exponential backoff keyed by SHA-256 of lowercased email in `login_attempts` (default 5 attempts, 60 s base, 900 s cap); locks return 429 `RATE_LIMITED` with `retryAfterSeconds`; successful login clears the row; `auth.login_blocked` audit event | `production.test.ts` (lock, hash-only key, clear on success)          |
| Rate limits were in-process memory; not shared across replicas                          | Medium   | `@fastify/rate-limit` now uses the Redis store when `REDIS_URL` is set; in-memory fallback locally                                                                                                                                                               | `app.test.ts`, API suite with Redis test config                       |
| Fastify request logs could include query strings, IPs and headers                       | Medium   | `requestLogFields`/`responseLogFields` serializers emit only method, path without query, host, status; credential redaction remains active                                                                                                                       | `security.test.ts`                                                    |
| Web apps had no CSP or full security headers                                            | Medium   | CSP (no inline scripts/objects/frames, same-origin connect), COOP/CORP, Permissions-Policy, nosniff, Referrer-Policy, frame deny in `web.Caddyfile`, `admin.Caddyfile`, `Caddyfile`, `Caddyfile.prod` (plus HSTS and auto TLS in prod)                           | Config review; header assertions in `app.test.ts` cover the API       |
| No retention job for expired sessions/tokens/notifications/logins                       | Medium   | `cleanup` service/CLI + `npm run db:cleanup` deletes expired or long-revoked rows transactionally and idempotently                                                                                                                                               | `production.test.ts`                                                  |
| No metrics or error-tracking hook                                                       | Low      | Prometheus `/metrics` (optional Bearer `METRICS_TOKEN`, timing-safe compare, internal-only in proxy) and optional 5xx webhook with no PII                                                                                                                        | `production.test.ts` (no member data; token 401/200; webhook payload) |
| `login_attempts` index coverage                                                         | Low      | Indexes on `locked_until`, `updated_at`; all core lookup/cleanup indexes audited in the database test                                                                                                                                                            | `database.test.ts`                                                    |

No exploitable authorization bypass was found in the reviewed routes; existing tests continue
to cover them (see §3). Items that remain open are listed honestly in §6.

## 2. Implemented and tested controls

### Authentication, sessions and CSRF

- Argon2id password hashing with policy checks, common-password rejection and adult-only
  registration (date of birth + consent versions recorded). No plaintext passwords.
- Opaque random session tokens stored only as SHA-256 hashes; HttpOnly, SameSite=Lax,
  Secure-in-production cookies; session expiry, idle timeout, rotation on password change,
  revocation on logout/account restriction/deletion.
- CSRF double-submit cookie: state-changing requests require matching cookie and
  `x-csrf-token` header; Origin must be allowlisted.
- `login_attempts` per-account backoff (Phase 10) and rate limits on auth endpoints
  (`AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW`), global rate limit via Fastify (Redis
  store when configured).
- Email verification and password reset use single-use hashed, expiring tokens; responses do
  not reveal whether an email exists.

### WebSocket auth and authorization

- Socket.IO handshake reuses the session cookie: hashed token resolved against `sessions`,
  rejected for missing/invalid/expired/idle/revoked sessions or inactive accounts.
- Every signaling, messaging, room and matchmaking event re-validates the session and
  authorizes the actor: call signaling only between the two participants with role checks
  (caller offer/ICE, callee answer/ICE, correct hangup/cancel/reject roles); direct messages
  only for conversation participants and not blocked; room chat/subscription requires live
  membership; matchmaking rejects restricted/ineligible/blocked members.
- Per-user socket event and send rate limits; Redis adapter and bus for cross-instance
  delivery when `REDIS_URL` is set.

### Access control (rooms, circles, events, profiles, admin)

- Room visibility (public/unlisted/private/invite-only), bans, join requests, invitations,
  member/moderator/owner roles, kick/close checks enforced server-side and in realtime.
- Circles enforce membership and role checks for posts, replies, join requests, invitations,
  removal and closing; owner cannot be removed.
- Events enforce host permissions for edits/cancel and RSVP rules; reminders and attendee
  lists respect blocks and visibility.
- Profile visibility/discoverability/DM policies enforced per viewer; blocked users are
  filtered from discovery, matchmaking, messaging, rooms and notifications.
- Admin console uses separate admin sessions (short TTL/idle timeout) and RBAC permissions
  seeded for moderator/admin roles; every moderation action is audited; member endpoints
  never trust client-supplied roles. Admin API tests cover forbidden/unauthorized paths.

### Input, uploads and output

- Zod validation on request bodies/queries/params shared in `@kismet/validation`; uniform
  error envelope; unknown fields rejected where schemas are strict.
- Avatar uploads: size cap, MIME allowlist, `sharp` decode/re-encode to WebP with random
  filename, served from a separate uploads prefix; no SVG uploads.
- React escapes output by default; no `dangerouslySetInnerHTML`; profile fields plain text.
- SQL via Drizzle/parameterized queries; no string-built user input.

### Headers, TLS, secrets and logs

- API sends `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, CSP on API
  responses, Permissions-Policy (camera/mic self only), COOP/CORP; HSTS in production.
- Caddy edge sets CSP and the same headers for web/admin; `Caddyfile.prod` enables automatic
  HTTPS and HSTS. `style-src` includes `'unsafe-inline'` for React inline style attributes;
  scripts are external only.
- Secrets come from environment variables; `.env.example` only in git; config errors never
  print values; `/healthz` and config responses never expose secrets.
- Logs redact passwords, tokens, cookies, authorization headers, emails; Phase 10 serializers
  remove query strings, raw IPs and headers from request logs. IPs are stored only as keyed
  HMAC hashes (`IP_HASH_SECRET`).
- Error-tracking webhook sends only error metadata (no cookies, bodies, emails, IPs).
- Metrics omit member data; optional bearer token protects `/metrics`; the public proxy does
  not route `/metrics`.

### Account deletion and export

- Export requires authentication, CSRF and recent password confirmation; returns the
  member's own data without secrets/tokens.
- Deletion requires password confirmation, revokes sessions, soft-deletes/anonymizes
  personal data per [PRIVACY.md](PRIVACY.md), removes stored avatar files, and keeps audit and
  moderation records without message content. Verified by identity API tests.

## 3. Verification snapshot

- API unit/integration suites cover auth/CSRF/origin/session revocation, admin RBAC, rooms,
  circles, events, safety/moderation, messaging, signaling, matchmaking and privacy actions.
- Phase 10 adds `apps/api/src/__tests__/production.test.ts` (login backoff, metrics auth and
  redaction, cleanup, error webhook), `security.test.ts` safe log fields, and an index audit
  in `database.test.ts` (57 tables).
- Phase 10 adds `e2e/a11y-flow.spec.ts`; full Playwright suite runs on CI.
- Load baseline and limits: [PHASE10_LOAD_REPORT.md](PHASE10_LOAD_REPORT.md).

## 4. Security headers summary

| Header                    | API                          | Web/Admin/Proxy                                     | Prod proxy                    |
| ------------------------- | ---------------------------- | --------------------------------------------------- | ----------------------------- |
| Content-Security-Policy   | API default policy           | App CSP (no inline scripts/objects/frames)          | Same + HSTS                   |
| Strict-Transport-Security | production                   | edge only                                           | yes, 1 year includeSubDomains |
| X-Content-Type-Options    | nosniff                      | nosniff                                             | nosniff                       |
| X-Frame-Options           | DENY                         | DENY                                                | DENY                          |
| Referrer-Policy           | policy set                   | strict-origin-when-cross-origin (admin no-referrer) | same                          |
| Permissions-Policy        | camera/mic self, rest denied | app policy                                          | app policy                    |
| COOP/CORP                 | same-origin/same-site        | same-origin / same-site                             | same                          |

## 5. External security configuration required

- Domain + TLS (Caddy automatic certificates) and DNS; HSTS only on HTTPS.
- Strong `POSTGRES_PASSWORD`, `REDIS_PASSWORD` (and TLS `rediss://`), `IP_HASH_SECRET`
  (32+ random bytes; rotate to break old IP-hash linkability), `METRICS_TOKEN`,
  `TURN_STATIC_AUTH_SECRET`, `LIVEKIT_API_KEY/SECRET`, SMTP credentials.
- SMTP sender authentication (SPF/DKIM/DMARC) to protect verification/reset mail.
- TURN over TLS (5349) with certificates for restrictive networks; restrict admin `/admin`
  at the edge/identity proxy if desired.
- Error-tracking receiver you control; scrapers for `/metrics` on the private network.
- Optional age-assurance provider (default `none`); no provider is integrated by default.

## 6. Known limitations and out of scope

1. **Passkeys/WebAuthn and 2FA are not implemented.** The schema table exists; no endpoints or
   recovery flow exist. Email/password only.
2. **No email-change flow and no security-question recovery.**
3. **No CAPTCHA/bot-proofing** beyond rate limits and per-account backoff.
4. **In-process metrics are per instance**; with multiple API replicas scrape each instance.
5. **Single-process sweepers** (matchmaking/rooms/reminders) assume one API instance;
   horizontal scaling needs leader election or a redesign.
6. **Backup restore uses `session_replication_role=replica`**, requiring elevated DB role
   permissions; managed providers may require their own PITR/snapshot restore.
7. **No automated dependency-vulnerability scanning or SAST in CI**; run `npm audit`/SCA in
   your pipeline. Dependencies are pinned by lockfile.
8. **No dedicated WAF/DDoS protection**; put the proxy behind a provider or rate-limit at
   the edge if publicly exposed.
9. **CSP allows inline styles** (`style-src 'unsafe-inline'`) because React uses style
   attributes; scripts have no `unsafe-inline`/`unsafe-eval`.
10. **Age assurance is an adapter boundary only** (`AGE_ASSURANCE_PROVIDER=none` default);
    a real provider and human escalation policy are external configuration.
11. **Production Docker/Caddy/coturn/LiveKit topologies were not executed in the build
    sandbox** (no Docker); validate on the target host before launch.
12. **No admin IP allowlist or SSO** built in; use the edge or an identity-aware proxy.
13. **TURN/SFU media paths do not pass through Kismet**; their security (credentials, TLS,
    firewall) depends on the configured services.
14. **No silent recording or media storage exists**; SDP/ICE are relayed and not persisted.
15. **Privacy notice and legal documents are engineering drafts** requiring counsel review.

## 7. Secret management

- Local: copy `.env.example` to `.env`; never commit it.
- Production: inject from a secret store; never bake into images or logs. Rotate leaked
  secrets immediately: database/Redis passwords, SMTP, TURN, LiveKit, `IP_HASH_SECRET`,
  `METRICS_TOKEN`, error-tracker credentials. Rotating `IP_HASH_SECRET` invalidates old IP
  hashes (expected). Session tokens are opaque and revoked per session/account.
- If a secret reaches git history, rotate first, then purge history.
