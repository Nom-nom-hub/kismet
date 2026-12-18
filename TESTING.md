# Kismet Testing

## Running the checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test          # every workspace, sequentially via npm workspaces
npm run build
npm run check         # all of the above in order

npm run stack:local   # self-contained local stack for manual testing (see below)
npm run test:e2e      # Playwright browser flow (needs Playwright browser system deps)
```

Run one workspace: `npm run test -w @kismet/ui`, `npm run test -w @kismet/api`, etc.

### Local stack and browser testing

- `npm run stack:local` boots a throwaway embedded PostgreSQL 19 (migrated and seeded), the
  API on `http://localhost:4000` with `EMAIL_TRANSPORT=console`, the member web dev server on
  `http://localhost:3000`, and the separate admin console on `http://localhost:3001/admin/`.
  Demo member login is `mira@kismet.local` / `kismet-demo-password`; local staff logins
  (non-production seed only) are `moderator@kismet.local` and `admin@kismet.local` with the
  same demo password. Verification and reset links are not emailed; the UI shows them as
  "Local development mode: no email was sent." (also listed at `GET /api/v1/dev/inbox`).
- `npm run test:e2e` runs the Playwright specs (`e2e/admin-flow.spec.ts`, `e2e/safety-flow.spec.ts`,
  `e2e/auth-flow.spec.ts`, `e2e/call-flow.spec.ts`, `e2e/match-flow.spec.ts`, etc.) against the
  same embedded stack. `e2e/global-setup.ts` calls `startStack()` (`e2e/stack.ts`) to boot it
  and waits for API + web + admin, then `global-teardown.ts` stops child processes and the
  database. It needs Playwright's Chromium and its system libraries
  (`npx playwright install --with-deps chromium`).
- `npm run screenshots` (`e2e/screenshots.ts`) boots the same stack and captures the member
  screens; `npm run screenshots:admin` (`e2e/screenshots-admin.ts`) captures the admin console
  screens at 1440×900 plus 1920×1080 wide views into `docs/screenshots/phase-8/`.
- The local stack has no TURN relay, so it sets `ICE_TRANSPORT_POLICY=all` with empty
  `STUN_URLS`/`TURN_URLS`. The product default is `relay`; relayed calls need a TURN server.

## Test stack

- **Vitest 5** across all workspaces; tests live in `src/__tests__/`.
- **React**: Testing Library + user-event + jest-dom under jsdom (UI package and web/admin apps).
- **API**: Fastify `app.inject()` against the real app factory (`buildApp`) — no network port
  needed. Uses a real embedded PostgreSQL for readiness and identity tests and real `ioredis`
  clients pointed at closed ports for the Redis-unavailable path. The identity suite also
  listens on an ephemeral port to test real Engine.IO/Socket.IO polling handshakes.
- **Identity integration suite**: `apps/api/src/__tests__/identity.test.ts` seeds the demo
  data once (16 interests), registers members through the real HTTP endpoints and asserts on
  responses, cookies, session rows, audit rows and stored avatar files. `apps/api/vitest.config.ts`
  raises the per-test timeout to 30 s because Argon2id hashing and embedded PostgreSQL are real.
- **Database**: `startEmbeddedDatabase()` boots a real, throwaway **PostgreSQL 19** server from
  the `embedded-postgres` dev dependency, applies the actual SQL migrations with Drizzle's
  migrator, runs seed and constraint tests, then stops and removes the data directory. No
  Docker, no system Postgres, no mocks of the database.
- **No external services** are called by tests. Web tests stub `fetch` only to simulate the
  API being up or unreachable.

## What is covered in Phase 1

| Workspace             | Tests | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kismet/shared`      | 7     | Brand constants, success/error envelope builders and guards, HTTP status map, limits, username pattern                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@kismet/moderation`  | 5     | Category uniqueness, directive categories, default priorities, escalation, unknown-category guard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `@kismet/messaging`   | 8     | Message normalization (empty, control chars, blank lines, code-point length), direct key symmetry/validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@kismet/auth`        | 14    | Argon2id hash format/verify/wrong password/malformed hash/salting/rehash detection; password policy; session token entropy, hashing, constant-time compare, expiry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `@kismet/security`    | 8     | Origin allowlist (exact, lookalike, wildcard, junk), HMAC IP hashing, redaction paths + recursive redactor, permissions policy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `@kismet/realtime`    | 6     | Envelope schema accept/reject, readable issues, UUID-validated channel names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@kismet/webrtc`      | 7     | ICE server building/dedupe/credential requirement, relay policy resolution, coturn HMAC credential format/sanitization/TTL validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `@kismet/matchmaking` | 8     | Symmetric compatibility score, reasons, signal toggles, normalization, region rule, queue key validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `@kismet/config`      | 11    | Server defaults/parsing, error reporting without values, URL validation, TURN secret requirement, LiveKit credential requirement, production hardening; client defaults, empty same-origin base, URL building, invalid URL rejection                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `@kismet/validation`  | 22    | Username/display name/email/password/bio/uuid/pagination/health query/report schemas incl. cross-field rules and issue formatting                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `@kismet/database`    | 11    | 33 tables + required names, migration journal + re-run no-op, health ok/fail, seed counts + idempotency, unique/format/check/FK constraints, canonical friendship index, direct-key and body-length checks, room/event/restriction checks, cascade delete + message sender `SET NULL`, unread index query                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `@kismet/ui`          | 32    | Button, Input/Textarea/Select, Badge/PresenceDot, Avatar initials/image, Panel, Dialog (open/Escape/overlay/focus restore/actions), Menu (select/arrows/Escape/outside click), Toast (show/dismiss/auto-dismiss/provider guard), NavBar, ProfileCard, VideoTile (states, camera off, video element, quality, muted), ChatComposer (send/Enter/Shift+Enter/disabled), ChatPanel, Spinner/Skeleton/Loading/Empty/Error states, brand components, `cn`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `@kismet/api`         | 32    | Phase 1: error helper unit tests (5); injected requests: liveness, API health, verbose checks with real PostgreSQL, readiness 200/503 (DB down, Redis down), validation 400 envelope + request id echo, unsafe request-id rejection, 404 envelope, security headers + CORS allow/deny + preflight + no-store, rate limit 429 envelope (8). Phase 2 (`identity.test.ts`, 19): registration validation (underage, missing consent, weak/common password, reserved username), verify flow + token reuse, generic duplicate-email 201 + duplicate username 409, consent/age columns + audit rows, Origin rejection, CSRF double-submit, logout, session list/revoke one/revoke-all, idle timeout revocation, auth route rate limit, password reset single-use + session revocation, password change revoking other sessions, profile validation + interests/languages, visibility rules (members/private/friends/public) + private-field absence + block + hidden online status, avatar upload/serve/remove + type/readability/size checks, suspension/ban/status enforcement revoking sessions and blocking login, export without secrets, soft-delete/anonymise, Socket.IO handshake auth |
| `@kismet/web`         | 12    | Phase 1: landing renders brand promise + real health call/status, API unreachable state, style guide renders live components, not-found route (4). Phase 2 (`identity.test.tsx`, 8): guest redirect from protected route, generic login error, unverified-email resend link, email verification from URL token, registration blocked without consent/age checkboxes, forgot-password honest dev-mode notice + dev link, public profile renders allowlisted fields only, neutral empty state on 404 (4)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@kismet/admin`       | 7     | Staff sign-in screen for unauthenticated visitors; moderator overview with real queue data; role-denied metrics screen; router base-path/params helpers; admin permission matrix; formatting/status helpers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Totals (Phase 3, 2026-12-18): **15 workspaces, 22 test files, 214 tests** — `npm run test`
passed (exit 0). (`@kismet/api` 49, `@kismet/web` 23, `@kismet/config` 12, `@kismet/database`
11; other workspaces as above.)

## Manual verification done in Phase 1

- `npm run db:migrate`, `db:seed`, `db:verify` against an embedded PostgreSQL instance.
- Started the API from source and from the bundled production build; exercised `/healthz`,
  `/readyz`, `/api/v1/health?verbose=true`, invalid query (400), unknown route (404), CORS
  allowed/denied, Socket.IO polling handshake, HSTS header in production mode.
- Opened the web app in a real browser: landing page (full page) and style guide sections
  (brand, controls, profile, video tiles) were rendered and reviewed as screenshots; the live
  API pill showed `API ok · v0.1.0 · development` via the Vite same-origin proxy.

## Phase 2 verification

- **Automated (passed locally)**: `npm run test` — API identity integration suite against real
  embedded PostgreSQL 19 (listed above) and web component tests.
- **Browser flow (committed, not run in the build sandbox)**: `e2e/auth-flow.spec.ts` covers
  register → verify email (dev link) → login → onboarding → public profile → edit profile →
  save → logout → protected-route redirect → second login → logout → wrong password error.
  The spec is committed with `playwright.config.ts`, `e2e/global-setup.ts`,
  `e2e/global-teardown.ts` and `e2e/stack.ts`. In the build sandbox `npx playwright install
chromium` downloaded the browser, but launching it failed with
  `error while loading shared libraries: libglib-2.0.so.0` and there is no root to install
  system packages, so the spec was **not executed here**. The identical flow was executed
  manually against the running stack in the hosted cloud browser (`preview_playwright`) and
  passed, including screenshots of the public profile and profile settings pages.
- **Manual**: `npm run stack:local` boots embedded PostgreSQL + API + web; demo login
  `mira@kismet.local` / `kismet-demo-password`; console email links appear in the UI and at
  `GET /api/v1/dev/inbox`.
- **Not exercised**: SMTP transport against a real provider, Compose/Docker stack.

## Phase 3 verification

- **Automated (run locally, exit 0)**: `npm run test` — 15 workspaces, 214 tests. New:
  `apps/api/src/__tests__/signaling.test.ts` (17 tests: real Socket.IO clients + real
  embedded PostgreSQL for handshake/session checks, payload validation, participant and role
  authorization, state and busy rules, invite/accept/reject/cancel/hangup, ICE relay, rate
  limits, session revocation/expiry ending a call, disconnect grace, `call.active` restore,
  and `GET /api/v1/rtc/ice-servers` policy + HMAC credentials + label hashing + no-store +
  unauthenticated 401). `apps/web/src/__tests__/call-engine.test.ts` (11 tests: reducer and
  engine with fake peer connections/streams — permission denial, caller/callee negotiation,
  ICE queue, mute/camera, rejection/hangup/remote end, ICE restart and give-up, refresh
  restore, device switch and unplug fallback, socket loss). `@kismet/config` (12),
  `@kismet/webrtc` (7) updated for the relay default and the production TURN requirement.
- **Unit-level only in the sandbox**: the call engine tests use fake `RTCPeerConnection` and
  media streams. They prove state handling, not media flow.
- **Browser end-to-end**: `e2e/call-flow.spec.ts` runs two Chromium contexts with
  `--use-fake-device-for-media-stream` and `--use-fake-ui-for-media-stream` against the local
  stack; it asserts a real peer connection connects (remote video has frames on both sides),
  mute/camera toggles, camera switch, hang up, declined call and a page refresh mid-call.
  The build sandbox still cannot launch Chromium (missing system libraries, no root), so
  this spec is executed in the CI `e2e` job (`npx playwright install --with-deps chromium` +
  `npm run test:e2e`). Results are recorded in [PROJECT_STATUS.md](PROJECT_STATUS.md).
- **Not run anywhere yet**: a relayed call through a real TURN server, TLS TURN, and the
  Compose stack (no Docker / TURN server here).
- **Screenshots**: `npm run screenshots` ran on a Linux CI runner against the local stack;
  the hosted preview browser in the build session could not reach localhost.

## Phase 4 verification

- **Unit (`packages/matchmaking`).** Scoring weights/symmetry, timezone closeness, region rules,
  mutual optional filters, widening, recently-met avoidance tiers and escalating penalty, FIFO
  fairness, queue estimate and call-end → outcome mapping (24 tests).
- **Web unit (`apps/web`).** `match-engine.test.ts` covers the matchmaking reducer: queue
  position/wait, no-match, matched handoff, ended outcomes, timeout, error, reconnect, leave.
- **API integration (`apps/api/src/__tests__/matchmaking.test.ts`, real Socket.IO + real
  embedded PostgreSQL).** Join/queued/status/leave; duplicate join and matched-again rejected
  with `CONFLICT`; matched payloads carry match/call id, role, peer card, shared interests and
  common language and contain no email/password; linked `calls` row is reused; topic filter
  waits honestly and emits `no_match`; auto-widen; queue timeout; skip ends match/call as
  `skipped`, requeues, enforces the daily limit with `RATE_LIMITED`; hangup → `completed`;
  unrecovered disconnect → `peer_left` with peer notification; reconnect within grace restores
  match and call; blocks enforced both ways; restricted/suspended accounts refused; TTL
  sweeper expires a stale match.
- **Concurrency (same file).** 12 members join concurrently against real embedded PostgreSQL
  (pool of 8): exactly 6 matches, no self-match, no duplicate participant, no double queue,
  6 active calls; two concurrent joins for one member yield one success and one
  `ALREADY_QUEUED`; a concurrent blocked pair never matches. The Redis distributed lock path is
  **not exercised** in this sandbox (no Redis server).
- **Browser E2E.** `e2e/match-flow.spec.ts`: two Chromium contexts press Start matching on the
  match page (one via the Home entry point), see queued state, get matched, accept the
  automatic call invitation, connect with live video frames and hang up. Runs in the CI `e2e`
  job; results are in [PROJECT_STATUS.md](PROJECT_STATUS.md).
- **Not run here:** Redis-backed coordination against a real Redis server, multi-replica
  sweeper behavior, and real TURN/relay calls (unchanged from Phase 3). Chromium cannot launch
  in this sandbox, so Playwright runs only on CI.

## Not covered yet (and how later phases test it)

- **Passkeys/WebAuthn** (planned): unit + integration tests for challenge/verify and browser
  tests with a virtual authenticator when the feature is built.
- **Realtime & WebRTC relay path** (Phase 3 follow-up): a relayed call through real TURN
  (coturn in Compose, TLS TURN), network interruption on a real network; camera/mic denial in
  a real browser with a denied permission prompt (covered by engine tests today).
- **Matchmaking concurrency** (Phase 4): concurrent queue tests (many users joining/skipping
  simultaneously against Redis) proving no duplicate or invalid matches.
- **Messaging delivery, blocks, notifications** (Phase 5): integration tests for authz and
  block enforcement; realtime delivery tests.
- **Rooms/SFU** (Phase 6): token scoping, membership authz, capacity, reconnect; load tests
  for concurrent rooms.
- **Moderation/admin** (Phases 7–8): workflow integration tests, RBAC matrix tests, audit-log
  assertions for every privileged action.
- **Accessibility**: keyboard-only walkthrough and automated axe checks on every screen
  (Phase 10; the design system is built with keyboard support and focus management now).
- **Load**: matchmaking concurrency, WebSocket connection counts, message fan-out, auth rate.
- **CI**: `.github/workflows/ci.yml` runs `npm ci`, format:check, lint, typecheck, test and
  build on every push and pull request to `main` (Node 24). The latest observed run result is
  recorded in [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Writing tests — conventions

- Put tests in `src/__tests__/<name>.test.ts(x)` inside the workspace that owns the code.
- React tests: import `@testing-library/jest-dom/vitest` setup via the workspace `vitest.config.ts`
  (jsdom + `src/test/setup.ts` that calls `cleanup()` after each test).
- Database/API integration tests: use `startEmbeddedDatabase()` from
  `@kismet/database/testing` and `runMigrations(pool)` from `@kismet/database/migrator` in
  `beforeAll` with a generous timeout (120 s); always stop the database in `afterAll`.
- Do not mock the database when a real embedded PostgreSQL can prove the behaviour. Do not
  stub an external service and call it verified.
- Prefer accessible queries (`getByRole`, `getByLabelText`) over test ids.

## Phase 5 social layer tests

- `apps/api/src/__tests__/social.test.ts` (15 tests) runs the real API against embedded
  PostgreSQL and seeds, covering: friend state machine (request/accept/decline/cancel/remove
  plus duplicate/self validation), friend request and DM policy defaults/enforcement, block
  enforcement across profiles, requests, lists, discovery, suggestions and conversations,
  suggestions with privacy/blocks, mutual-friend privacy, messaging participant authorization
  (non-participant rejected on read/send/read-receipt/reaction/delete/report), cursor
  pagination, unread counts, read receipts, reactions, soft delete, reports, message
  normalization/limits/XSS-safe text, notification creation/coalescing/preferences/read-all
  and security notifications, discovery filters (search, interest, language, country,
  timezone, online, pagination) and privacy-leak assertions, discovery restrictions and
  trending/meta stats, recently met recording via a real accepted call over Socket.IO,
  recently-met privacy hide/clear/reconnect invite/block, and Socket.IO delivery tests
  (message delivery to participants only, typing ephemeral with no row growth, read receipt
  relay, notification push, invalid payload rejection, blocked and non-participant rejection).
- `e2e/social-flow.spec.ts` uses two browser contexts on CI: discovery search finds a member,
  friend request/accept, real-time DM delivery without refresh, unread badges (conversation
  and navigation) and clearing, read receipt, and blocking from a conversation stopping
  further messages.
- Screenshots for Phase 5 are captured by `npm run screenshots` into
  `docs/screenshots/phase-5/` at phone (390×844) and laptop (1440×900) sizes on CI.
- Run focused locally: `npx vitest run apps/api/src/__tests__/social.test.ts` and
  `npm run test --workspace=@kismet/database`.

## Phase 6 — rooms, group video boundary, events and invites

Local sandbox checks (run and passing):

- `npm run format`, `npm run lint` (0 errors), `npm run typecheck`, `npm run build`.
- `npm run test` — **278 tests / 27 files** across the workspace, including:
  - `apps/api/src/__tests__/rooms.test.ts` — **10 integration tests** on real embedded
    PostgreSQL: room CRUD and discovery privacy, join policies and approval flow, capacity,
    kick/ban/unban and owner protection, role permissions, private/invite-only hiding, block
    and room-ban enforcement, live room chat and rejection of non-members/blocked/banned
    members, event create/RSVP/capacity/cancel/reminder sweep, invite link expiry, max uses
    and revocation, username invites, and the Socket.IO room controller (state sync, host
    actions, chat authorization).
  - `apps/api/src/__tests__/livekit.test.ts` — **4 unit tests**: token grants for host vs
    participant (identity, namespaced room name, `roomAdmin` only for privileged roles,
    `canPublishData: false`, expiry), unconfigured adapter behavior (no token, empty public
    config), no secret leakage into the token or public config, and deterministic room
    naming.
  - `@kismet/database` — **11 tests** including migration count (38 tables, `0005` applied).
  - Existing API, realtime, webrtc, matchmaking, validation, shared and web tests all pass.
- Playwright (must run on CI; local Chromium unavailable): existing 8 tests plus new
  `e2e/room-flow.spec.ts` (2 tests) — create a public room in the UI, honest unconfigured
  group video panel + token endpoint 503 (token minting covered by `livekit.test.ts`),
  second user discovers and joins, real-time room chat both ways, kick and room close
  notices/redirect, private room hidden from discovery/direct access, invite-only room joined
  via link invite, capacity indicator.

Run only on CI:

- `npm run test:e2e` / Playwright room flow (needs Chromium and the local stack).
- `npm run screenshots` — writes Phase 6 screens (`rooms-discovery`, `room-page`,
  `room-video-unconfigured`, `events-list`, `event-page` plus existing screens) to
  `docs/screenshots/phase-6/` at phone and laptop sizes.

Not run / requires external setup:

- Real LiveKit media connection and LiveKit admin API calls (no LiveKit server or Docker in
  the sandbox). The Compose `livekit` profile is provided but was not started here. See
  [GROUP_VIDEO.md](docs/GROUP_VIDEO.md).
- Docker Compose stack validation (`docker compose config`).

## Phase 7 — trust and safety

Local sandbox checks (run and passing): `npm run format`, `npm run lint` (0 errors), `npm run
typecheck`, `npm run test` (**285 tests** across the workspace), `npm run build`.

- `apps/api/src/__tests__/safety.test.ts` — **7 integration tests** on real embedded
  PostgreSQL: report → moderation case with evidence refs, notes, assignment, enforced
  lifecycle transitions (including close needing resolution and closed terminal), message
  report through the trust service, block enforcement on discovery/DM/room/call, feature
  restriction enforcement on messaging/discovery/rooms/calls/matchmaking, appeal
  uphold/overturn restoring access, suspension login + feature denial, audit log writes and
  moderator-only access, honest unconfigured age assurance, 18+ birthday validation, production
  rejection of the test adapter and test-adapter check recording.
- `apps/api/src/__tests__/identity.test.ts` — updated restriction expectations: suspended and
  banned accounts keep HTTP access to the safety centre and login.
- `@kismet/database` — migration count updated to **40 tables** (`0006_safety_phase7.sql`
  adds `appeals` and `age_assurance_checks`).
- `e2e/safety-flow.spec.ts` — Playwright browser flow (run on CI only): report from a
  profile, blocked list in settings, discovery exclusion after block, restriction banner and
  appeal submission for a restricted member. It inserts a throwaway restriction fixture into
  `test-results/e2e-db-url.txt` (gitignored).
- `npm run screenshots` writes Phase 7 screens to `docs/screenshots/phase-7/` at 390×844 and
  1440×900 on CI.

Not run / requires external setup:

- Real age-assurance provider (no provider configured; `AGE_ASSURANCE_PROVIDER=none` is the
  honest default; the test adapter is covered by integration tests).
- Moderator/admin UI (delivered in Phase 8 below).
- Local Chromium/Playwright (runs on GitHub Actions).

## Phase 8 — admin console

Local sandbox checks (run and passing): `npm run format`, `npm run format:check`,
`npm run lint` (0 errors), `npm run typecheck`, `npm run test` (all workspaces), `npm run build`.
The admin Vite dev server was also checked to serve `/admin/`, `/admin/cases`, deep case
paths and `/admin/metrics` with the SPA entry. Chromium/Playwright could not run locally.

- `apps/api/src/__tests__/admin.test.ts` — **8 integration tests** on real embedded PostgreSQL:
  staff login vs member denial, separate admin cookies, member/admin cookie isolation, CSRF
  requirement, audit writes for login/failure/denial/logout, **every admin route** returning
  401 without an admin session or with only a member cookie, moderator 403 on admin-only
  routes (`metrics:read`, `oversight:write`), session revocation after staff role loss, case
  queue filters + assign/note/transition/enforce/lift/close workflow + audit filters, appeal
  detail with original case/restriction, uphold and overturn restored state, user search and
  detail with profile/restriction/cases/audits, rooms/events oversight and admin-only
  close/cancel with audit and event cancellation, real metrics counts and honest health
  (`redis: skipped`, age provider `none`, LiveKit off).
- `@kismet/database` — migration count updated to **41 tables** (`0007_admin_sessions.sql`),
  staff seed count updated to 5 users outside production, and `isStaffSeedAllowed` production
  guard assertions.
- `@kismet/admin` — **7 tests**: unauthenticated staff sign-in screen, moderator overview with
  real queue data, role-denied metrics screen, base-path router helpers, permission matrix,
  formatting helpers.
- `e2e/admin-flow.spec.ts` — Playwright browser flow (run on CI only): member denied at staff
  sign-in, moderator signs in, opens the seeded case from the queue, assigns to self, adds a
  note, applies a feature restriction, closes with a resolution, opens the seeded appeal
  fixture, checks original case/restriction, overturns with a reason and sees the restored
  banner, verifies the restriction row was lifted by the moderator, opens `/admin/metrics`
  and sees the role-denied screen, then filters the audit log by actor/action. Fixtures and
  seeded case mutations are cleaned up in `finally`.
- `npm run screenshots:admin` writes Phase 8 screens to `docs/screenshots/phase-8/` at
  1440×900 plus 1920×1080 wide overview and case detail views.
- Phase 9 advanced product tests: `apps/api/src/__tests__/advanced.test.ts` (circles join
  rules/roles/feed/privacy/blocks/linking/reporting, interest discovery and mutual signals,
  reputation breakdown/feedback/badges/good standing/helpful reports, prompts and
  preferences, activities/favorites/language exchange, advanced matching preference),
  `packages/matchmaking/src/__tests__/advanced.test.ts` (weights, normalization, FIFO window,
  avoidance), `packages/validation/src/__tests__/advanced.test.ts`, web
  `apps/web/src/__tests__/advanced.test.tsx` (PromptDeck loading/cycling/error), Playwright
  `e2e/advanced-flow.spec.ts` and `npm run screenshots:phase9` → `docs/screenshots/phase-9/`.

Not run / requires external setup:

- Local Chromium/Playwright and screenshot capture (run on GitHub Actions).
- Real LiveKit room end on admin room close (no LiveKit/SFU in the sandbox; adapter call is
  best-effort and covered only by unconfigured/boundary tests), real SMTP and real age
  provider still not configured.
- Role-management UI/API (not in Phase 8 scope; no endpoint exists).

## Phase 10 production-readiness tests and drills

- `apps/api/src/__tests__/production.test.ts` (5 tests): per-account login backoff (lock after
  5 failures, 429 `RATE_LIMITED` with retry hint, key is a hash not the email, success clears
  it), `/metrics` content + no member data + `METRICS_TOKEN` 401/200 with timing-safe bearer,
  retention cleanup against embedded PostgreSQL (expired session, verification token,
  notification, stale login row, expired invitation; idempotent second run), error-tracking
  webhook payload (no token/query/cookie), and metrics with a cookie session containing no
  member data.
- `packages/security/src/__tests__/security.test.ts` adds safe log-field tests (drops query
  strings, IPs, cookies, headers).
- `packages/database/src/__tests__/database.test.ts` updated to 57 tables (adds `login_attempts`)
  and audits core lookup/cleanup indexes.
- `e2e/a11y-flow.spec.ts` (4 Playwright tests, run on CI): skip link first in tab order and
  moving focus to `main`, labelled login fields + alert, member home landmarks + visible
  keyboard focus outline, `prefers-reduced-motion` honored and images have `alt`.
- Load baseline: `npm run load:smoke -- --out docs/PHASE10_LOAD_REPORT.json` — real HTTP,
  Socket.IO and embedded PostgreSQL; results and limits in
  [docs/PHASE10_LOAD_REPORT.md](docs/PHASE10_LOAD_REPORT.md).
- Backup/restore drill: `npx tsx scripts/verify-backup-restore.ts` — real backup, fresh
  database restore, 57 tables / 104 rows compared, sequence reset verified.
- Run the full local check with `npm run check` (includes the Phase 10 suites above).

Not run locally: Docker/Compose/Caddy/coturn/LiveKit topologies, real SMTP/TURN/SFU/age
provider, Chromium/Playwright (CI only), Firefox/WebKit/mobile browsers (manual matrix in
[docs/BROWSER_SUPPORT.md](docs/BROWSER_SUPPORT.md)).
