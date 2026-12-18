# Kismet Testing

## Running the checks

```bash
npm run format:check
npm run lint
npm run typecheck
npm run test          # every workspace, sequentially via npm workspaces
npm run build
npm run check         # all of the above in order
```

Run one workspace: `npm run test -w @kismet/ui`, `npm run test -w @kismet/api`, etc.

## Test stack

- **Vitest 5** across all workspaces; tests live in `src/__tests__/`.
- **React**: Testing Library + user-event + jest-dom under jsdom (UI package and web/admin apps).
- **API**: Fastify `app.inject()` against the real app factory (`buildApp`) — no network port
  needed. Uses a real embedded PostgreSQL for readiness tests and real `ioredis` clients
  pointed at closed ports for the Redis-unavailable path.
- **Database**: `startEmbeddedDatabase()` boots a real, throwaway **PostgreSQL 19** server from
  the `embedded-postgres` dev dependency, applies the actual SQL migrations with Drizzle's
  migrator, runs seed and constraint tests, then stops and removes the data directory. No
  Docker, no system Postgres, no mocks of the database.
- **No external services** are called by tests. Web tests stub `fetch` only to simulate the
  API being up or unreachable.

## What is covered in Phase 1

| Workspace             | Tests | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@kismet/shared`      | 7     | Brand constants, success/error envelope builders and guards, HTTP status map, limits, username pattern                                                                                                                                                                                                                                                                                                                                              |
| `@kismet/moderation`  | 5     | Category uniqueness, directive categories, default priorities, escalation, unknown-category guard                                                                                                                                                                                                                                                                                                                                                   |
| `@kismet/messaging`   | 8     | Message normalization (empty, control chars, blank lines, code-point length), direct key symmetry/validation                                                                                                                                                                                                                                                                                                                                        |
| `@kismet/auth`        | 14    | Argon2id hash format/verify/wrong password/malformed hash/salting/rehash detection; password policy; session token entropy, hashing, constant-time compare, expiry                                                                                                                                                                                                                                                                                  |
| `@kismet/security`    | 8     | Origin allowlist (exact, lookalike, wildcard, junk), HMAC IP hashing, redaction paths + recursive redactor, permissions policy                                                                                                                                                                                                                                                                                                                      |
| `@kismet/realtime`    | 6     | Envelope schema accept/reject, readable issues, UUID-validated channel names                                                                                                                                                                                                                                                                                                                                                                        |
| `@kismet/webrtc`      | 7     | ICE server building/dedupe/credential requirement, relay policy resolution, coturn HMAC credential format/sanitization/TTL validation                                                                                                                                                                                                                                                                                                               |
| `@kismet/matchmaking` | 8     | Symmetric compatibility score, reasons, signal toggles, normalization, region rule, queue key validation                                                                                                                                                                                                                                                                                                                                            |
| `@kismet/config`      | 11    | Server defaults/parsing, error reporting without values, URL validation, TURN secret requirement, LiveKit credential requirement, production hardening; client defaults, empty same-origin base, URL building, invalid URL rejection                                                                                                                                                                                                                |
| `@kismet/validation`  | 22    | Username/display name/email/password/bio/uuid/pagination/health query/report schemas incl. cross-field rules and issue formatting                                                                                                                                                                                                                                                                                                                   |
| `@kismet/database`    | 11    | 33 tables + required names, migration journal + re-run no-op, health ok/fail, seed counts + idempotency, unique/format/check/FK constraints, canonical friendship index, direct-key and body-length checks, room/event/restriction checks, cascade delete + message sender `SET NULL`, unread index query                                                                                                                                           |
| `@kismet/ui`          | 32    | Button, Input/Textarea/Select, Badge/PresenceDot, Avatar initials/image, Panel, Dialog (open/Escape/overlay/focus restore/actions), Menu (select/arrows/Escape/outside click), Toast (show/dismiss/auto-dismiss/provider guard), NavBar, ProfileCard, VideoTile (states, camera off, video element, quality, muted), ChatComposer (send/Enter/Shift+Enter/disabled), ChatPanel, Spinner/Skeleton/Loading/Empty/Error states, brand components, `cn` |
| `@kismet/api`         | 13    | Error helper unit tests; injected requests: liveness, API health, verbose checks with real PostgreSQL, readiness 200/503 (DB down, Redis down), validation 400 envelope + request id echo, unsafe request-id rejection, 404 envelope, security headers + CORS allow/deny + preflight + no-store, rate limit 429 envelope                                                                                                                            |
| `@kismet/web`         | 4     | Landing renders brand promise + real health call/status, API unreachable state, style guide renders live components, not-found route                                                                                                                                                                                                                                                                                                                |
| `@kismet/admin`       | 2     | Admin scaffold renders planned modules + API status, API unreachable state                                                                                                                                                                                                                                                                                                                                                                          |

Totals: **15 workspaces, 19 test files, 158 tests** — `npm run test` passed on 2026-12-18
(exit 0).

## Manual verification done in Phase 1

- `npm run db:migrate`, `db:seed`, `db:verify` against an embedded PostgreSQL instance.
- Started the API from source and from the bundled production build; exercised `/healthz`,
  `/readyz`, `/api/v1/health?verbose=true`, invalid query (400), unknown route (404), CORS
  allowed/denied, Socket.IO polling handshake, HSTS header in production mode.
- Opened the web app in a real browser: landing page (full page) and style guide sections
  (brand, controls, profile, video tiles) were rendered and reviewed as screenshots; the live
  API pill showed `API ok · v0.1.0 · development` via the Vite same-origin proxy.

## Not covered yet (and how later phases test it)

- **Authentication/session flows** (Phase 2): unit (policy, tokens), integration (register,
  verify, login, revoke, reset, delete/export against embedded PostgreSQL), browser flow.
- **Realtime & WebRTC** (Phase 3): integration tests for signaling events with authenticated
  sockets; **browser tests with two real browser contexts** for peer connection, ICE, TURN
  fallback, interruption/ICE restart, camera/mic denial, device switch, refresh, reconnect.
  Mocked tests alone are never accepted as proof that video works.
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
- **CI**: `.github/workflows/ci.yml` runs format:check, lint, typecheck, test, build on push
  and pull request. It was added in Phase 1 but has not yet run on GitHub.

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
