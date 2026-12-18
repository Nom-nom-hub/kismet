# Changelog

All notable changes to Kismet are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/) and the project uses Semantic Versioning once
it reaches 1.0.

## [0.10.0] — 2026-12-18 — Phase 10: Production readiness

### Added

- **Security hardening**: per-account login backoff (`login_attempts` table, migration `0009`,
  SHA-256 keyed by lowercased email, exponential lockout, 429 `RATE_LIMITED` with
  `retryAfterSeconds`, `auth.login_blocked` audit, cleared on success); Redis-backed rate-limit
  store when `REDIS_URL` is set; safe request/response log serializers (no query strings, raw
  IPs, cookies or headers); `login_attempts` and cleanup-path index audit test.
- **Observability**: Prometheus `/metrics` (HTTP count/duration histogram, 5xx counter,
  WebSocket gauge, matchmaking queue depth, active rooms, uptime; optional Bearer
  `METRICS_TOKEN`); optional `ERROR_TRACKING_WEBHOOK_URL` for unhandled 5xx metadata with no PII;
  structured request logging fields.
- **Retention**: `cleanup` CLI/service and `npm run db:cleanup` purging expired sessions,
  admin sessions, verification/reset tokens, notifications, stale login rows and expired
  invitations; tests and Compose ops profile.
- **Deployment**: production Compose topology (`infra/docker/docker-compose.prod.yml`) with
  one-shot `migrate`, health checks, read-only API container, graceful shutdown, persistent
  volumes, optional `coturn`/`livekit` profiles, `Caddyfile.prod` automatic HTTPS + HSTS;
  CSP and security headers on web/admin/local/prod Caddyfiles; hardened API image (pruned
  runtime deps, non-root, healthcheck); `.env.production.example` with every external setting.
- **Backup/restore**: tool-free logical gzip JSONL backup (`scripts/db-backup.ts`) and
  one-transaction restore with sequence reset and row-count verification
  (`scripts/db-restore.ts`), plus an executed embedded-PostgreSQL drill
  (`scripts/verify-backup-restore.ts`).
- **Load baseline**: real HTTP + Socket.IO + PostgreSQL harness (`load/load-smoke.ts`,
  `npm run load:smoke`) covering auth, authenticated reads, 24 WebSocket connections,
  concurrent matchmaking, direct message delivery, room membership/chat and call signaling;
  measured results in `docs/PHASE10_LOAD_REPORT.md` and JSON.
- **Accessibility**: skip-to-main-content link as first tab stop on landing, auth, member,
  public and 404 layouts; extra `main` landmarks; corrected stale Phase 1/2 UI copy; Playwright
  `e2e/a11y-flow.spec.ts` covering keyboard skip link, landmarks, labelled forms, focus ring
  and reduced motion; browser support matrix in `docs/BROWSER_SUPPORT.md`.
- **Docs**: rewritten README, DEPLOYMENT, OPERATIONS, SECURITY; updated PRIVACY,
  TRUST_AND_SAFETY, TESTING, API, CHANGELOG and PROJECT_STATUS; new `docs/COST_MODEL.md`,
  `docs/PHASE10_LOAD_REPORT.md`, `docs/BROWSER_SUPPORT.md`, ADR-0019.

### Verified

- Local checks: format, lint, typecheck, full Vitest suite and production builds pass.
- Backup/restore drill passed against real embedded PostgreSQL (57 tables, 104 rows restored).
- Load smoke ran all seven scenarios with no errors; numbers are single-node local baseline.
- Not run in sandbox: Docker/Compose/Caddy/coturn/LiveKit topologies, real SMTP/TURN/SFU/age
  provider, Chromium/Playwright locally (runs on CI), Firefox/WebKit/mobile browsers.

## [0.9.0] — 2026-12-18 — Phase 9: Advanced product layer

### Added

- **Circles**: small member-created groups (bounded size 3–25), open/request/invite join
  rules, owner/moderator/member roles, members-only discussion feed with posts and replies,
  linked rooms and events, privacy controls (discoverable flag, closed circles), block
  enforcement and reporting through the existing safety boundary. API under `/api/v1/circles`
  and `/api/v1/circle-invitations/:id/*`; migration tables `circles`, `circle_members`,
  `circle_join_requests`, `circle_invitations`, `circle_posts`, `circle_post_replies`, plus
  nullable `circle_id` on rooms and events.
- **Interest discovery**: browse/search interests with member and room counts, people/rooms/
  circles for an interest, suggestions by shared interests, and `sharedInterests` mutual
  signals on public profiles. API under `/api/v1/discovery/interests`, `/discovery/interests/:slug`,
  `/discovery/suggestions`.
- **Positive-only reputation and badges**: transparent breakdown with exact documented rules
  (completed good conversations, positive post-call feedback, good standing over time,
  helpful reports), idempotent positive-only ledger, opt-in feedback on completed matches,
  badges derived only from positive events. API `/api/v1/me/reputation`,
  `/api/v1/reputation/matches`, `/api/v1/reputation/feedback`. See `docs/REPUTATION.md` and
  `docs/adr/0018-advanced-product-layer.md`.
- **Conversation prompts and preferences**: seeded call, room and daily prompt decks, daily
  discovery prompt on home, prompt panels inside 1:1 calls and rooms, opt-in conversation
  preferences (topics + depth). API `/api/v1/prompts/daily`, `/api/v1/prompts/decks`,
  `/api/v1/me/conversation-preferences`.
- **Community activities**: seeded group activities, themed rooms, events and language
  exchange catalog, deterministic daily discovery, favorites, and opt-in language exchange
  preference. API `/api/v1/activities`, `/api/v1/activities/daily`,
  `/api/v1/activities/:id/favorite`, `/api/v1/me/language-exchange`.
- **Advanced matching (opt-in)**: `ADVANCED_MATCH_WEIGHTS = { compatibility: 0.6,
reputation: 0.2, sharedInterests: 0.2 }` applied only when both members opt in, ranking
  only the oldest 10 compatible candidates so FIFO fairness, recently-met avoidance and
  blocks stay intact. API `/api/v1/me/matching/advanced`; pure helpers and tests in
  `@kismet/matchmaking`.
- **Member app screens**: `/circles`, `/circles/:id`, `/interests`, `/reputation`, `/prompts`,
  `/activities`, daily prompt card on Home, advanced matching toggle on Match, shared-interest
  signals on public profiles, nav links, loading/empty/error states and responsive layouts.
- **Tests**: `apps/api/src/__tests__/advanced.test.ts` (10 integration tests on embedded
  PostgreSQL), matchmaking advanced weight/FIFO tests, validation schema tests, web
  `PromptDeck` component tests, `e2e/advanced-flow.spec.ts`, and
  `e2e/screenshots-phase9.ts` (`npm run screenshots:phase9`).

## [0.8.0] — 2026-12-18 — Phase 8: Admin console

### Added

- **Separate admin app (`@kismet/admin`, served under `/admin/`)**: its own Vite entry,
  bundle, staff sign-in, sidebar shell, skip link, loading/empty/error/role-denied screens,
  and a small base-path-aware history router. Uses the existing `@kismet/ui` tokens and
  components and React Query.
- **Admin sessions and RBAC**: `admin_sessions` table (migration `0007_admin_sessions.sql`),
  separate `kismet_admin_session` (HttpOnly, SameSite=Strict) and `kismet_admin_csrf` cookies,
  TTL/idle timeout config (`ADMIN_SESSION_TTL_HOURS`, `ADMIN_SESSION_IDLE_TIMEOUT_MINUTES`),
  role checks resolved from the database on every request, revocation on role loss, CSRF and
  Origin validation for admin mutations. Permission matrix in `@kismet/shared`: moderators
  get moderation, appeals, users, oversight read and audit read; admins/super_admins add
  `oversight:write` and `metrics:read`. See `docs/adr/0017-admin-roles-and-permissions.md`.
- **`/api/v1/admin/*` API**: admin auth (login/me/logout), case queue with status, priority,
  category and assigned filters, case detail/assign/notes/transitions/enforce/lift, appeals
  list/detail/decide returning restored state, user search/detail, rooms and events oversight
  list/detail plus admin close/cancel with reason, metrics and health from real database
  counts and service checks, and a read-only audit viewer with actor/target/action/date range
  filters. Existing `/api/v1/moderation/*` routes remain for Phase 7 compatibility.
- **Seeded staff accounts outside production only**: `moderator@kismet.local` and
  `admin@kismet.local` (IDs `…0004`/`…0005`) with the development demo password; refused in
  production even with `SEED_ALLOW_PRODUCTION=true`. No default production credentials.
- **Admin workspaces**: moderation queue and case workspace (evidence, notes, assign to me,
  status transitions, apply warning/feature limit/suspension/ban with reason and optional
  expiry, lift, close), appeals master-detail (original case/restriction, uphold/overturn with
  reason, restored-state banner), user search/detail (profile, account, restrictions with
  lift confirmation, cases, audits), rooms/events oversight with member/RSVP views and
  admin-only close/cancel confirmations, real metrics and service health, audit log viewer.
- **Tests**: `apps/api/src/__tests__/admin.test.ts` (8 integration tests covering every admin
  route's 401/403 matrix, separate cookies and CSRF, role-loss revocation, case workflow,
  appeals uphold/overturn, user detail, room close/event cancel and audit, metrics counts and
  health, audit filters); admin app unit/component tests and router/permission helpers;
  Playwright `e2e/admin-flow.spec.ts` (member denied, moderator works a case, overturns an
  appeal, sees role-denied metrics, checks audit log). Local stack now starts the admin app
  on port 3001 with CORS for the admin origin. `npm run screenshots:admin` captures Phase 8
  screens at 1440×900 and 1920×1080.
- **Docs**: ADR-0017, Phase 8 sections in `API.md`, `TESTING.md`, `PROJECT_STATUS.md`,
  `.env.example` admin session settings, and `docs/screenshots/phase-8/README.md`.

### Changed

- Case detail now includes `assignedModeratorUsername`; case assignment, note and transition
  audit metadata include `targetUserId`; `listCases` supports category and assigned filters;
  `listAuditLogs` supports actor, target, action, entity type and date range filters. Existing
  responses remain backward compatible. `ActiveRestriction` may include `liftedAt`.
- Member app unchanged; admin console is never linked from member navigation.

## [0.7.0] — 2026-12-18 — Phase 7: Trust and safety

### Added

- **Age assurance adapter:** `AgeAssuranceProvider` interface with an honest unconfigured
  `none` default that never fakes verification, a production-blocked deterministic `test`
  adapter, self-declared 18+ birthday, `age_assurance_checks` records, audit per check and no
  automated video/audio age detection. Member safety centre shows the honest unconfigured state.
- **Blocks and reports:** block/unblock from profile, call, room, event, discovery, DM and
  settings; blocks enforced across discovery, matching, calls, DMs, room join/invite/chat and
  friends. Report dialog for profiles, discovery users, messages, rooms, events and calls with
  categories and optional note; each report creates a moderation case with minimal
  non-media evidence references.
- **Moderation cases:** moderator-only queue, case detail with evidence/notes/actions,
  assignment, enforced audited lifecycle transitions (`CASE_TRANSITIONS`), notes, enforcement
  and restriction lift endpoints (`/api/v1/moderation/*`). Admin UI arrives in Phase 8.
- **Appeals:** restricted/suspended/banned members submit appeals and see status; moderators
  uphold or overturn with a reason; overturn lifts the linked restriction and restores access.
- **Restrictions and enforcement:** warning, scoped feature restriction
  (matchmaking/messaging/calls/rooms/discovery/events), suspension and ban with reason,
  expiry, lift and audit; enforced in auth/session and realtime paths (matchmaking, calls, DMs,
  rooms, discovery). Members see active restrictions and expiry in the shell banner and safety
  centre.
- **Audit logs:** append-only application audit writes for reports, cases, notes, transitions,
  enforcement, restriction lifts, appeals, blocks and sensitive account actions, readable via
  moderator-only endpoint.
- **Web:** `/safety` and `/settings/safety` safety centre (restriction notice, age-assurance
  gate, blocked users, appeals form/status, report history), shared report dialog wired into
  profile, discovery, call, room and event surfaces, restriction banner and Safety navigation.
- **Tests:** `apps/api/src/__tests__/safety.test.ts` (7 integration tests on embedded
  PostgreSQL: report→case, transitions, notes, message report, block enforcement, restriction
  enforcement on match/call/DM/room/discovery, appeal uphold/overturn, suspension login +
  denial, audit logs, age assurance unconfigured/test adapters); Playwright
  `e2e/safety-flow.spec.ts`; database migration count updated to 40 tables. 285 tests total.
- **Docs:** ADR-0016, updated TRUST_AND_SAFETY.md, API.md, TESTING.md, PROJECT_STATUS.md,
  CHANGELOG.md and `docs/screenshots/phase-7/README.md`.

### Changed

- Suspended, banned and restricted members can keep an HTTP session (and sign in) to read the
  restriction notice and appeal; realtime sessions still close on suspension/ban and feature
  paths deny access. Identity test expectations updated.
- Migration `0006_safety_phase7.sql` adds `appeals` and `age_assurance_checks` with
  `appeal_status` and `age_assurance_check_status` enums.
- Restriction scopes add `calls`.

## [0.6.0] — 2026-12-18 — Phase 6: Communities, group video rooms, events and invites

### Added

- **Rooms / communities:** public, private, invite-only and temporary rooms; create, edit,
  lock/unlock, close/delete; category, tags, interests, language, capacity (default 12, max
  100), visibility, join policy (open / approval / invite-only), scheduled start and expiry.
  Membership with roles (`host`, `co_host`, `moderator`, `participant`); join requests and
  approve/reject; leave; kick, ban, unban; promote/demote; owner protection; server-side
  capacity, lock, block and room-ban enforcement. Public-room discovery with search and
  category/tag/language filters, upcoming events and privacy (private/invite-only rooms never
  listed). Temporary-room and invitation expiry sweeper.
- **Group video (LiveKit SFU):** server-side token minting via `livekit-server-sdk` with
  namespaced rooms (`kismet_room_<uuid>`), identity = user id, role-limited grants
  (`roomAdmin` only for host/co-host/moderator, `canPublishData: false`, 2-hour TTL), secret
  never sent to the browser. Honest unconfigured state ("Group video is not configured on this
  server yet.") and 503 token endpoint when `LIVEKIT_ENABLED` is off; no fake grid and no P2P
  fallback. Nocturne room view with real `livekit-client` connection, participant tiles,
  active-speaker highlight, camera/mic toggles, device selection, connection quality/state,
  reconnection, leave, capacity indicator and host/mod controls (mute request, remove
  participant, lock/unlock, end room). Compose `livekit` profile documented.
- **Room chat:** real-time room chat using the existing messaging store and Socket.IO room
  channel (group conversation per room, REST history/send + `room:message:new`), with
  membership/ban/block authorization and rate limits.
- **Socket.IO room state sync:** `room:subscribe`, `room:unsubscribe`, `room:message:send`;
  server events `room:state`, `room:updated`, `room:member_joined`, `room:member_left`,
  `room:closed`, `room:message:new`, `room:action`; server is the source of truth for roles and
  moderation.
- **Events:** create/edit/delete/cancel events tied to rooms (or create a room with the
  event), title, description, start, duration, timezone, capacity, visibility; `going` /
  `interested` / `not_going` RSVPs with capacity enforcement; event pages and discovery/Home
  listings; join-live-room link; automatic reminders 15 minutes before start via notifications
  (`EVENT_REMINDER_LEAD_MINUTES`); cancellation notifies RSVPs.
- **Invites:** link tokens for private and invite-only rooms (hashed at rest, shown once) with
  expiry (default 72 h, max 720 h) and optional max uses (1–100), revocable; username invites
  for friends; room-invite notifications; invite creation rate limit (20/hour); revoked,
  expired and used-up invites fail.
- **Web:** `/rooms`, `/rooms/:id`, `/rooms/join/:token`, `/events`, `/events/:id`; Home
  upcoming events and Rooms/Events navigation; notification labels/links for room invites,
  event reminders and event cancellations. No brand or design token changes.
- **Docs:** `docs/ROOMS.md`, `docs/GROUP_VIDEO.md`, ADR-0015 (LiveKit/SFU and token
  security), updated API.md, WEBSOCKET_EVENTS.md, DATABASE.md, TESTING.md, PROJECT_STATUS.md
  and `docs/screenshots/phase-6/README.md`.
- **Tests:** `rooms.test.ts` (10 API/Socket.IO integration tests on embedded PostgreSQL) and
  `livekit.test.ts` (4 adapter/token tests); Playwright `e2e/room-flow.spec.ts` (2 browser
  tests, no LiveKit server required); database migration count updated. 278 unit/integration
  tests total.

### Changed

- `conversations` adds a nullable `room_id` for room group conversations; Phase 1 community
  tables extended by migration `0005_rooms_events.sql`.
- Notification enum adds `event_cancelled`.
- New dependency: `livekit-server-sdk` (API) and `livekit-client` (web).

### Not verified here

- Real LiveKit media connection and LiveKit admin actions were not run against a live SFU
  (no Docker/LiveKit in the sandbox); token minting grants, secret isolation and the honest
  unconfigured boundary are covered by tests. Browser Playwright run and screenshots run on
  GitHub Actions.

## [0.5.0] — 2026-12-18 — Phase 5: Social layer

### Added

- Friends: request, accept, decline, cancel, remove, block/unblock, friend list with presence,
  incoming/outgoing requests, mutual friends where privacy allows, suggestions from shared
  interests/language/region/recently met, and friend request policies (`everyone`,
  `mutual_friends`, `nobody`) enforced server-side.
- Blocks enforced both ways for contact on profiles, friend requests, suggestions, discovery,
  conversations and matchmaking; blocking from a conversation removes the friendship and
  hides the conversation.
- Direct messages: one conversation per pair, friends-only default (`dm_policy`, migration
  updates existing rows), `friends`/`everyone`/`nobody` enforcement, cursor-paginated history
  and conversation list, unread counts, realtime delivery with `clientId` reconciliation, read
  receipts, ephemeral typing, emoji reactions, sender-only soft delete, reporting and blocking.
  Participant-only authorization, content normalization/limits, per-user rate limits and no
  message content in logs.
- Discovery: search by username/display name and filters for interest, language, country,
  timezone and online status; excludes hidden/private/blocked/restricted accounts; returns
  only public/member-safe fields with cursor pagination; interest categories, trending
  interests from real profile data and honest discoverable/online totals.
- Notifications: persisted records and Socket.IO push for friend request, friend accept,
  first-unread message (coalesced per conversation), matchmaking reconnect invite and security
  events (password change/reset, sessions revoked); unread count, mark read, mark all read and
  per-category preferences enforced at creation. Browser push not built.
- Recently met: recorded on matchmaking call accept from the linked `matches` row; privacy
  toggle to hide from other members' lists, per-member clear/remove, reconnect invites, and
  add friend/invite again/block actions on Home.
- Frontend Nocturne pages: `/discover`, `/friends`, `/messages` (responsive list/thread,
  realtime updates, unread badges, typing, read ticks, reactions, delete, report, block,
  empty/loading states), `/notifications`, `/settings/notifications`, privacy controls
  (`showRecentlyMet`, DM default friends), profile friend/message/block/mutual actions, Home
  recently-met section and navigation unread badges. No brand or design token changes.
- Database migration `0004_social_layer`: `recently_met` table, `profiles.show_recently_met`,
  `user_preferences.notify_reconnects`, `dm_policy` default `friends` + data update,
  `notification_type` value `matchmaking_reconnect`, friendship pair and reaction indexes.
- Tests: 15 new API integration tests in `apps/api/src/__tests__/social.test.ts` and
  `e2e/social-flow.spec.ts` browser flow (discovery search, friendship, realtime DM, unread
  badges, read receipt, block stops messaging).
- Docs: API.md, WEBSOCKET_EVENTS.md, DATABASE.md, TESTING.md, PROJECT_STATUS.md,
  `docs/adr/0014-messaging-delivery-and-receipts.md`, and Phase 5 screenshots under
  `docs/screenshots/phase-5/` with README index.

### Not verified here

- Browser E2E, screenshots and Chromium ran only on GitHub Actions (no Chromium in the local
  sandbox).
- Browser push notifications are intentionally unbuilt (no VAPID configuration).
- Rate limits and the realtime bus are per API process; multi-replica deployments need shared
  counters/bus. Redis pub/sub is not used.
- Group conversations, message editing, attachments, calls-in-chat and per-message receipts
  are not part of Phase 5.

## [0.4.0] — 2026-12-18 — Phase 4: Matchmaking

### Added

- Matchmaking package rules: optional filters (shared interests, language, topic, country or
  timezone with no exact location, widen-if-waiting), mutual filter compatibility,
  compatibility scoring weights (interests 0.35, language 0.25, topic 0.20,
  region/timezone 0.20), FIFO-within-compatibility selection, recently-met avoidance with
  escalating preference, queue estimates and call-end to outcome mapping.
- PostgreSQL-backed queue engine (`apps/api/src/services/matchmaking-service.ts`,
  `apps/api/src/matchmaking.ts`): one transaction per pairing under
  `pg_advisory_xact_lock`, with an optional Redis distributed lock when `REDIS_URL` is set
  (PostgreSQL remains the source of truth and fallback). Queue rows in
  `matchmaking_queue`; daily skip counters in `matchmaking_skips`.
- Lifecycle: join, leave, status (position + wait estimate), widen, skip/requeue, queue
  timeout, stale match TTL expiry, disconnect grace for queued members, reconnect restore,
  eligibility checks (banned/suspended/restricted), blocks enforced both ways, no self-match,
  no double queue or double active match, second join rejected cleanly.
- Socket.IO events on the Phase 3 authenticated gateway: client `matchmaking:join`,
  `matchmaking:leave`, `matchmaking:status`, `matchmaking:widen`, `matchmaking:skip`; server
  `matchmaking:queued`, `matchmaking:status`, `matchmaking:matched`, `matchmaking:no_match`,
  `matchmaking:timeout`, `matchmaking:left`, `matchmaking:ended`. Match events carry only the
  match/call ids, role, mode, peer card, shared interest names and common language.
- Automatic call invitation on match: matching inserts a Phase 3 `calls` row and emits
  `call.ringing` (caller) / `call.incoming` (callee); `call.ended` gains `skipped` and
  `expired`; an `onCallEnded` hook closes the linked match with outcome
  `completed`/`skipped`/`expired`/`peer_left`.
- Migration `0003_matchmaking`: `same_timezone` region value, `matchmaking_queue`,
  `matchmaking_skips`, `matches.call_id`, `matches.filters`, `matches.expires_at`, pair-history
  and active-match unique indexes, outcome check constraint. No media stored.
- Audit entries for join, leave, match, skip, timeout, expiry, no-match notice and end (ids and
  non-private metadata only).
- Frontend: `/match` page in Nocturne with filters, queue position/wait estimate, cancel,
  widen, matched state handing into the call overlay, skip in the call overlay, and states for
  no-match, timeout, error, reconnect and restricted accounts. Home has a "Start matching"
  entry point and the Match nav link. No design-token or brand changes.
- Config: `MATCHMAKING_QUEUE_TIMEOUT_SECONDS`, `MATCHMAKING_NO_MATCH_NOTICE_SECONDS`,
  `MATCHMAKING_WIDEN_AFTER_SECONDS`, `MATCHMAKING_DISCONNECT_GRACE_SECONDS`,
  `MATCHMAKING_MATCH_TTL_SECONDS`, `MATCHMAKING_SKIP_DAILY_LIMIT`,
  `MATCHMAKING_AVOID_WINDOW_MINUTES`, `MATCHMAKING_AVOID_ESCALATION_HOURS`,
  `MATCHMAKING_AVG_MATCH_SECONDS`.
- Tests: 24 unit tests in `@kismet/matchmaking`, 5 web reducer tests, 14 API integration and
  concurrency tests against real embedded PostgreSQL, and `e2e/match-flow.spec.ts`.
- Docs: [docs/MATCHMAKING.md](docs/MATCHMAKING.md),
  [ADR-0013](docs/adr/0013-matchmaking-queue-and-redis-fallback.md), updates to API.md,
  WEBSOCKET_EVENTS.md, DATABASE.md, TESTING.md and PROJECT_STATUS.md.

### Not verified here

- The Redis lock path against a real Redis server (no Redis in the build sandbox; verify on a
  machine with Redis before multi-replica pairing).
- Multi-replica sweeper/timers and real TURN/relay calls.
- Playwright runs only in CI; results are recorded in PROJECT_STATUS.md.

## [0.3.0] — 2026-12-18 — Phase 3: Realtime calls (1:1 signaling and WebRTC)

### Added

**Signaling (`apps/api`, `@kismet/realtime`, `@kismet/validation`)**

- 1:1 call signaling on the session-authenticated Socket.IO gateway: `call.invite`,
  `call.accept`, `call.reject`, `call.cancel`, `call.offer`, `call.answer`, `call.ice`,
  `call.rejoin`, `call.hangup` (client → server) and `call.incoming`, `call.accepted`,
  `call.rejected`, `call.cancelled`, `call.offer`, `call.answer`, `call.ice`,
  `call.peer_rejoined`, `call.active`, `call.ended` (server → client). Acks are
  `{ ok: true, callId? }` or `{ ok: false, error }`.
- Shared Zod schemas for every signaling payload (SDP ≤ 20,000 chars; ICE candidate string ≤ 4,096 chars).
- Authorization on every event against the `calls` row: participants only, caller-only
  offer/cancel, callee-only accept/reject/answer; state checks; unknown call → `NOT_FOUND`,
  non-participant or wrong role → `FORBIDDEN`, wrong state or busy member → `CONFLICT`.
- Per-user in-memory rate limits: 120 events / 10 s, 10 invites / min, 80 ICE / 10 s.
- Session binding: every event re-checks the session; logout, revocation, password change,
  reset or expiry closes the session's sockets and ends its call with `session_ended` or
  `session_expired`; a 15 s sweep closes sockets of expired sessions.
- Ring timeout 60 s (`no_answer`), disconnect grace 15 s (`peer_left`), restore of an active
  call on connect via `call.active`.
- New migration `0002` (`calls` table: caller, callee, status, ended reason, timestamps; no
  SDP, ICE, audio or video). Partial unique indexes enforce one active call per user.
- `GET /api/v1/rtc/ice-servers`: session-cookie authenticated, `no-store`; returns STUN/TURN
  servers and `iceTransportPolicy`. TURN credentials are short-lived REST-style HMAC
  credentials with a non-identifying label `u<sha256(userId)[0..12]>`.

**ICE policy**

- Default `ICE_TRANSPORT_POLICY` is now `relay` in `@kismet/config` and `@kismet/webrtc`;
  production with `relay` requires `TURN_URLS` and `TURN_STATIC_AUTH_SECRET`. Operators opt
  down with `ICE_TRANSPORT_POLICY=all` (documented in `.env.example` and ADR-0012).
- Compose API service defaults to `ICE_TRANSPORT_POLICY=relay` (the bundled TURN service and
  TURN URLs were already in the Compose file).
- The local self-contained stack (`e2e/stack.ts`) uses `ICE_TRANSPORT_POLICY=all` with empty
  STUN/TURN URLs because it has no TURN relay.

**Web app (`apps/web`)**

- `CallEngine` + call reducer: phases `idle`, `requesting-media`, `incoming`, `ringing`,
  `connecting`, `connected`, `reconnecting`, `ended`, `media-denied`, `failed`.
- `CallProvider` (session-authenticated Socket.IO with `withCredentials`), `CallOverlay`
  (incoming ring, waiting, connecting, connected, reconnecting, ended, permission denied,
  failed; local and remote video; device selects; mute/unmute, camera on/off, hang up).
- **Start video call** button on another member's public profile when signed in.
- Device handling: enumerate cameras/microphones, switch mid-call via
  `RTCRtpSender.replaceTrack`, fall back to the default device when a track ends (unplug).
- Recovery: socket reconnect + `call.rejoin` / `call.peer_rejoined` renegotiation, ICE restart
  with up to three fresh offer/answer attempts on `failed`, clean end when the peer leaves or
  the session expires, restore after a page refresh through `call.active`.
- No recording: no `MediaRecorder`, no media stored anywhere; the UI says calls are not recorded.
- New dependencies: `socket.io-client` (web), `@kismet/realtime` + `@kismet/validation` (web),
  `@kismet/realtime` + `@kismet/webrtc` (api).

**Tests, CI and docs**

- `apps/api/src/__tests__/signaling.test.ts` (17 tests, real embedded PostgreSQL and real
  Socket.IO clients): handshake/session checks, payload validation, authorization, state and
  busy rules, ring/cancel/reject/hangup, ICE relay, rate limits, session expiry/revocation,
  disconnect grace, `call.active` restore, ICE endpoint.
- `apps/web/src/__tests__/call-engine.test.ts` (11 tests): reducer, engine flows, ICE restart,
  refresh restore, device switch/unplug, denied permission, socket loss.
- `e2e/call-flow.spec.ts`: two Chromium contexts with fake media devices against the local
  stack; real call connects with video frames on both sides, media toggles, camera switch,
  hang up, declined call, refresh mid-call.
- CI: new `e2e` job installs Chromium and runs `npm run test:e2e`.
- Docs: `API.md`, `WEBSOCKET_EVENTS.md`, `WEBRTC.md`, `TESTING.md`, `PROJECT_STATUS.md`, new
  `docs/adr/0012-call-signaling-and-webrtc.md`; ADR-0006 is amended by ADR-0012.
- Screenshots: Phase 2 screens captured at phone (390 × 844) and laptop (1440 × 900) into
  `docs/screenshots/phase-2/` (26 PNG files plus an index).

### Not verified here

- A relayed call through a real TURN relay, TLS TURN, and the Compose stack — the build
  environment has no Docker and no TURN server. These need a machine with Docker or a
  reachable TURN server.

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
