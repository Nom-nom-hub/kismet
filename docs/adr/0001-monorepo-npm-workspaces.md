# ADR-0001: Monorepo with npm workspaces and source-only internal packages

- Status: Accepted
- Date: 2026-12-18
- Phase: 1

## Context

Kismet spans two browser apps (member app + public site, admin console), one API server and a
set of domain libraries that both the API and the apps need (validation, shared types,
security rules, matchmaking scoring, messaging helpers, WebRTC config). The directive asks
for pnpm or npm workspaces and for the shared packages not to be abstracted for their own
sake. The build environment has npm but not pnpm. TypeScript 7 (native) is not yet supported
by typescript-eslint, so TypeScript 5.9 is pinned.

## Decision

- One repository, **npm workspaces** (`apps/*`, `packages/*`).
- Workspace packages (`@kismet/*`) export TypeScript **source** directly through `exports`
  (`"./src/index.ts"`); they have no build step of their own. Consumers that bundle (Vite for
  the apps, tsup for the API) compile the source; Vitest runs it directly.
- Only deployable apps build: `apps/web` and `apps/admin` with Vite, `apps/api` with tsup.
- Every package has a narrow responsibility and its own tests; shared code goes in a package
  only when at least two consumers need it or it carries domain rules worth testing alone.
- Workspace dependencies use `"*"` and stay pinned by the root lockfile.
- The API bundle keeps native/CJS dependencies external (`pg`, `drizzle-orm`,
  `@node-rs/argon2`) and inlines `@kismet/*` so runtime output is self-contained apart from
  `node_modules`.

## Consequences

- One `npm install`, one lockfile, one set of tooling configs (TypeScript, ESLint, Prettier).
- Fast iteration: no watch/rebuild chain across packages.
- Trade-off: a package cannot be published as-is without adding a build; acceptable, because
  none is published.
- TypeScript version is tied to tooling support (5.9 line until typescript-eslint supports
  newer native compilers).
- Phases 2–10 add code inside the same structure; no new tooling is needed.
