# Changelog

All notable changes to Kismet are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/) and the project uses Semantic Versioning once
it reaches 1.0.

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
