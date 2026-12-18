# Changelog

All notable changes to Kismet are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/) and the project uses Semantic Versioning once
it reaches 1.0.

## [0.2.0] — 2026-12-18 — Phase 2: Identity and profiles

### Added

**Accounts and sessions (`apps/api`, `@kismet/auth`, `@kismet/validation`, `@kismet/shared`)**

- Registration with adult-only (18+) gate, consent and age-policy version capture
  (`TERMS_VERSION`/`AGE_POLICY_VERSION` = `2026-01`), Argon2id hashing and policy check.
- Email verification (single-use, 24 h, hashed token, resend), login (verified email required,
  Argon2id dummy-hash timing equalisation, generic errors), logout, password change (revokes
  other sessions), forgot/reset password (single-use 60 min token, revokes all sessions).
- Opaque server-side sessions in PostgreSQL: SHA-256 token hashes, `HttpOnly` + `SameSite=Lax`
  - `Secure` in production cookies, absolute expiry + idle timeout, new token per login,
    session list with device labels, revoke one, revoke all others, `GET /auth/csrf`.
- CSRF protection (double-submit `kismet_csrf` cookie + `x-csrf-token` header) on authenticated
  mutations and strict `Origin` validation (`ORIGIN_NOT_ALLOWED`) on every state-changing
  `/api/v1` request; per-route rate limits on auth endpoints; audit log rows for auth events.
- Account restrictions wired to auth: active suspension/ban rows or suspended/deactivated
  status block sign-in with `ACCOUNT_SUSPENDED`/`ACCOUNT_BANNED` and revoke existing sessions.
- Soft-delete + anonymise account deletion (`DELETE /me`) and JSON data export
  (`GET /me/export`).
- Email adapter: `console` transport (logs full message, in-memory dev inbox, `delivered:
false`, never claims delivery, `devLink` only outside production) and `smtp` transport via
  nodemailer (required in production). `GET /dev/inbox` exists only in dev with console.
- New error codes: `EMAIL_NOT_VERIFIED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_BANNED`, `CSRF_FAILED`,
  `ORIGIN_NOT_ALLOWED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`.

**Profiles and privacy**

- Own profile: display name, bio, city/country/timezone, social links (≤5), languages (≤8),
  interests from the seeded catalogue (≤12); onboarding completeness.
- Avatar upload behind a local-disk storage adapter: multipart, type/size/dimension checks,
  sharp re-encode to 512×512 WebP, random filename, old file removed.
- Privacy and preferences: visibility `public`/`members`/`friends`/`private`, discoverable,
  show online status, DM / friend-request / room-invite policies, allow discovery.
- Public profile API `GET /api/v1/profiles/:username` with visibility + block rules, 404 for
  non-visible profiles, and an allowlisted projection that never exposes email, DOB,
  preferences, role or status. `GET /api/v1/interests` public catalogue.
- Migration `0001_identity_consent`: `users.terms_accepted_at`, `terms_version`,
  `age_policy_accepted_at`, `age_policy_version`.

**Realtime**

- Socket.IO handshake authentication from the `kismet_session` cookie; unauthenticated sockets
  rejected with `unauthorized`; `hello` event and `presence:ping` ack only (no product events).

**Member web app (`apps/web`)**

- Pages: register, login, verify-email (auto-verifies `?token=`), forgot/reset password,
  onboarding (photo, display name, bio, interests, languages, privacy), member Home, public
  profile `/u/:username`, settings (Account, Profile, Privacy, Sessions, Data & account),
  member shell with logout, route protection with onboarding redirect.
- Honest dev-mode notice: "Local development mode: no email was sent." with the dev link.
- Friendly loading, empty and error states; 12 web component tests (auth pages, public
  profile rendering/privacy, landing, style guide, not-found).

**Tests and tooling**

- API integration tests against embedded PostgreSQL 19 (`apps/api/src/__tests__/identity.test.ts`):
  registration validation, verify flow + reuse, duplicate-email/username, consent + audit,
  Origin rejection, CSRF, logout, session list/revoke/revoke-all, idle timeout, auth rate
  limit, reset flow + session revocation, password change, profile validation, visibility +
  private fields + block + hidden online status, avatar upload/serve/remove/validation,
  restriction enforcement, export, soft-delete, Socket.IO handshake auth.
- Self-contained local stack: `npm run stack:local` (embedded PostgreSQL migrated + seeded,
  API :4000 with console email, web :3000).
- Playwright E2E spec `e2e/auth-flow.spec.ts` with `npm run test:e2e` (global setup boots the
  stack; requires Playwright browser system dependencies).
- CI uses `npm ci` with the committed `package-lock.json`; Dockerfiles copy the lockfile.
- Docs updated: API, DATABASE, WEBSOCKET_EVENTS, SECURITY, PROJECT_STATUS, TESTING,
  CHANGELOG, `.env.example`; ADRs 0008–0011.

### Not done / not verified

- Passkeys/WebAuthn: **Planned** (schema table only; no endpoints or UI).
- SMTP transport not exercised against a real provider (no provider configured); local
  development uses the console transport and never claims delivery.
- Committed Playwright E2E spec could not be executed in the build sandbox (missing Chromium
  system libraries, no root); the same flow was executed in the hosted browser and passed.
- Docker Compose / Caddy / coturn / LiveKit still not executed (no container runtime);
  `docker-compose.yml` parsed/linted with a YAML parser only.

## [0.1.0] — 2026-12-18 — Phase 1: Foundation

### Added

**Brand**

- "The Crossing" logo mark, favicon, dark/light wordmarks, PNG app icons (16/32/48/180/192/512/1024).
- "Nocturne" design language: Ink/Cream/Ember/Tide/Iris + semantic tokens, Fraunces ×
  Instrument Sans × JetBrains Mono self-hosted fonts, motion/radius/shadow tokens.
- `brand/BRAND.md` and `scripts/generate-brand-assets.mjs` (`npm run brand:assets`).

**Monorepo**

- npm workspaces: `apps/web`, `apps/admin`, `apps/api`; packages `ui`, `shared`, `config`,
  `validation`, `database`, `auth`, `security`, `realtime`, `webrtc`, `matchmaking`,
  `messaging`, `moderation`.
- Strict TypeScript base config, ESLint 10 flat config, Prettier, shared scripts.

**Design system (`@kismet/ui`)**

- Button, Input, Textarea, Select, Field, Badge, PresenceDot, Avatar, Panel, Dialog, Menu,
  Toast (+ provider/hook), NavBar, ProfileCard, VideoTile, ChatPanel/ChatComposer/ChatMessage,
  Spinner, Skeleton, LoadingState, EmptyState, ErrorState, KismetMark/KismetWordmark/KismetLogo.
- Landing page with live API status, `/styleguide` page, not-found page.
- Separate admin console scaffold at `/admin/`.

**Database (`@kismet/database`)**

- Drizzle schema: 33 tables, 28 enums, 114 constraints (FKs with explicit delete behaviour,
  check constraints, partial unique indexes), indexes for queues/feeds.
- Initial SQL migration `0000_initial_schema.sql`, migrator, `db:generate`/`db:migrate`/
  `db:seed`/`db:verify` commands, idempotent demo seed, embedded PostgreSQL 19 test helper.

**API (`apps/api`)**

- Fastify 5 bootstrap: config loading, pino logs with redaction, helmet + Permissions-Policy,
  CORS allowlist, global rate limit, request ids, error envelope, Zod validation helper.
- `GET /healthz`, `GET /readyz`, `GET /api/v1/health[?verbose=true]`.
- Socket.IO gateway attached at `/socket.io` (transport only, no events yet).
- Graceful shutdown, optional Redis health check, tsup production bundle + `migrate-cli`.

**Shared libraries**

- Argon2id hashing/verify/rehash, password policy, session tokens (`@kismet/auth`).
- Origin allowlist, IP HMAC hashing, log redaction, Permissions-Policy (`@kismet/security`).
- Realtime envelope + channel helpers (`@kismet/realtime`).
- ICE servers, coturn HMAC credentials, relay policy, media constraints (`@kismet/webrtc`).
- Compatibility scoring, region rule, queue keys (`@kismet/matchmaking`).
- Message normalization, direct conversation key (`@kismet/messaging`).
- Report/priority/restriction taxonomy (`@kismet/moderation`).

**Infrastructure & docs**

- `infra/docker`: docker-compose (postgres, redis, coturn, migrate, api, web, admin, proxy,
  optional livekit profile), Dockerfiles, Caddy configs, coturn template, `.dockerignore`.
- Docs: README, AGENTS, PRD, ARCHITECTURE, PROJECT_STATUS, ROADMAP, SECURITY, PRIVACY,
  TRUST_AND_SAFETY, DATABASE, DEPLOYMENT, OPERATIONS, TESTING, API, WEBSOCKET_EVENTS, WEBRTC,
  CONTRIBUTING, CHANGELOG, BRAND.
- ADRs 0001–0007 (monorepo, backend framework, ORM, frontend/design system, SFU, TURN policy,
  age assurance boundary).
- GitHub Actions CI workflow.

**Tests**

- 15 workspaces, 19 test files, 158 tests (unit, component, API injection with real embedded
  PostgreSQL, database constraint/migration/seed tests).

### Not done / not verified

- Docker Compose stack, Caddy configs, coturn and LiveKit were not executed (Docker not
  available in the build environment).
- No product features yet: no authentication, video, matchmaking, messaging, rooms or
  moderation workflows (Phases 2–10).
- No `og:image` social card.
