# Kismet — Project Status

Last updated: 2026-12-18 · Version 0.3.0 · **Phase 3 — Realtime calls (1:1 signaling and WebRTC): complete,
with the relay/TURN and Compose paths not verified here**

Legend: **Implemented** = code exists · **Tested** = covered by passing automated tests that
were actually run · **Partial** = some real functionality, not complete · **Planned** = not
built · **Blocked** = waiting on external input · **Requires external configuration** = code
boundary exists but needs credentials/services to function.

Nothing below is marked tested unless it was actually run. The build sandbox has no Docker and
no TURN server, and its Chromium cannot launch (missing system libraries, no root), so
Chromium-based browser tests and the relay path are run on GitHub Actions runners.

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
- `npm run test` — **Result**: Passed (exit 0): 15 workspaces, 22 test files, 214 tests
  (`@kismet/api` 49 = app 8 + errors 5 + identity 19 + signaling 17; `@kismet/web` 23 =
  landing 2 + identity 8 + call engine 11; `@kismet/config` 12; `@kismet/database` 11; other
  workspaces as in Phase 2)
- `npm run build` — **Result**: Passed (exit 0): web + admin Vite builds and api tsup bundle
- Playwright (`npm run test:e2e`, auth flow + two-context call flow) — **Result**: NOT runnable
  in the build sandbox (Chromium fails to launch: missing `libglib2.0.so.0` and other system
  libraries, no root). Executed in the CI `e2e` job; outcome: **Passed** (6 of 6 Playwright
  tests in run `50229869449`, run 87)
- `npm run screenshots` — **Result**: run on the CI runner; 26 PNGs committed (see above)
- Docker Compose `up` / `docker compose config` — **Result**: **NOT RUN** — no Docker in the
  build environment
- Relayed call through real coturn — **Result**: **NOT RUN** — no TURN server; needs a machine
  with Docker or a TURN server
- GitHub Actions CI — **Result**: **Green** (run `50229869449`, run 87 on commit `b1166b7`:
  conclusion `success`; both the `check` job — format, lint, typecheck, 214 tests, build — and
  the `e2e` job — 6 Playwright tests — passed)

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

## Phase 4–10 — Planned

All later product functionality is planned. See [ROADMAP.md](ROADMAP.md). Phase 4
(matchmaking) is next.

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
  runs in the CI `e2e` job; **passed** there (run `50229869449`, 6 of 6 tests).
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
