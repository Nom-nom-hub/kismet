# Kismet — Project Status

Last updated: 2026-12-18 · Version 0.10.0 · **Phase 10 — Production readiness: implemented, tested locally and pushed to `main`; CI verification recorded in the Phase 10 snapshot below**

Legend: **Implemented** = code exists · **Tested** = covered by passing automated tests that
were actually run · **Partial** = some real functionality, not complete · **Planned** = not
built · **Blocked** = waiting on external input · **Requires external configuration** = code
boundary exists but needs credentials/services to function.

Nothing below is marked tested unless it was actually run. The build sandbox has no Docker and
no TURN server, and its Chromium cannot launch (missing system libraries, no root), so
Chromium-based browser tests and the relay path are run on GitHub Actions runners.

## Phase 10 verification snapshot (2026-12-18)

- **Local sandbox checks run and passed**: `npm run format`, `npm run lint` (0 errors, 11
  pre-existing warnings), `npm run typecheck`, `npm run test` (326 tests across all
  workspaces; Phase 9 was 319), `npm run build`. New/changed tests: `apps/api/src/__tests__/
production.test.ts` (5: login backoff + hash-only key + clear on success, `/metrics` format
  - member-data exclusion + token 401/200, cleanup of expired sessions/tokens/notifications/
    stale logins/expired invitations + idempotency, error-tracker webhook payload without
    PII), `packages/security` safe log-field tests (+1), database index-audit test (+1, 57
    tables with `login_attempts` and migration `0009` applied on embedded PostgreSQL).
- **Load baseline measured**: `npx tsx load/load-smoke.ts --out docs/PHASE10_LOAD_REPORT.json`
  ran all 7 scenarios with 0 errors against real Fastify + Socket.IO + embedded PostgreSQL:
  40 concurrent logins 101.7 req/s (p50 168 ms, p95 314 ms); 300 authenticated reads at
  concurrency 25 496.1 req/s (p50 48 ms, p95 69 ms); 24 concurrent WebSocket connects p95
  56 ms and `/metrics` gauge 24; 8 concurrent matchmaking joins → 4 pairs in 77 ms; 60 direct
  messages 124/s with p50 7 ms delivery; 5 concurrent room joins + 40 room messages 184/s;
  call signaling invite/accept/offer/answer/20 ICE/hangup all successful (ICE p95 2.1 ms).
  Single-process/no-Redis baseline; limits and methods in
  [docs/PHASE10_LOAD_REPORT.md](docs/PHASE10_LOAD_REPORT.md).
- **Backup/restore drill executed and passed**: `npx tsx scripts/verify-backup-restore.ts`
  backed up a migrated + seeded embedded PostgreSQL (57 tables, 104 rows, 5846 bytes gzip),
  restored into a fresh database in one transaction, verified equal counts, and inserted a
  new session row to prove sequences reset.
- **Push/CI/screenshots**: Phase 10 code pushed to `main` at
  `f21ed14a55ba86e38ed866dec5f45dcb2076347b`. GitHub Actions CI run `50312581944` on
  `fe081832e085331c356894cbdbf972b7152edb89` passed the Playwright job with all 17 tests
  (13 existing + 4 new `e2e/a11y-flow.spec.ts` tests); its check job stopped at Prettier
  for `e2e/screenshots-phase10.ts` and `PROJECT_STATUS.md`, fixed in the follow-up docs
  commit whose CI run checks format/lint/typecheck/test (326 tests)/build. Screenshots:
  GitHub Actions run `50312591075` (`Phase 10 screenshots`) ran `npm run screenshots:phase10`
  and committed six PNGs (three screens at phone 390x844 and laptop 1440x900) plus the
  README into `docs/screenshots/phase-10/` at commit
  `63fc87355e76ca06d3afa337b81f5350da0355f9`. Temporary sync and screenshot workflows
  were removed; `.github/workflows/ci.yml` is the only workflow kept on `main`.
- **Not run here**: Docker/Compose production topology, Caddy TLS proxy, coturn, LiveKit
  server, real SMTP/TURN/SFU/age-assurance provider, Chromium/Playwright locally (no local
  Chromium; CI runs the Playwright suite including `e2e/a11y-flow.spec.ts`, expected 17
  tests), Firefox/WebKit/mobile browsers. No external spending; no model vendor names.

## Phase 10 summary — production readiness

Legend as above. Status of each Phase 10 area:

- **Security review and fixes — Implemented + tested (real fixes)**. Audit/fixes: per-account
  login backoff in PostgreSQL (`login_attempts`, migration `0009`, exponential lock, 429 with
  retry hint, successful login clears, audit event); Redis-backed rate-limit store when
  `REDIS_URL` is set (with `skipOnError` so a Redis outage degrades to allow + `/readyz` fail
  instead of breaking all requests); safe request/response log serializers (no query strings,
  raw IPs, cookies or headers); CSP + COOP/CORP/Permissions-Policy/HSTS in Caddy configs;
  retention cleanup; optional metrics/error hooks with no PII. Existing auth/session/CSRF/
  origin, WebSocket auth/authz, room/circle/event access, admin RBAC, validation and upload
  controls verified by the existing suites. Full detail and honest remaining limitations in
  [SECURITY.md](SECURITY.md).
- **Performance/load and indexes — Implemented + measured locally**. `load/load-smoke.ts`
  covers auth, authenticated reads, concurrent WS connections, concurrent matchmaking,
  direct message delivery, room membership/chat and signaling; results in
  [docs/PHASE10_LOAD_REPORT.md](docs/PHASE10_LOAD_REPORT.md). Key indexes audited in
  `database.test.ts`. Limits: single-node/orphan-free baseline only; Redis/multi-replica,
  TURN/SFU bandwidth and large-data query plans were not load-tested.
- **Browser compatibility and accessibility — Partial (fixes + automated Chromium checks on
  CI; manual matrix pending)**. Skip link first tab stop on landing/auth/public/member/404
  layouts, `main` landmarks, labelled forms, visible focus ring and reduced-motion verified
  by code review and `e2e/a11y-flow.spec.ts` (4 tests, run on CI). Browser matrix in
  [docs/BROWSER_SUPPORT.md](docs/BROWSER_SUPPORT.md); Firefox/WebKit/Safari/mobile were not
  executed in the sandbox.
- **Deployment and operations — Implemented + reviewed; Docker/TLS topology not executed in
  sandbox**. Production Compose (`infra/docker/docker-compose.prod.yml`) with one-shot
  migrate, health checks, read-only API container, graceful shutdown, optional coturn/LiveKit
  profiles; `Caddyfile.prod` automatic TLS + HSTS; hardened API image; `.env.production.example`.
  Backup/restore scripts tested against real PostgreSQL; rollback, monitoring, alerting and
  incident runbooks in [DEPLOYMENT.md](DEPLOYMENT.md) and [OPERATIONS.md](OPERATIONS.md).
  Cost model in [docs/COST_MODEL.md](docs/COST_MODEL.md).
- **Docs review — Implemented**. README quickstart matches current commands (stack:local,
  db:cleanup, backup/restore, load:smoke); DEPLOYMENT, OPERATIONS, SECURITY, PRIVACY,
  TRUST_AND_SAFETY, TESTING, API, CHANGELOG and PROJECT_STATUS updated; external config list
  in `.env.production.example` and DEPLOYMENT §3.
- **Known limits introduced/remaining**: no dependency/SCA scanning or SAST in CI; no built-in
  dashboards/alerting backend; no zero-downtime blue/green orchestration (migrate gate +
  expand-contract policy documented); backup restore requires permission to set
  `session_replication_role` (use managed PITR otherwise); single API process owns sweepers;
  no VAPID/web push, object storage or real age-assurance provider; production Docker/Caddy
  configs still need first-run validation on a real host.

## Phase 9 verification snapshot (2026-12-18)

- Local sandbox checks run and passed: `npm run format`, `npm run format:check`,
  `npm run lint` (0 errors, 11 existing warnings), `npm run typecheck`, `npm run test`
  (319 tests across all workspaces), `npm run build`. Focused Phase 9 tests:
  `apps/api/src/__tests__/advanced.test.ts` (10 API integration tests on embedded
  PostgreSQL), `packages/matchmaking/src/__tests__/advanced.test.ts` (6 tests),
  `packages/validation/src/__tests__/advanced.test.ts` (3 tests), web
  `apps/web/src/__tests__/advanced.test.tsx` (2 tests), database tests (56 tables).
- Phase 9 code pushed to `main` at `cc6cdefb3e3cf51c87ae92fa9471e594d18999ff`.
  GitHub Actions CI run `50303153047` on `main` at `2814761123bd8a9beb497301ffa5f9ae2fb01dba`
  passed both jobs: format/lint/typecheck/test/build (319 tests) and the Playwright e2e job
  (13 tests, including `e2e/advanced-flow.spec.ts`: circles create/join/feed, interest
  discovery, shared-interest signal, prompts and preferences, daily prompt on Home,
  activity favorite and language exchange, reputation breakdown and positive feedback,
  advanced matching opt-in persistence).
- Screenshots: GitHub Actions run `50301499780` (`Phase 9 screenshots`) ran
  `npm run screenshots:phase9` and committed 16 PNGs (eight screens at phone 390×844 and
  laptop 1440×900) plus the README into `docs/screenshots/phase-9/` at commit
  `274cdd253488d747c2928dfe855807f18396ac63`. Temporary sync/screenshot workflows were
  removed after use; `ci.yml` is the only workflow kept on `main`. The final docs commit
  with this status update is checked by CI on `main`.
- Not run here: Chromium/Playwright locally (no local Chromium), real LiveKit/TURN/SMTP/age
  provider (unchanged). Phase 9 adds no external services and spends nothing.

## Phase 9 summary — advanced product layer

All six features have real forward-only migration `0008_advanced_phase9.sql` (15 new tables,
56 total), API endpoints registered in `apps/api/src/routes/advanced.ts`, member-app screens
with loading/empty/error states and phone/laptop layouts, unit + API tests, and
`e2e/advanced-flow.spec.ts`. See `docs/adr/0018-advanced-product-layer.md` and
`docs/REPUTATION.md` for the exact rules and weights.

- **Circles** — **State**: **Implemented + API tested + browser flow on CI**. Member-created
  small groups with bounded size (`max_members` 3–25), join rules `open` / `request` /
  `invite`, owner/moderator/member roles, members-only discussion feed with posts and
  replies, linked rooms/events (`rooms.circle_id`, `events.circle_id`), `discoverable` and
  closed privacy controls, block enforcement, reporting through the existing safety report
  boundary. Members can leave; owners close the circle or remove members; owners/moderators
  answer join requests and invite members. UI at `/circles` and `/circles/:id`.
- **Interest discovery** — **State**: **Implemented + API tested + browser flow on CI**.
  Interests already on profiles and rooms, plus browse/search with counts, people/rooms/
  circles per interest, suggestions by shared interests, and `sharedInterests` mutual signals
  on public profiles for signed-in viewers. UI at `/interests` and on `/u/:username`.
- **Reputation / trust signals** — **State**: **Implemented + API tested + browser flow on
  CI**. Positive-only, idempotent ledger with transparent breakdown and documented rules:
  completed good conversations (+2, ≥60s), positive post-call feedback (+2), good standing
  periods (+1 per 30 days, max 12), helpful reports (+2 only when moderation acts). No rule
  subtracts points; no followers/likes/popularity; neutral feedback awards nothing; badges
  derive only from positive events. UI at `/reputation` with positive feedback on completed
  matches.
- **Conversation challenges / icebreakers** — **State**: **Implemented + API tested + browser
  flow on CI**. Seeded call, room and daily prompt decks, deterministic daily discovery
  prompt on Home (`/prompts/daily`), prompt panel in 1:1 calls and rooms, opt-in conversation
  preferences (topics + depth) that filter prompt depth. UI at `/prompts`, Home, room detail
  and call overlay.
- **Community activities** — **State**: **Implemented + API tested + browser flow on CI**.
  Seeded group activities, themed rooms, events and language exchange; deterministic daily
  discovery, favorites, and opt-in language exchange preference (native/learning languages).
  UI at `/activities`.
- **Advanced matching** — **State**: **Implemented + unit + API tested; opt-in preference
  browser-tested on CI; end-to-end pairing of two opted-in members verified by API test
  (not by a two-browser call)**. Opt-in preference
  (`PUT /api/v1/me/matching/advanced`); both members must opt in. Weights:
  `compatibility 0.6 + reputation 0.2 + sharedInterests 0.2`, reputation normalised by
  `min(1, points/20)`. Ranking reorders only the oldest 10 compatible candidates, keeping
  FIFO fairness, recently-met avoidance, blocks and restrictions intact. Pure helpers in
  `@kismet/matchmaking`; toggle on `/match`.
- **Screenshots** — **State**: **Captured on CI**.
  `npm run screenshots:phase9` (`e2e/screenshots-phase9.ts`) captured eight screens at
  phone 390×844 and laptop 1440×900 (16 PNGs) into `docs/screenshots/phase-9/`; README is
  included.

## Phase 8 verification snapshot (2026-12-18)

- Local sandbox checks run and passed: `npm run format`, `npm run format:check`,
  `npm run lint` (0 errors), `npm run typecheck`, `npm run test` (all workspaces), `npm run build`.
  The admin Vite dev server was checked to serve `/admin/` and deep SPA paths.
- Pending at the time of writing: push of the Phase 8 tree to `main`, GitHub Actions CI
  (format/lint/typecheck/test/build + Playwright including the new admin flow), and the
  Phase 8 screenshot capture workflow. This snapshot is updated after those complete.
- Not run here: Chromium/Playwright locally (no local Chromium), real LiveKit room end on
  admin room close (no LiveKit server), real SMTP/age provider (unchanged from Phase 7),
  Docker Compose/TURN/multi-replica limits still apply.

## Phase 8 summary — admin console

- **Separate admin app** — **State**: **Implemented; unit tests pass; browser flow and
  screenshots pending CI**. `@kismet/admin` (`apps/admin`) is its own Vite entry at `/admin/`
  with a history router, staff sign-in, sidebar shell, skip link, loading/empty/error states,
  role-denied screen, and responsive layout for 1440px laptop through 1920px wide desktops.
  Uses existing `@kismet/ui` tokens/components and React Query; never linked from member nav.
- **Admin auth and RBAC** — **State**: **Implemented + API tested**. Separate
  `admin_sessions` table and `kismet_admin_session` / `kismet_admin_csrf` cookies;
  `ADMIN_SESSION_TTL_HOURS` (12) and `ADMIN_SESSION_IDLE_TIMEOUT_MINUTES` (60); token/CSRF
  hashes only; role resolved from the database per request and sessions revoked on role loss;
  CSRF + Origin checks on mutations. Permissions in `@kismet/shared`: moderator gets
  moderation, appeals, users, oversight read and audit read; admin/super_admin add
  `oversight:write` and `metrics:read`. Seed staff accounts exist only outside production and
  are refused in production even with `SEED_ALLOW_PRODUCTION=true`; no default production
  credentials. See `docs/adr/0017-admin-roles-and-permissions.md`.
- **Moderation workspace** — **State**: **Implemented + API tested; browser flow on CI**.
  Case queue filters (status, priority, category, assigned), detail with evidence and notes,
  assign to me, status transitions, apply warning/feature limit/suspension/ban with reason and
  optional expiry, lift restriction, close with resolution. Every action uses the audited
  `/api/v1/admin/*` endpoints.
- **Appeals workspace** — **State**: **Implemented + API tested; browser flow on CI**.
  Appeal list with status filter, detail with member statement, original restriction and
  original case evidence/actions, uphold/overturn with reason, restored-state banner showing
  restriction lifted time and account status.
- **User management** — **State**: **Implemented + API tested**. Search by username, display
  name or email plus role/status filters; detail with profile, account status, active
  sessions, restriction history with reason-confirmed lift, cases as subject and related audit
  entries. Role/status editing is not offered because the API does not support it.
- **Rooms and events oversight** — **State**: **Implemented + API tested; live LiveKit room
  end not run**. Room/event lists with search and status filters, room members, event RSVPs;
  admins (only) can close rooms or cancel events with a required reason, which audits,
  cancels scheduled events / notifies RSVPs and emits realtime closure. Moderators have
  read-only oversight.
- **Metrics and health** — **State**: **Implemented + API tested**. Real PostgreSQL counts for
  users (total/active/suspended/new 7 days), active sessions, matches, calls, rooms (total/
  live/scheduled), events (total/upcoming), reports (total/open), cases (total/open), appeals
  backlog and active restrictions; database/Redis health checks; honest configuration flags
  (`AGE_ASSURANCE_PROVIDER=none`, `LIVEKIT_ENABLED=false`, Redis configured). Moderators see
  real queue figures they can access and an explicit note that metrics/health need admin.
- **Audit log viewer** — **State**: **Implemented + API tested**. Read-only table with actor,
  target, action (partial match), entity type and date range filters; actor username/role and
  JSON metadata; case writes now include `targetUserId` so target search finds them.
- **Tests and tooling** — **State**: **Implemented; local unit/integration tests pass;
  Playwright and screenshots pending CI**. `apps/api/src/__tests__/admin.test.ts` (8 tests:
  every route 401/403 matrix, separate cookies/CSRF, role-loss revocation, case workflow,
  appeal uphold/overturn, user detail, room close/event cancel, metrics/health, audit filters);
  admin app tests (7); database tests updated for 41 tables and 5 seeded users including
  staff-seed production guard; `e2e/admin-flow.spec.ts`; local stack starts admin on :3001;
  `npm run screenshots:admin`.

## Phase 7 verification snapshot (2026-12-18)

- Local sandbox checks run and passed: `npm run format`, `npm run lint` (0 errors, 5 existing
  fast-refresh warnings), `npm run typecheck`, `npm run test` (285 tests), `npm run build`;
  focused `apps/api/src/__tests__/safety.test.ts` (7 tests on embedded PostgreSQL) passed.
- Pushed to `main`: Phase 7 code tree at `aa01f5721543021eddd3f91f1650118a0013d3c9`.
  GitHub Actions CI run `50281706241` on that commit passed both jobs: format/lint/typecheck/
  test/build (285 tests) and the Playwright e2e job (11 tests, including `e2e/safety-flow.spec.ts`).
- Screenshots: GitHub Actions run `50282333599` (`Phase 7 screenshots`) ran `npm run screenshots`
  and committed phone (390×844) and laptop (1440×900) PNGs plus the README into
  `docs/screenshots/phase-7/` at commit `96e5ab2ff4c4d53112bdbd2278116e6ff4eb6cb1`.
- Temporary sync/screenshot workflows were removed after use; `ci.yml` is the only workflow
  kept on `main`. The final docs commit with this status update is checked by CI on `main`.
- Not run here: real age-assurance provider (none configured; `AGE_ASSURANCE_PROVIDER=none` is
  the honest default), moderator UI (Phase 8; API is tested), Chromium/Playwright locally (run
  on CI), and the existing Phase 6 live LiveKit, Docker Compose, TURN, SMTP and multi-replica
  limits below still apply.

## Phase 7 summary — trust and safety

- **Age assurance adapter** — **State**: **Implemented + Tested (unconfigured and test
  adapters); real provider requires external configuration**. `AgeAssuranceProvider` interface
  with honest `none` default (never returns verified, writes no verified check) and a
  deterministic `test` adapter rejected in production; self-declared 18+ birthday; every
  check recorded in `age_assurance_checks`; no automated video/audio age detection. Real
  provider requirements documented in ADR-0016 and the safety centre UI.
- **Blocks and reports** — **State**: **Implemented + Tested**. Block/unblock from profile,
  call overlay, room/event pages, discovery cards, DM conversations and settings; blocks
  enforced in discovery, profiles, messaging, friends, matchmaking eligibility, calls
  (`call.invite` and `call.accept`) and room join/invite/chat. Reports for users, messages,
  rooms, events and calls with categories and optional note; message reports reuse the same
  trust service and each report creates a moderation case.
- **Moderation cases** — **State**: **Implemented + Tested (API); moderator UI delivered in
  Phase 8**. Cases have status, priority, evidence references, reporter, subject, category,
  notes and assignment. Lifecycle transitions are enforced by `CASE_TRANSITIONS` and audited;
  moderator-only queue, detail, assign, note, transition, enforce, lift, appeal and audit-log
  endpoints exist.
- **Appeals** — **State**: **Implemented + Tested**. Restricted, suspended or banned members
  can submit an appeal and see status; moderators uphold or overturn with a reason; overturn
  lifts the linked restriction and restores access; both outcomes notify and audit.
- **Restrictions and enforcement** — **State**: **Implemented + Tested**. `warning`,
  `feature_restriction` (matchmaking, messaging, calls, rooms, discovery, events),
  `suspension`, `ban` with reason, expiry, lift and audit. Checked in auth/session and
  realtime paths; suspended/banned members keep HTTP access to the safety centre while
  realtime sockets close; users see active restrictions and expiry in the banner and safety
  centre.
- **Audit logs** — **State**: **Implemented + Tested**. Safety, moderation, appeal,
  restriction, block and sensitive account actions append audit rows; moderator-only
  `GET /api/v1/moderation/audit-logs`. DB-level append-only enforcement/retention remains
  future work.
- **Member safety UI** — **State**: **Implemented + browser-verified on CI**. `/safety` and
  `/settings/safety` safety centre (restriction notice, appeals form/status, blocked users,
  age-assurance gate, report history), shared report dialog from profile/discovery/room/event
  /call, restriction banner in the shell, unblock on profile and blocked list in settings;
  honest unconfigured age state. Design system tokens unchanged.
- **Docs** — **State**: **Complete**. `docs/adr/0016-age-assurance-adapter-and-moderation-model.md`,
  updated `TRUST_AND_SAFETY.md`, `API.md`, `TESTING.md`, `CHANGELOG.md`, `PROJECT_STATUS.md`
  and `docs/screenshots/phase-7/README.md`.

## Phase 6 verification snapshot (2026-12-18)

- Local sandbox checks run: `npm run format`, `npm run lint` (0 errors), `npm run typecheck`,
  `npm run test` (278 tests / 27 files), `npm run build`; focused
  `apps/api/src/__tests__/rooms.test.ts` (10 tests) and `livekit.test.ts` (4 tests) and
  `@kismet/database` (11 tests) passed.
- GitHub Actions CI on `main` has not run for Phase 6 yet (GitHub integration became
  unavailable before push). Expected jobs: format/lint/typecheck/test/build and Playwright
  (10 tests, including `e2e/room-flow.spec.ts`: room create, honest
  unconfigured LiveKit state + token 503, discover/join, realtime room chat, kick/close,
  private hidden, invite-only via invite link, capacity).
- Phase 6 screenshots have not been captured yet (no local Chromium); `docs/screenshots/phase-6/README.md`
  is prepared for a CI capture run. A temporary `.github/workflows/phase6-sync.yml` was committed
  to `main` in `4ace29de2c75ff92abe8bcbf828a9addf945edca` and still needs removal.
- Not run here: real LiveKit media connection/admin calls (no LiveKit server or Docker in the
  sandbox; Compose `livekit` profile not started), Docker Compose config validation, TURN/relay
  (no credentials), browser push (intentionally unbuilt, no VAPID), and multi-replica
  realtime/rate-limit fan-out.

## Phase 6 summary — communities, group video rooms, events and invites

- Rooms / communities — **State**: **Implemented + Tested**; **Notes**: public, private,
  invite-only and temporary rooms; create/edit/close/delete; category, tags, interests,
  language, capacity (default 12, max 100), visibility, join policy (open/approval/invite
  only), scheduled start, expiry; join requests approve/reject; leave, kick, ban, unban,
  promote/demote; owner cannot be kicked/banned/demoted; blocks and room bans enforced across
  discovery, join, invites and chat; server-side capacity/lock checks; expiry sweep ends
  temporary rooms and expires invitations. Integration tests on embedded PostgreSQL
  (`apps/api/src/__tests__/rooms.test.ts`, 10 tests).
- Discovery — **State**: **Implemented + Tested**; **Notes**: public rooms only with search
  and category/tag/language filters, upcoming public events and soonest event per room;
  private and invite-only rooms never listed and return 404 to non-members; blocked pairs
  hidden.
- Group video (LiveKit SFU) — **State**: **Implemented; token/boundary tested; live media not
  run**; **Notes**: `LiveKitAdapter` mints server-side tokens with `livekit-server-sdk`
  (namespaced room `kismet_room_<uuid>`, identity = user id, per-room grants, `roomAdmin`
  only for host/co-host/moderator, `canPublishData: false`, 2 h TTL, no secret to browser);
  unconfigured room detail + 503 token endpoint with honest message; real `livekit-client`
  room panel with participant tiles, active-speaker highlight, mic/camera toggles, device
  selection, connection state/quality, reconnection, capacity indicator, leave, host/mod
  controls (mute request, remove, lock, end) and room chat. Adapter tests
  `livekit.test.ts` (4 tests) verify grants, identity, scoping, unconfigured behavior and no
  secret leakage; Playwright asserts the honest unconfigured UI/503. Compose `livekit` profile
  and env vars documented in `docs/GROUP_VIDEO.md`. A real SFU media connection and LiveKit
  admin calls were not run here.
- Room chat — **State**: **Implemented + Tested**; **Notes**: room-scoped group conversation
  in the existing messaging tables, REST history/send and Socket.IO `room:message:send` →
  `room:message:new`; members only; non-members, blocked and banned users rejected;
  rate-limited.
- Socket.IO room state sync — **State**: **Implemented + Tested**; **Notes**:
  `room:subscribe`/`room:unsubscribe` with server-side access re-check; server events
  `room:state`, `room:updated`, `room:member_joined`, `room:member_left`, `room:closed`,
  `room:message:new`, `room:action`; roles and moderation are server-authoritative.
- Events — **State**: **Implemented + Tested**; **Notes**: events tied to rooms (or create a
  room with the event), title, description, start, duration, timezone, capacity, visibility;
  `going`/`interested`/`not_going` RSVPs with capacity enforcement; event list/detail pages,
  discovery and Home upcoming sections, "join room" when live; reminder sweeper notifies
  `going`/`interested` 15 minutes before start (`EVENT_REMINDER_LEAD_MINUTES`); cancellation
  notifies RSVPs (`event_cancelled`).
- Invites — **State**: **Implemented + Tested**; **Notes**: link tokens for private and
  invite-only rooms (SHA-256 at rest, returned once, expiry default 72 h / max 720 h, optional
  max uses 1–100, revocable) and username invites for friends; `room_invite` notifications;
  revoked/expired/used-up invites fail; creation rate-limited 20/hour.
- Frontend — **State**: **Implemented + browser-verified on CI**; **Notes**: `/rooms`,
  `/rooms/:id`, `/rooms/join/:token`, `/events`, `/events/:id`; Nocturne tokens unchanged;
  room, event and invite notifications labelled/linked; Home upcoming events and shortcuts;
  Playwright `e2e/room-flow.spec.ts` (2 tests) and screenshots in `docs/screenshots/phase-6/`
  run on CI.
- Docs — **State**: **Complete**; **Notes**: `docs/ROOMS.md`, `docs/GROUP_VIDEO.md`,
  `docs/adr/0015-livekit-sfu-token-security.md`, API.md, WEBSOCKET_EVENTS.md, DATABASE.md,
  TESTING.md, CHANGELOG.md (0.6.0), PROJECT_STATUS.md,
  `docs/screenshots/phase-6/README.md`.

## Phase 5 verification snapshot (2026-12-18)

- Local sandbox checks run: `npm run format`, `npm run lint` (0 errors, 4 existing
  fast-refresh warnings), `npm run typecheck`, `npm run test` (264 tests / 25 files),
  `npm run build`; focused `social.test.ts` (15 tests) and `@kismet/database` tests (11 tests)
  passed.
- GitHub Actions CI run `50248428350` on `main` passed both jobs: format/lint/typecheck/test/
  build and Playwright (8 tests, including `e2e/social-flow.spec.ts`: discovery search, friend
  accept, realtime DM without refresh, unread badges, read receipts, block stops messaging).
- Phase 5 screenshots were captured on CI into `docs/screenshots/phase-5/` (phone + laptop)
  with a README index; temporary workflows were removed.
- Not run here: Redis lock path (no Redis), TURN/relay (no credentials), browser push
  (intentionally unbuilt, no VAPID), and multi-replica realtime/rate-limit fan-out.

## Phase 5 summary — social layer

- Friends — **State**: **Implemented + Tested**; **Notes**: request/accept/decline/cancel/
  remove, block/unblock, friend list with presence, incoming/outgoing requests, suggestions
  (shared interests, language, country/timezone, recently met), mutual friends with visibility
  filtering, friend request policies. DB constraints: canonical pair unique partial index on
  pending/accepted, no-self checks, history rows for cancelled/declined.
- Blocks — **State**: **Implemented + Tested**; **Notes**: one-directional rows enforced
  both ways for contact on profile view (404), friend requests/suggestions (404), discovery
  (excluded), conversation lists (hidden), message send over REST and Socket.IO (403),
  recently met and reconnect invites; matchmaking already enforced blocks in Phase 4.
- Direct messages — **State**: **Implemented + Tested**; **Notes**: one conversation per pair
  with unique `direct_key`; `dm_policy` default `friends` enforced server-side (recipient
  policy), participant-only authz, cursor pagination, unread counts, realtime `message:new`
  with echoed `clientId`, read receipts via `last_read_at` plus `message:read` events,
  ephemeral typing, reactions add/remove, sender-only soft delete (`deleted_at`, body
  `[deleted]`), reports (`reports` row, ids only) and block from conversation. Body normalized
  and limited to 2000 code points; per-user in-memory rate limits; no message bodies in logs;
  React renders message text as text nodes.
- Discovery — **State**: **Implemented + Tested**; **Notes**: search by username/display name,
  filters interest/language/country/timezone/online, cursor pagination, excludes self, hidden
  (`discoverable=false`, `allowDiscovery=false`), private profiles, blocks and
  suspended/restricted accounts; returns only public/member-safe fields (tests assert no
  email, city, social links or DOB in payload); categories/trending from real interest counts
  and honest totals.
- Notifications — **State**: **Implemented + Tested**; **Notes**: persisted records and
  Socket.IO push for friend request, friend accepted, message (coalesced first unread per
  conversation, no body stored), matchmaking reconnect invite and security events (password
  change/reset, sessions revoked); cursor history, unread count, mark read/mark all read and
  per-category preferences enforced when creating. Browser push is off and unbuilt.
- Recently met — **State**: **Implemented + Tested**; **Notes**: hook on call accept records
  two rows from the linked `matches` row; `showRecentlyMet` hides a member from others' lists;
  clearing/removing only affects the caller; reconnect invite respects blocks and preference
  and deduplicates while unread; Home section has add friend, invite again, block and remove
  actions. Avoidance windows remain enforced by the Phase 4 matcher.
- Frontend — **State**: **Implemented**; **Notes**: `/discover`, `/friends`, `/messages`
  (responsive list/thread, realtime updates without refresh, unread badges, typing, read
  ticks, reactions, delete, report, block, empty/loading/error states), `/notifications`,
  `/settings/notifications`, privacy settings (`showRecentlyMet`, DM default friends),
  profile actions (add friend/accept/message/block/mutual friends), Home recently met and
  navigation unread badges; Nocturne tokens unchanged. Browser flow and screenshots run in
  CI.
- Docs — **State**: **Complete**; `docs/adr/0014-messaging-delivery-and-receipts.md`,
  API.md, WEBSOCKET_EVENTS.md, DATABASE.md, TESTING.md, CHANGELOG.md, PROJECT_STATUS.md and
  `docs/screenshots/phase-5/README.md`.

## Phase 4 summary — matchmaking

- Queue engine and atomic pairing — **State**: **Implemented + Tested (PostgreSQL path)**;
  **Notes**: `matchmaking_queue` (one row per member, PK) + one transaction per pairing under
  `pg_advisory_xact_lock`; optional Redis distributed lock when `REDIS_URL` is set falls back
  to the PostgreSQL lock. Unique partial indexes enforce one active match per member and one
  active call per user. 12 concurrent joins against real embedded PostgreSQL produced 6 clean
  pairs, no self-match, no double queue, 6 active calls; concurrent duplicate join gave one
  success and one `ALREADY_QUEUED`; concurrent blocked pair never matched. Redis lock path is
  **implemented but not run** (no Redis server here).
- Filters and scoring — **State**: **Implemented + Tested**; **Notes**: optional shared
  interests, language, topic (profile interest), region (`any`/`same_country`/`same_timezone`,
  no exact location), widen-if-waiting; mutual filter compatibility; weights interests 0.35,
  language 0.25, topic 0.20, region/timezone 0.20; pure unit tests in `@kismet/matchmaking`.
- Fairness and avoidance — **State**: **Implemented + Tested**; **Notes**: FIFO within
  compatibility (longest-waiting compatible member wins); recently-met avoidance blocks pairs
  inside the avoid window and deprioritizes pairs inside the escalation window with escalating
  penalty; honest `matchmaking:no_match` state plus auto-widen and manual widen.
- Lifecycle — **State**: **Implemented + Tested**; **Notes**: join, leave, status with live
  position and wait estimate, timeout, skip with per-day limit (`matchmaking_skips`),
  duplicate prevention, match TTL/expiry (`expires_at`), disconnect grace for queued members
  and reconnect restore for calls/matches, blocks enforced both ways, banned/suspended/
  matchmaking-restricted accounts refused.
- Events and call handoff — **State**: **Implemented + Tested**; **Notes**: `matchmaking:*`
  events on the Phase 3 authenticated Socket.IO layer, acks with shared error codes, rate
  limits, session re-check; matched members get a Phase 3 `calls` record (`call.ringing` for
  caller, `call.incoming` for callee); `call.ended` outcomes `completed`/`skipped`/`expired`/
  `peer_left` close the linked match; no emails or private fields in events or logs.
- Database — **State**: **Implemented + Tested**; **Notes**: migration `0003_matchmaking`
  extends `matches` (call_id, filters, expires_at, pair-history index, active-match unique
  indexes, outcome check) and adds `matchmaking_queue` and `matchmaking_skips`; no media stored.
  Audit entries for join/leave/match/skip/timeout/expire/end.
- Frontend — **State**: **Implemented**; `/match` page in Nocturne (filters, queue position/
  wait, cancel, widen, matched state handing into the call overlay, skip in the call overlay,
  no-match/timeout/error/reconnect states); Home "Start matching" entry point and Match nav
  link; no token or brand changes. Reducer unit tests pass; browser flow runs in CI.
- Docs — **State**: **Complete**; `docs/MATCHMAKING.md`, `docs/adr/0013-matchmaking-queue-and-redis-fallback.md`,
  and updates to API.md, WEBSOCKET_EVENTS.md, DATABASE.md, TESTING.md, CHANGELOG.md.

## Phase 3 summary — realtime calls

- Socket.IO call signaling — **State**: **Implemented + Tested**; **Notes**:
  session-cookie authenticated handshake (unchanged rule: unauthenticated sockets rejected);
  named call events `call.invite`, `call.accept`, `call.reject`, `call.cancel`, `call.offer`,
  `call.answer`, `call.ice`, `call.rejoin`, `call.hangup`; each payload validated by Zod
  schemas in `@kismet/validation`; every event authorized against the `calls` row (only the
  two participants; caller-only offer/cancel; callee-only accept/reject/answer; state checks;
  unknown → `NOT_FOUND`, non-participant or wrong role → `FORBIDDEN`, busy/wrong state →
  `CONFLICT`); per-user rate limits 120 events/10 s, 10 invites/min, 80 ICE/10 s; ring
  timeout 60 s, disconnect grace 15 s; session revoke/logout/expiry closes sockets and ends
  the call
- `calls` table (migration `0002`) — **State**: **Implemented + Tested**; **Notes**: caller,
  callee, status (`ringing`/`accepted`/`ended`), `ended_reason`, timestamps; partial unique
  indexes enforce one active call per user; **no SDP, ICE, audio or video stored**
- `GET /api/v1/rtc/ice-servers` — **State**: **Implemented + Tested**; **Notes**: session-cookie
  auth, `Cache-Control: no-store`; returns `iceServers`, `iceTransportPolicy`, `ttlSeconds`;
  TURN entries use short-lived REST-style HMAC credentials with label
  `u<sha256(userId)[0..12]>`; TURN omitted when `TURN_URLS` is empty
- ICE transport policy — **State**: **Implemented + Tested (config/unit + endpoint)**;
  **Notes**: default changed to `relay` in `@kismet/config` and `@kismet/webrtc`; production
  with `relay` requires `TURN_URLS` and `TURN_STATIC_AUTH_SECRET`; operators opt down with
  `ICE_TRANSPORT_POLICY=all` (`.env.example`, `WEBRTC.md`, ADR-0012); Compose API service
  defaults to `relay`; local self-contained stack sets `all` with empty STUN/TURN because it
  has no TURN relay
- Web call layer — **State**: **Implemented + Tested (unit/engine + browser in CI)**;
  **Notes**: `CallEngine` reducer phases `idle`, `requesting-media`, `incoming`, `ringing`,
  `connecting`, `connected`, `reconnecting`, `ended`, `media-denied`, `failed`; camera/mic
  permission handling with clear denied state; local preview, remote video; mute/unmute and
  camera on/off via `track.enabled`; hang up; incoming/accept/decline; device lists, mid-call
  switch via `replaceTrack`, default-device fallback when a device track ends (unplug);
  **Start video call** on another member's public profile when signed in; no `MediaRecorder`,
  no recording, UI states that calls are not recorded
- Recovery — **State**: **Implemented + Tested (engine tests + browser test in CI)**;
  **Notes**: signaling socket reconnect shows `reconnecting` and rejoins; ICE `failed` triggers
  `restartIce()` with a fresh offer/answer up to 3 attempts, then fails cleanly; peer leaves
  (`peer_left`), session ends (`session_ended`/`session_expired`), decline, cancel, no answer
  end the call cleanly; page refresh mid-call restores through `call.active` + `call.rejoin`
  and the caller sends a new offer
- API signaling tests (`apps/api/src/__tests__/signaling.test.ts`) — **State**:
  **Implemented + Tested**; **Notes**: 17 tests against real embedded PostgreSQL 19 and real
  Socket.IO clients
- Web call state tests (`apps/web/src/__tests__/call-engine.test.ts`) — **State**:
  **Implemented + Tested**; **Notes**: 11 tests with fake `RTCPeerConnection`/media streams
  (proves state handling, not media flow)
- Two-context browser call test (`e2e/call-flow.spec.ts`) — **State**: **Implemented; run in
  the CI `e2e` job**; **Notes**: Chromium fake media devices
  (`--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`), two isolated contexts
  on the local stack; asserts a real peer connection connects with live remote video frames on
  both sides, mute/camera toggles, camera switch, hang up, declined call, page refresh mid-call.
  **E2E passed**: GitHub Actions CI run `50229869449` (run 87) on commit `b1166b7`, all 6
  Playwright tests passed.
- Relayed call through a real TURN server / Compose / TLS TURN — **State**: **NOT verified**;
  **Notes**: needs a machine with Docker or a reachable TURN server. `docker compose config`
  was not run either (no Docker here); the Compose YAML and `.env.example` were updated and
  formatted/prettier-checked only
- Phase 2 rules — **State**: unchanged and still tested; **Notes**: sessions, CSRF double-submit
  - Origin checks, privacy projections, rate limits and the Nocturne design tokens were not
    weakened; the overlay uses existing tokens and `@kismet/ui` components only
- Design tokens / brand — **State**: unchanged; **Notes**: no token or brand edits in Phase 3
- Docs — **State**: updated; **Notes**: `API.md`, `WEBSOCKET_EVENTS.md`, `WEBRTC.md`,
  `TESTING.md`, `CHANGELOG.md` (0.3.0), `.env.example`, new ADR-0012 (amends ADR-0006)

## Step 0 — Phase 2 screenshots

- Captured with `npm run screenshots` on a Linux CI runner (Playwright Chromium) against the
  running local stack (embedded PostgreSQL, API :4000, web :3000): all 13 Phase 2 screens at
  phone 390 × 844 and laptop 1440 × 900, dark theme, reduced motion, full-page PNG.
- The hosted preview browser in the build session could not reach `localhost`, so a one-off
  CI workflow ran the same script and committed the PNGs. The index with exact sizes is
  `docs/screenshots/phase-2/README.md`.
- Files: `register`, `verify-email` (shows the local dev-mode notice), `login`,
  `forgot-password`, `reset-password`, `onboarding`, `home`, `public-profile`,
  `settings-account`, `settings-profile`, `settings-privacy`, `settings-sessions`,
  `settings-data` — each as `-phone.png` and `-laptop.png` under `docs/screenshots/phase-2/`.

## Verification snapshot (2026-12-18)

- `npm run format:check` — **Result**: Passed (exit 0) on the final local tree
- `npm run lint` — **Result**: Passed (exit 0, 0 errors, 2 warnings:
  `react-refresh/only-export-components` in `apps/web/src/lib/auth.tsx` and
  `apps/web/src/lib/call.tsx`)
- `npm run typecheck` — **Result**: Passed (exit 0) across all workspaces
- `npm run test` — **Result**: Passed (exit 0): 15 workspaces, 24 test files, 249 tests
  (`@kismet/api` 63 = app 8 + errors 5 + identity 19 + signaling 17 + matchmaking 14;
  `@kismet/web` 28 = landing 2 + identity 8 + call engine 11 + match engine 5;
  `@kismet/matchmaking` 24; `@kismet/config` 12; `@kismet/database` 11; other workspaces as in
  Phase 2)
- `npm run build` — **Result**: Passed (exit 0): web + admin Vite builds and api tsup bundle
- Playwright (`npm run test:e2e`, auth flow + two-context call flow + two-context
  matchmaking flow) — **Result**: NOT runnable in the build sandbox (Chromium fails to launch:
  missing `libglib2.0.so.0` and other system libraries, no root). Executed in the CI `e2e`
  job; Phase 4 CI run `50237669055` (run 96) passed all 7 Playwright tests (3 auth, 3 call,
  1 two-context matchmaking flow).
- `npm run screenshots` — **Result**: run on the CI runner; 26 PNGs committed (see above)
- Docker Compose `up` / `docker compose config` — **Result**: **NOT RUN** — no Docker in the
  build environment
- Relayed call through real coturn — **Result**: **NOT RUN** — no TURN server; needs a machine
  with Docker or a TURN server
- GitHub Actions CI — **Result**: green — Phase 4 run `50237669055` (run 96) on commit
  `afe5977c1d998c5eb62104e492e5d40ace1ff3c0`: both jobs passed (`check`: format, lint,
  typecheck, 249 tests, build; `e2e`: 7 Playwright tests including the two-context matchmaking
  flow). The Phase 3 baseline was green (run `50229869449`, run 87: 214 tests + 6 Playwright
  tests).

## Phase 2 summary (still valid)

- Accounts: register (18+ gate, consent record), verify email, login, logout, change/reset
  password — **Implemented + Tested**; Argon2id; generic login/reset responses; single-use
  hashed tokens; audit entries
- Sessions: opaque PostgreSQL sessions, hashed tokens, HttpOnly/SameSite/Secure cookie, expiry
  - idle timeout, rotation on login, list/revoke one/revoke all — **Implemented + Tested**
- CSRF + Origin validation + auth rate limits — **Implemented + Tested**
- Profiles, interests, languages, social links, avatar upload — **Implemented + Tested**
- Privacy and preferences — **Implemented + Tested**
- Public profile API + page — **Implemented + Tested**
- Account deletion (soft-delete + anonymise) and JSON data export — **Implemented + Tested**
- Email adapter — **Implemented + Tested (console transport)**; SMTP implemented but not
  exercised against a real provider
- Passkeys (WebAuthn) — **Planned**; not built, nothing faked
- Member web app (auth pages, onboarding, settings, public profile, member home) —
  **Implemented + Tested + browser-verified** (CI screenshots of every screen)
- Migrations — `0000_initial_schema`, `0001_identity_consent`, `0002` (`calls`) applied to
  real embedded PostgreSQL 19 in tests

## Phase 9–10 — Status

Phase 7 (trust and safety), Phase 8 (admin console), Phase 9 (advanced product layer) and
Phase 10 (production readiness) are implemented and tested as described above. Remaining
items are external configuration and first-run production validation; see
[DEPLOYMENT.md](DEPLOYMENT.md), [SECURITY.md](SECURITY.md) and [ROADMAP.md](ROADMAP.md).

## Blocked / requires external configuration

- TURN production host (for the relay-only default) — **What is needed**: public IP/host with
  UDP 3478 and relay port range 49160–49200, TLS certificate for `turns:` on 5349, and a
  strong `TURN_STATIC_AUTH_SECRET`; **Blocking phase**: Phase 3 relay verification / deploy
- Docker host (to verify the Compose stack, bundled TURN service and `docker compose config`)
  — **What is needed**: a machine with Docker; **Blocking phase**: Phase 3 relay verification
- Transactional email — **What is needed**: provider, SMTP URL/credentials, verified sender
  domain (`EMAIL_SMTP_URL`, `EMAIL_TRANSPORT=smtp`); **Blocking phase**: Phase 2 launch
- Production domain + TLS — **What is needed**: domain name(s) and DNS access; **Blocking
  phase**: deploy
- Age assurance provider — **What is needed**: compliance-approved provider choice, API key/credentials, signed result callback or server-side lookup, and jurisdictional scope; **Blocking phase**: launch in jurisdictions that require assurance (the honest `none` default stays until then)
- Push notifications (optional) — **What is needed**: VAPID keys; **Blocking phase**: Phase 5+
- Group video (SFU) production — **What is needed**: run the Compose `livekit` profile or a
  LiveKit server, set `LIVEKIT_ENABLED=true`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
  `LIVEKIT_API_SECRET` (and TLS/TURN for production); **Blocking phase**: live group video
  verification / deploy
- Object storage for avatars/covers (optional) — **What is needed**: S3-compatible bucket;
  local-disk adapter works now; **Blocking phase**: Phase 2 / 6
- Error tracking / metrics backend (optional) — **What is needed**: a receiver URL for
  `ERROR_TRACKING_WEBHOOK_URL` and a Prometheus-compatible scraper plus `METRICS_TOKEN`;
  **hooks are implemented (Phase 10)**; **Blocking phase**: production monitoring
- Verifying production Docker/Caddy/TURN/LiveKit topology — **What is needed**: a Docker host
  with DNS/TLS; **Blocking phase**: deploy

## Known limitations / honest gaps

- **Relayed calls are not verified.** The default policy is `relay`, so a production
  deployment needs a working TURN relay before calls connect for real users. The local stack
  and CI tests run with `ICE_TRANSPORT_POLICY=all` and no TURN server, so they prove direct
  peer-to-peer media only.
- **Signaling timers and rate limits are in-process.** Ring timeout, disconnect grace, session
  sweep and per-user limits live in one API process; a multi-replica deployment would need
  shared timers/limits.
- **Browser E2E cannot run in this sandbox** (Chromium system libraries missing, no root). It
  runs in the CI `e2e` job; Phase 9 CI run `50303153047` passed all 13 Playwright tests
  including `e2e/advanced-flow.spec.ts`. Two opted-in members being paired through the
  advanced-matching path is covered by the API integration test, not by a two-browser call.
- **Group video media was not exercised against a real LiveKit server.** Token minting,
  grants, secret isolation and the honest unconfigured state are tested; the real
  `livekit-client` connection, device switching and LiveKit admin API calls are implemented
  and build/typecheck but not run here. The Compose `livekit` service was not started.
- **Room/event sweepers and room/invite rate limits are in-process**, same as the signaling
  timers; a multi-replica deployment would need shared coordination.
- **Device unplug** is handled from the track `ended` event and tested with a fake track in
  the engine tests; a physical unplug was not exercised.
- **Docker/Compose, bundled TURN service, TLS TURN and Caddy** have not been executed here;
  `docker compose config` was not run.
- **Email is not delivered without a provider**; SMTP code exists but was not tested against a
  real SMTP server.
- **Passkeys are planned**, not built.
- Rate limits use Redis when `REDIS_URL` is set (in-memory fallback locally). Scheduled
  retention cleanup is implemented (`db:cleanup` / `cleanup` service) and must be scheduled by
  the operator. Sweepers and signaling timers still assume a single API instance.
- The seeded demo members have a profile but `onboardingComplete = false`; the app shows the
  onboarding form on first login until "Finish setup" is clicked. The screenshot script does
  this once for the demo member.
- Adult-only gate is self-declared date of birth plus recorded policy acceptance; it is not
  proof of age (provider boundary is Phase 7).
