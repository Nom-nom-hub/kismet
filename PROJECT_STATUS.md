# Kismet — Project Status

Last updated: 2026-12-18 · Version 0.2.0 · **Phase 2 — Identity and profiles: complete**

Legend: **Implemented** = code exists · **Tested** = covered by passing automated tests that
were actually run · **Partial** = some real functionality, not complete · **Planned** = not
built · **Blocked** = waiting on external input · **Requires external configuration** = code
boundary exists but needs credentials/services to function.

Nothing below is marked tested unless the test was run in the Phase 2 verification session.

## Phase 2 summary

| Area                                                                                                                                                       | State                                                        | Notes                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts: register (18+ gate, consent record), verify email, login, logout, change/reset password                                                          | **Implemented + Tested**                                     | Argon2id; generic login/reset responses; single-use hashed verification (24 h) and reset (60 min) tokens; audit entries                                                                                                                                                                    |
| Sessions: opaque PostgreSQL sessions, hashed tokens, HttpOnly/SameSite/Secure cookie, expiry + idle timeout, rotation on login, list/revoke one/revoke all | **Implemented + Tested**                                     | Devices labelled from User-Agent; `kismet_csrf` double-submit cookie; idle timeout revokes with reason `idle_timeout`                                                                                                                                                                      |
| CSRF + Origin validation + auth rate limits                                                                                                                | **Implemented + Tested**                                     | Strict `Origin` on every mutating `/api/v1` call; `x-csrf-token` = cookie on authenticated mutations; per-route limits on register/verify/resend/login/forgot/reset                                                                                                                        |
| Account restrictions wired to auth                                                                                                                         | **Implemented + Tested**                                     | Active suspension/ban rows or suspended/deactivated status block sign-in and revoke existing sessions immediately                                                                                                                                                                          |
| Email adapter                                                                                                                                              | **Implemented + Tested (console transport)**                 | `console` logs the message, keeps a dev inbox, returns `delivered: false`; `devLink` shown only outside production with console transport. **SMTP transport implemented but not exercised against a real provider** (no SMTP server available). Production requires `EMAIL_TRANSPORT=smtp` |
| Profiles, interests, languages, social links, avatar upload                                                                                                | **Implemented + Tested**                                     | Seeded interest catalogue; local-disk avatar adapter with sharp validation + 512×512 WebP re-encode; old avatar removed                                                                                                                                                                    |
| Privacy and preferences                                                                                                                                    | **Implemented + Tested**                                     | Visibility `public`/`members`/`friends`/`private`, blocks hide profiles, `onlineStatus` hidden when disabled; dm/friend-request/room-invite policies persisted                                                                                                                             |
| Public profile API + page                                                                                                                                  | **Implemented + Tested**                                     | Allowlisted projection: no email, DOB, preferences, role or status; 404 for non-visible                                                                                                                                                                                                    |
| Account deletion (soft-delete + anonymise) and JSON data export                                                                                            | **Implemented + Tested**                                     | Password + `DELETE` confirmation; sessions/tokens revoked; export has no password or token hashes                                                                                                                                                                                          |
| WebSocket handshake authentication                                                                                                                         | **Implemented + Tested**                                     | Session-cookie handshake; unauthenticated sockets rejected (`unauthorized`); `hello` + `presence:ping` only, no product events                                                                                                                                                             |
| Passkeys (WebAuthn)                                                                                                                                        | **Planned**                                                  | `webauthn_credentials` table exists from Phase 1; **no endpoints or UI were built and nothing is faked**                                                                                                                                                                                   |
| Member web app (auth pages, onboarding, settings, public profile)                                                                                          | **Implemented + Tested + Browser-verified (hosted)**         | Register, login, verify-email, forgot/reset password, onboarding, settings (account, profile, privacy, sessions, data), public profile, member home, route protection, logout; Nocturne design; mobile + desktop layout verified by screenshots                                            |
| Browser E2E test (`e2e/auth-flow.spec.ts`)                                                                                                                 | **Implemented; NOT executed in this sandbox**                | Full stack boots (`e2e/stack.ts`), but the sandbox Chromium is missing system libraries (`libglib-2.0.so.0`) and there is no root to install them. The same flow was executed in the hosted cloud browser against the running stack and passed (see below)                                 |
| Local self-contained stack (`npm run stack:local`)                                                                                                         | **Implemented + Tested**                                     | Embedded PostgreSQL 19 (migrated + seeded) + API :4000 (console email) + web :3000; used for browser verification                                                                                                                                                                          |
| Migrations                                                                                                                                                 | **Implemented + Tested**                                     | `0000_initial_schema` + `0001_identity_consent` applied to real embedded PostgreSQL in tests                                                                                                                                                                                               |
| CI workflow                                                                                                                                                | **Implemented; run observed on GitHub**                      | Uses `npm ci` with the committed `package-lock.json`, then format:check, lint, typecheck, test and build; run conclusion recorded in the verification snapshot below                                                                                                                                     |
| Docker Compose stack + Dockerfiles + Caddy                                                                                                                 | **Implemented, NOT run**                                     | Still no Docker/container runtime in the build environment; `docker-compose.yml` is parsed and linted with a YAML tool only; `docker compose config` was not run                                                                                                                           |

## Verification snapshot (2026-12-18)

| Check                                                           | Result                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run format:check`                                          | Passed (exit 0) on the final local tree                                                                                                                                                                                                                                                                                                                                    |
| `npm run lint`                                                  | Passed (exit 0, 0 errors, 1 warning: `react-refresh/only-export-components` in `apps/web/src/lib/auth.tsx`)                                                                                                                                                                                                                                                                |
| `npm run typecheck`                                             | Passed (exit 0) across all workspaces                                                                                                                                                                                                                                                                                                                                      |
| `npm run test`                                                  | Passed (exit 0): API 3 files / 32 tests (health 8, error helpers 5, identity 19); Web 2 files / 12 tests; plus the existing package suites                                                                                                                                                                                                                                 |
| `npm run build`                                                 | Passed (exit 0): web + admin Vite production builds and api tsup bundle                                                                                                                                                                                                                                                                                                    |
| `npm run stack:local`                                           | embedded PG 19 migrated + seeded; API `/healthz` 200; web 200; same-origin `/api/v1/interests` returned the seeded catalogue                                                                                                                                                                                                                                               |
| Hosted-browser flow (`preview_playwright` on the running stack) | passed: register → dev verification link shown honestly → verify email → login → onboarding (bio, Film, English) → public profile → edit bio → save → updated bio on profile → logout → protected route redirects to login → second login lands on Home → Sessions shows "This device" → Privacy/Account/Data pages load → logout → wrong password shows the generic error |
| Committed Playwright E2E (`npm run test:e2e`)                   | **NOT RUN here**: stack started, browser launch failed (`libglib-2.0.so.0` missing, no root). Run it where Playwright browser dependencies are installed.                                                                                                                                                                                                                  |
| Docker Compose `up` / `docker compose config`                   | **NOT RUN** — Docker unavailable; `docker-compose.yml` parsed/linted with a YAML parser only                                                                                                                                                                                                                                                                               |
| GitHub Actions CI                                               | Run `ci.yml` on the pushed `main` commit (details recorded after the run completes; see the hand-off report for the run URL and conclusion)                                                                                                                                                                                                                                |

Exact final numbers and the CI run conclusion are in the hand-off report and in
[CHANGELOG.md](CHANGELOG.md).

## Phase 2 detail

### Backend (`apps/api`, `packages/*`)

- Routes: `/api/v1/auth/*` (register, verify-email, resend-verification, login, logout,
  forgot-password, reset-password, change-password, csrf), `/api/v1/me` (GET, DELETE),
  `/api/v1/me/profile`, `/api/v1/me/privacy`, `/api/v1/me/avatar` (POST/DELETE),
  `/api/v1/me/sessions` (GET), `/api/v1/me/sessions/:id` (DELETE),
  `/api/v1/me/sessions/revoke-all`, `/api/v1/me/export`, `/api/v1/interests`,
  `/api/v1/profiles/:username`, `/api/v1/files/avatars/:filename`, `/api/v1/dev/inbox`
  (dev only). Full contract in [API.md](API.md).
- Services: `auth-service`, `profile-service`, `account-service`, `email` (adapter), `storage`
  (local-disk avatar adapter), `audit` (append-only audit rows), `plugins/auth` (cookies,
  Origin check, `requireAuth`, `requireCsrf`).
- Schema: `0001_identity_consent` adds consent/age-policy columns on `users`; all other
  identity/profile/session/restriction tables existed from Phase 1.
- Config additions: `APP_PUBLIC_URL`, `COOKIE_DOMAIN`, `SESSION_TTL_DAYS`,
  `SESSION_IDLE_TIMEOUT_MINUTES`, `EMAIL_TRANSPORT`, `EMAIL_FROM`, `EMAIL_SMTP_URL`,
  `UPLOAD_DIR`, `AUTH_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW`. See `.env.example`.
- New dependencies: `@fastify/cookie`, `@fastify/multipart`, `nodemailer` (+ types), `sharp`
  (API runtime), `@playwright/test` (root dev dependency).
- **Not implemented**: passkeys/WebAuthn, email change, 2FA, session cleanup job, Redis-backed
  auth rate limits/lockout, account recovery when email is lost.

### Frontend (`apps/web`)

- Routes: `/` (landing for guests, member Home when signed in), `/register`, `/login`,
  `/verify-email`, `/forgot-password`, `/reset-password`, `/onboarding`,
  `/settings/{account,profile,privacy,sessions,data}`, `/u/:username`, `/styleguide`, 404.
- `AuthProvider` (TanStack Query `GET /api/v1/me`), `RequireAuth`, `RequireOnboarded`,
  `AppShell` (nav, avatar, logout), `PublicLayout` (public profile / style guide).
- Dev mode never claims an email was sent: the UI labels the returned link as "Local
  development mode: no email was sent."
- **Not implemented**: passkey UI, notifications UI, discovery/search (later phases).

### Database — Implemented + Tested

- 33 tables / 28 enums / 114 constraints from `0000_initial_schema` plus 4 columns from
  `0001_identity_consent`. See [DATABASE.md](DATABASE.md).
- `@kismet/database/seed` is exported for tests and the local stack.

### Docker / Compose

- API Dockerfile copies `package-lock.json` and uses `npm ci`. Compose YAML is parsed and
  linted with a YAML tool, but images, networking, Caddy, coturn and LiveKit have **not**
  been executed in this environment.

## Phase 3–10 — Planned

All later product functionality is planned. See [ROADMAP.md](ROADMAP.md). Phase 3 (authenticated
realtime gateway + WebRTC signaling) is next; the Socket.IO handshake authentication it needs
already exists.

## Blocked / requires external configuration

| Item                                                                | What is needed                                                                                             | Blocking phase   |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------- |
| Transactional email (verification, password reset, security alerts) | Provider choice + SMTP URL/credentials + verified sender domain (`EMAIL_SMTP_URL`, `EMAIL_TRANSPORT=smtp`) | Phase 2 launch   |
| Production domain + TLS                                             | Domain name(s) and DNS access                                                                              | deploy           |
| Custom domain email / DKIM                                          | DNS records                                                                                                | launch           |
| Age assurance provider                                              | Provider choice + contract/API key + jurisdictions                                                         | Phase 7          |
| Push notifications (optional)                                       | VAPID keys                                                                                                 | Phase 5+         |
| TURN production host                                                | Public IP/host + TLS certs + strong secret                                                                 | Phase 3 / deploy |
| LiveKit production (Cloud or self-hosted)                           | Hosted credentials or server + TURN                                                                        | Phase 6          |
| Object storage for avatars/covers (optional)                        | S3-compatible bucket; local-disk adapter works now                                                         | Phase 2 / 6      |
| Error tracking / metrics backend                                    | Sentry/OTel endpoint (hooks not implemented yet)                                                           | Phase 10         |

## Known limitations / honest gaps

- **Email is not delivered without a provider.** Local default is the console transport (logs
  - dev inbox, `delivered: false`). SMTP code exists (nodemailer) but was not tested against a
    real SMTP server; production config refuses console transport.
- **Passkeys are planned**, not built. Do not describe them as available.
- **Browser E2E spec was not executed in the build sandbox** (missing Chromium system
  libraries, no root). It is runnable with `npm run test:e2e` once Playwright dependencies are
  installed; the same flow was verified in the hosted browser.
- Docker/Compose, Caddy, coturn and LiveKit configs have not been executed in a Docker
  environment; `docker compose config` was not run.
- Rate limiting and login throttling are per-process in memory; no lockout backoff or shared
  counters across replicas yet. No scheduled cleanup of expired sessions/tokens yet.
- Web app CSP is configured on the API/proxy configs only; web builds do not ship a CSP meta
  tag.
- `npm audit` is not part of the checks; dependency review is planned before production.
- Adult-only gate is self-declared date of birth plus recorded policy acceptance; it is not
  proof of age (provider boundary is Phase 7).
