# ADR-0011: Self-contained local stack and Playwright E2E on embedded PostgreSQL

- Status: Accepted
- Date: 2026-12-18
- Phase: 2

## Context

The build environment has no Docker or system PostgreSQL. Integration tests already use
`embedded-postgres` (real PostgreSQL 19 binaries downloaded as a dev dependency). To review
the member app by hand and to run a real browser flow (register → verify → login → edit →
logout), we need the API, a migrated + seeded database and the web dev server without
external services or accounts.

## Decision

- **`e2e/stack.ts`** exports `startStack()` / `stopStack()`: it boots an embedded PostgreSQL,
  applies all migrations, seeds the demo data, starts the API (`tsx src/server.ts`) on :4000
  with `EMAIL_TRANSPORT=console`, `UPLOAD_DIR` in a temp directory, generous rate limits and
  seeded IP-hash secret, and starts the Vite dev server on :3000 with `VITE_API_URL=` so
  the browser calls the API same-origin through the Vite proxy. It polls `/healthz` and `/`
  until both answer.
- **`npm run stack:local`** (`e2e/serve.ts`) starts the same stack interactively and shuts
  everything down on SIGINT/SIGTERM. Demo login: `mira@kismet.local` /
  `kismet-demo-password`; verification/reset links are visible in the UI and at
  `/api/v1/dev/inbox`.
- **Playwright** (`@playwright/test`, root dev dependency): `playwright.config.ts` uses
  `e2e/global-setup.ts` (calls `startStack()` and stores it on `globalThis`) and
  `e2e/global-teardown.ts` (kills child processes, stops PostgreSQL, removes the upload
  directory). One worker, no parallel tests. `e2e/auth-flow.spec.ts` drives the browser
  through register, verification via the dev link, login, onboarding, public profile view,
  profile edit + save, logout, protected-route redirect, second login landing on Home, and a
  wrong-password error.
- Tests never assert that an email was delivered: they read the `devLink` from the URL, which
  the API exposes only in non-production with the console transport.

## Alternatives considered

- **Docker Compose for E2E:** unavailable in the build environment and heavier to start per
  run; Compose remains the deployment-oriented stack.
- **Mocking the API in the browser test:** would not prove the real cookie/CSRF/session
  behaviour.
- **Committing a seeded SQLite/JSON fixture:** the product is PostgreSQL-only; using the real
  engine keeps tests honest.

## Consequences

- `npm run test:e2e` needs Playwright's Chromium and its OS libraries (`npx playwright install
chromium` plus system packages). In the build sandbox Chromium could not launch
  (`libglib-2.0.so.0` missing, no root), so the committed spec was **not executed there**;
  the same flow was run against the live stack in the hosted cloud browser and passed.
- Ports 3000 and 4000 must be free while the stack runs. If port 3000 is taken, Vite fails
  fast (`--strictPort`).
- `stack:local` is a development-only convenience; it uses `NODE_ENV=test` and a fixed local
  IP-hash secret and must never be used for a deployment.
