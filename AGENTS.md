# AGENTS.md — Working on Kismet

Guidance for AI coding agents and new contributors. Read this before changing code.

## Source of truth

1. `kismet-directive.md` (from the founder) is the product and engineering standard.
2. `PROJECT_STATUS.md` is the honest, current state. Update it in the same change as the work.
3. `ARCHITECTURE.md` and `docs/adr/` explain the boundaries. Respect them unless an ADR changes them.

## Ground rules

- **Never claim what you did not run.** Report exact commands and results. Keep
  Implemented / Tested / Partial / Planned / Blocked / Requires external configuration honest.
- **Never fake external services.** If something needs credentials (age assurance provider,
  LiveKit, push), implement the boundary, document config, ship a local alternative, and mark
  it "requires external configuration".
- **Never commit secrets.** Only `.env.example` files are committed. Do not log tokens,
  passwords, emails, cookies or raw IPs (use `hashIp` from `@kismet/security`).
- **No silent recording.** Video/audio must never be recorded or stored. Moderation evidence is
  metadata, text and reports.
- **No manipulative engagement mechanics** (streaks that punish leaving, fake urgency, dark
  patterns). No popularity gaming in reputation features.
- **Do only the requested scope.** No drive-by refactors. Do not add features outside the phase.

## Repository conventions

- **Monorepo**: npm workspaces. Apps in `apps/*`, libraries in `packages/*`.
- **Workspace packages ship TypeScript source** and are consumed directly by Vite, tsx,
  Vitest and tsup (`"exports": { ".": "./src/index.ts" }`). There is no per-package build.
  Only apps have a `build` script. Internal imports use the `.js` extension (ESM + Bundler
  resolution).
- **TypeScript is strict**: `noUncheckedIndexedAccess`, `noUnusedLocals`,
  `verbatimModuleSyntax` (use `import type`). Target ES2022, `moduleResolution: "Bundler"`.
- **Formatting**: Prettier (single quotes, 100 columns, trailing commas). Run `npm run format`.
- **Lint**: ESLint flat config with `typescript-eslint` and React hooks rules. Fix warnings;
  do not disable rules to get a green build.
- **Package scope**: `@kismet/shared`, `@kismet/ui`, `@kismet/config`, etc.
- **Tests** live next to code in `src/__tests__/*.test.ts(x)` and run with Vitest. React tests
  use Testing Library + jsdom. Database and API tests boot a real embedded PostgreSQL.

## Where things belong

| Concern                                             | Location                                            |
| --------------------------------------------------- | --------------------------------------------------- |
| Brand strings, limits, error codes, envelopes       | `packages/shared`                                   |
| Validation of untrusted input                       | `packages/validation` (Zod) — reuse in API and apps |
| Environment parsing                                 | `packages/config` (`server.ts`, `client.ts`)        |
| Auth primitives (hashing, tokens, policy)           | `packages/auth`                                     |
| Headers, CORS check, IP hashing, redaction          | `packages/security`                                 |
| Socket.IO protocol contracts                        | `packages/realtime`                                 |
| WebRTC config + TURN credentials                    | `packages/webrtc`                                   |
| Compatibility scoring + queue keys                  | `packages/matchmaking`                              |
| Message normalization, DM keys                      | `packages/messaging`                                |
| Report categories, priorities, restriction taxonomy | `packages/moderation`                               |
| Tables, migrations, seed, DB helpers                | `packages/database`                                 |
| Tokens, fonts, React components                     | `packages/ui`                                       |
| HTTP routes, plugins, gateway wiring                | `apps/api`                                          |
| Member-facing UI                                    | `apps/web`                                          |
| Admin UI (separate bundle, served at `/admin/`)     | `apps/admin`                                        |

## API conventions

- Prefix all product routes with `/api/v1`. Health routes are `/healthz`, `/readyz`,
  `/api/v1/health`.
- Every 2xx response: `{ "data": ... , "meta"?: {...} }` via `successEnvelope`.
- Every non-2xx response: `{ "error": { "code", "message", "details"?, "requestId" } }`.
  Throw `AppError` (see `apps/api/src/errors.ts`); never format errors ad hoc.
- Parse every untrusted input (body, query, params, realtime payloads) with a schema from
  `@kismet/validation` via `parseOrThrow`.
- A new route must be authorized server-side. Never trust client-sent roles or ids.
- Never expose internal error messages or stack traces to clients.

## Database conventions

- Schema lives in `packages/database/src/schema/*.ts` (Drizzle `pg-core`), one file per domain.
- After a schema change: `npm run db:generate -- --name=<change>` (or `npm run db:generate`),
  inspect the generated SQL in `packages/database/drizzle/`, then run the database tests.
- Migrations are forward-only and append-only. Never edit an already-released migration.
- Put invariants in the database where practical: FKs with explicit `onDelete`, CHECK
  constraints, partial unique indexes. Add an index for every foreign key used in filters.
- Redis holds **ephemeral state only** (queues, presence, rate-limit buckets, caches). Anything
  that must survive a restart belongs in PostgreSQL.
- Use transactions for multi-row invariants (friendships, conversations, restriction changes).

## Frontend conventions

- Use components from `@kismet/ui` before writing new ones. If a new primitive is reusable,
  add it to `packages/ui` with a test and show it on the style guide page.
- Use design tokens (Tailwind classes generated from `packages/ui/src/styles/kismet.css`);
  no raw hex colors in app code unless demonstrating a token.
- Every list has loading / empty / error states (`LoadingState`, `EmptyState`, `ErrorState`).
- Every interactive control is reachable by keyboard, has an accessible name, and shows a
  visible focus ring. Dialogs trap focus and close on Escape.
- Respect `prefers-reduced-motion` (handled globally in `kismet.css`).
- Server state goes through TanStack Query; local UI state through React state/Zustand when a
  later phase needs a store.
- Do not show a status you did not receive from a real source (see `ApiStatusPill`).

## Workflow for every feature

1. Acceptance criteria (in the PR/commit message or doc).
2. Design (schema/API/UI) and validation/authz rules.
3. Backend + tests (unit, integration with embedded Postgres where relevant).
4. Frontend + tests, including loading/empty/error states.
5. Run `npm run format && npm run lint && npm run typecheck && npm run test && npm run build`.
6. Update docs: `PROJECT_STATUS.md`, `CHANGELOG.md`, `API.md` / `WEBSOCKET_EVENTS.md` when
   contracts change, and add an ADR for significant decisions.
7. Commit and push to `main` only when every check passes.

## Known Phase 1 traps

- `@node-rs/argon2` exposes `const enum` values that cannot be used under
  `verbatimModuleSyntax`; use `ARGON2_PARAMS` from `@kismet/auth` (numeric constants are
  documented there).
- Zod 4: `.default()` short-circuits transforms on the schema it wraps. Use
  `.optional().transform(...)` for defaults that must be parsed (see `packages/config`).
- The API bundle externalizes `pg`, `drizzle-orm` and `@node-rs/argon2` (CommonJS/native).
  Do not remove them from `apps/api/tsup.config.ts` `external`.
- Tests need no Docker: `startEmbeddedDatabase()` from `@kismet/database/testing` boots a
  real PostgreSQL 19 binary.
