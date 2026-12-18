# Kismet — Project Status

Last updated: 2026-12-18 · Version 0.5.0 · **Phase 5 — Social layer: complete and verified on CI**

Legend: **Implemented** = code exists · **Tested** = covered by passing automated tests that
were actually run · **Partial** = some real functionality, not complete · **Planned** = not
built · **Blocked** = waiting on external input · **Requires external configuration** = code
boundary exists but needs credentials/services to function.

Nothing below is marked tested unless it was actually run. The build sandbox has no Docker and
no TURN server, and its Chromium cannot launch (missing system libraries, no root), so
Chromium-based browser tests and the relay path are run on GitHub Actions runners.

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

## Phase 6–10 — Planned

All later product functionality is planned. See [ROADMAP.md](ROADMAP.md). Phase 5 (social)
is complete; Phase 6 is next.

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
- Age assurance provider — **What is needed**: provider choice + API key + jurisdictions;
  **Blocking phase**: Phase 7
- Push notifications (optional) — **What is needed**: VAPID keys; **Blocking phase**: Phase 5+
- Group video (SFU) production — **What is needed**: hosted credentials or self-hosted server
  with TURN; **Blocking phase**: Phase 6
- Object storage for avatars/covers (optional) — **What is needed**: S3-compatible bucket;
  local-disk adapter works now; **Blocking phase**: Phase 2 / 6
- Error tracking / metrics backend — **What is needed**: endpoint (hooks not implemented);
  **Blocking phase**: Phase 10

## Known limitations / honest gaps

- **Relayed calls are not verified.** The default policy is `relay`, so a production
  deployment needs a working TURN relay before calls connect for real users. The local stack
  and CI tests run with `ICE_TRANSPORT_POLICY=all` and no TURN server, so they prove direct
  peer-to-peer media only.
- **Signaling timers and rate limits are in-process.** Ring timeout, disconnect grace, session
  sweep and per-user limits live in one API process; a multi-replica deployment would need
  shared timers/limits.
- **Browser E2E cannot run in this sandbox** (Chromium system libraries missing, no root). It
  runs in the CI `e2e` job; **passed** there (run `50248428350`, 8 of 8 tests).
- **Device unplug** is handled from the track `ended` event and tested with a fake track in
  the engine tests; a physical unplug was not exercised.
- **Docker/Compose, bundled TURN service, TLS TURN and Caddy** have not been executed here;
  `docker compose config` was not run.
- **Email is not delivered without a provider**; SMTP code exists but was not tested against a
  real SMTP server.
- **Passkeys are planned**, not built.
- Rate limiting is per-process in memory; no scheduled cleanup of expired sessions/tokens yet
  (the signaling layer closes sockets of expired sessions every 15 s while the API runs).
- The seeded demo members have a profile but `onboardingComplete = false`; the app shows the
  onboarding form on first login until "Finish setup" is clicked. The screenshot script does
  this once for the demo member.
- Adult-only gate is self-declared date of birth plus recorded policy acceptance; it is not
  proof of age (provider boundary is Phase 7).
