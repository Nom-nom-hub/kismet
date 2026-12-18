# ADR-0003: Drizzle ORM with plain SQL migrations on PostgreSQL

- Status: Accepted
- Date: 2026-12-18
- Phase: 1

## Context

Kismet needs 33 related tables with strict integrity (partial unique indexes, check
constraints, explicit cascade/set-null semantics), typed queries, migrations that are easy to
review, and a test setup that can run the real database. The directive allows Prisma or
Drizzle. The build environment had no project lockfile yet; the Prisma toolchain was moving
through major versions (schema engine changes, new client generator), and its driver adapters
add moving parts for a greenfield schema with heavy use of Postgres-specific features
(enums, partial indexes, check constraints, `least()/greatest()` expressions).

## Decision

- **Drizzle ORM 0.45** with `pg` (node-postgres) and **drizzle-kit 0.31** for generation.
- Schema is TypeScript in `packages/database/src/schema/*.ts`, one file per domain.
- Migrations are SQL files in `packages/database/drizzle/` applied by Drizzle's migrator
  (`drizzle-orm/node-postgres/migrator`) from a small custom runner that honors
  `MIGRATIONS_FOLDER`. The initial migration is hand-reviewed SQL (written to match the schema)
  with the drizzle journal applied so future `db:generate` runs diff against it correctly.
- All invariants that can live in the database do: check constraints, unique indexes,
  partial unique indexes (active friendship pair, unread notifications), FK delete actions.
- Integration tests boot a throwaway **real PostgreSQL 19** via `embedded-postgres` from a
  non-root environment, apply the actual migrations and test constraints and seed; no mocks.
- Pool creation is lazy (`getPool()`); health checks use `select 1` with timeout.

## Alternatives considered

- **Prisma**: excellent DX, but a separate schema language and generated client toolchain,
  heavier runtime/binary, and less direct control over partial indexes/check constraints in
  the schema. Drizzle keeps one TypeScript source and SQL-first migrations.
- **Kysely / raw pg**: good SQL control but more hand-written typing for 33 tables.

## Consequences

- Typos in SQL column names are caught by SQL, not the type system; tests against embedded
  PostgreSQL cover the initial schema and must cover every new migration.
- No "magic" ORM layer: queries are explicit and predictable, and N+1 is visible in code.
- `embedded-postgres` is a dev dependency only; production uses a normal PostgreSQL service.
- Foundation pin: if drizzle-kit's generator disagrees with the hand-written initial
  migration's snapshot, the fix is to regenerate the snapshot in a later migration — verify
  with `npm run db:generate` in Phase 2 before adding new tables.
