# Kismet Database

PostgreSQL (17 in Docker; 19 in the embedded test harness) is the durable source of truth.
Access uses **Drizzle ORM** with `pg` (node-postgres); schema is defined in TypeScript and
migrations are plain SQL files. ADRs: [ADR-0003](docs/adr/0003-orm-drizzle.md).

- Schema: `packages/database/src/schema/*.ts`
- Migrations: `packages/database/drizzle/0000_initial_schema.sql`, `packages/database/drizzle/0001_identity_consent.sql` (+ `meta/` journal and snapshots)
- Pool/health: `packages/database/src/index.ts`
- Migrator: `packages/database/src/migrator.ts` (`MIGRATIONS_FOLDER` env overrides the default)
- Seed: `packages/database/src/seed.ts` (also exported as `@kismet/database/seed` so tests and the local stack can seed the interest catalogue)
- Test helper: `packages/database/src/testing.ts` (`startEmbeddedDatabase`)
- Migrations applied in tests and by the local stack: `0000_initial_schema` (33 tables) + `0001_identity_consent` (4 nullable columns on `users`)

Counts in the initial migration: **33 tables, 28 enums, 114 constraints** (PK/FK/CHECK/UNIQUE).

## 1. Tables by domain

### Identity (schema/identity.ts)

| Table                       | Key columns / constraints                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                     | id uuid PK, unique email (lowercase check), unique username (lowercase + format check `^[a-z][a-z0-9_]{2,23}$`), password_hash nullable, role, status, date_of_birth, age_assurance_status, age_assured_at, email_verified_at, **terms_accepted_at, terms_version, age_policy_accepted_at, age_policy_version** (added by `0001_identity_consent`), last_active_at, password_changed_at, deleted_at |
| `profiles`                  | user_id PK/FK cascade, display_name (2–40), bio (≤280), avatar/banner url, country_code (`^[A-Z]{2}$`), city, timezone, social_links jsonb array (≤5 items enforced by validation), visibility, discoverable, show_online_status                                                                                                                                                                    |
| `user_languages`            | (user_id, language_code) PK/FK cascade, is_primary, language code regex                                                                                                                                                                                                                                                                                                                             |
| `user_preferences`          | user_id PK/FK cascade; theme, locale, 7 notification toggles, dm_policy, friend_request_policy, room_invite_policy, allow_discovery                                                                                                                                                                                                                                                                 |
| `matchmaking_preferences`   | user_id PK/FK cascade; allow_random, allow_interest_matching, allow_language_matching, region_preference                                                                                                                                                                                                                                                                                            |
| `devices`                   | id PK, user_id FK cascade, fingerprint_hash, unique (user_id, fingerprint_hash), trusted, platform, browser                                                                                                                                                                                                                                                                                         |
| `sessions`                  | id PK, user_id FK cascade, unique token_hash (SHA-256), device_id FK set null, ip_hash, user_agent, expires_at > created_at, revoked_at, revoke_reason                                                                                                                                                                                                                                              |
| `email_verification_tokens` | id PK, user_id FK cascade, unique token_hash, expires_at, used_at                                                                                                                                                                                                                                                                                                                                   |
| `password_reset_tokens`     | id PK, user_id FK cascade, unique token_hash, requested_ip_hash, expires_at, used_at                                                                                                                                                                                                                                                                                                                |
| `webauthn_credentials`      | id PK, user_id FK cascade, unique credential_id, public_key, counter ≥ 0, transports[], name                                                                                                                                                                                                                                                                                                        |

### Social graph (schema/social.ts)

| Table            | Key columns / constraints                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `interests`      | id PK, unique slug (`^[a-z][a-z0-9_-]{1,39}$`), name, description, category, is_active                                                                                                                                                                                                                                                                             |
| `user_interests` | (user_id, interest_id) PK, both FK cascade; index on interest_id                                                                                                                                                                                                                                                                                                   |
| `friendships`    | id PK, requester_id / addressee_id FK cascade, requester ≠ addressee, status (pending/accepted/declined/cancelled), responded_at. **Unique partial index on `(least(requester,addressee), greatest(requester,addressee)) WHERE status IN ('pending','accepted')`** — one active friendship per pair in either direction; declined/cancelled rows remain as history |
| `blocks`         | (blocker_id, blocked_id) PK, both FK cascade, blocker ≠ blocked, reason (≤280), index on blocked_id                                                                                                                                                                                                                                                                |

### Matching (schema/matching.ts)

| Table               | Key columns / constraints                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `matches`           | id PK, user_a_id / user_b_id FK cascade, a ≠ b, kind (random/interest/language/topic/region/community/event), status (active/ended/skipped/disconnected/expired), initiator_id FK set null, call_id FK set null, filters jsonb, started_at, expires_at, ended_at ≥ started_at, ended_reason (null or completed/skipped/expired/peer_left); indexes on (user_a, started_at), (user_b, started_at), status, call_id, pair `(least(user_a,user_b), greatest(user_a,user_b), started_at)`; partial unique indexes `matches_one_active_user_a_idx` / `matches_one_active_user_b_idx` (one active match per member) |
| `matchmaking_queue` | Ephemeral waiting room: user_id PK FK cascade (one queue entry per member), filters jsonb, joined_at, joined_seq bigserial, disconnected_at, widened_at, no_match_notified_at; index on (joined_at, joined_seq). Rows are deleted on pair, leave, timeout or disconnect grace expiry                                                                                                                                                                                                                                                                                                                          |
| `matchmaking_skips` | Daily skip counter: PK (user_id, day), count ≥ 0, day `YYYY-MM-DD` UTC; used to enforce the configurable skip limit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

`matches` is the durable history used for recently-met avoidance, safety evidence and
analytics; no video or audio is stored. Queue rows are ephemeral and live in PostgreSQL
(`matchmaking_queue`) so local dev and tests need no Redis; when `REDIS_URL` is set, Redis is
used only for a short distributed pairing lock (ephemeral coordination, no personal data). See
[docs/MATCHMAKING.md](docs/MATCHMAKING.md) and
[ADR-0013](docs/adr/0013-matchmaking-queue-and-redis-fallback.md).

### Messaging (schema/messaging.ts)

| Table                       | Key columns / constraints                                                                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `conversations`             | id PK, kind (direct/group), direct_key unique, check `(kind='direct') = (direct_key IS NOT NULL)`, created_by_id FK set null, last_message_at                                                                                          |
| `conversation_participants` | (conversation_id, user_id) PK, FKs cascade, joined_at, last_read_at, is_muted, left_at                                                                                                                                                 |
| `messages`                  | id PK, conversation_id FK cascade, sender_id FK **set null** (message survives account deletion), kind, body (1–2000 chars check), reply_to_id self-FK set null, edited_at, deleted_at; index (conversation_id, created_at), sender_id |
| `message_reactions`         | (message_id, user_id, emoji) PK, FKs cascade, emoji 1–16 chars                                                                                                                                                                         |

`direct_key` is `<lower-uuid>:<lower-uuid>` built by `directConversationKey()` in
`@kismet/messaging`, so two DMs for the same pair cannot be created.

### Communities, rooms, events (schema/communities.ts)

| Table               | Key columns / constraints                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `communities`       | id PK, owner_id FK set null, unique slug, name 2–60, description ≤500, visibility (public/private), category, tags[], avatar/banner, deleted_at                                                                                                                                                                                                                                                                        |
| `community_members` | (community_id, user_id) PK, role (owner/moderator/member)                                                                                                                                                                                                                                                                                                                                                              |
| `rooms`             | id PK, community_id/owner_id/host_id FK set null, unique slug, unique sfu_room_name (nullable), name 1–60, description ≤500, visibility (public/private/invite_only), kind (open/interest/topic/temporary/scheduled/community), status (draft/scheduled/live/ended/archived/cancelled), capacity smallint **2–500**, is_temporary, scheduled/started/ended/expiry timestamps, schedule window check, tags[], cover_url |
| `room_memberships`  | (room_id, user_id) PK, role (host/co_host/moderator/participant), status (invited/joined/left/removed/kicked), invited_by_id FK set null, joined_at, left_at ≥ joined_at                                                                                                                                                                                                                                               |
| `room_invitations`  | id PK, room_id FK cascade, inviter_id FK set null, invitee_id FK cascade (nullable), unique token_hash, check `invitee_id IS NOT NULL OR token_hash IS NOT NULL`, status, expires_at, responded_at                                                                                                                                                                                                                     |
| `room_bans`         | (room_id, user_id) PK, banned_by_id FK set null, reason, expires_at                                                                                                                                                                                                                                                                                                                                                    |
| `events`            | id PK, community_id/room_id/created_by_id FK set null, title 1–100, description ≤2000, starts_at, ends_at > starts_at, timezone, visibility (public/community/invite_only), status, capacity 2–5000 (nullable), cover_url                                                                                                                                                                                              |
| `event_rsvps`       | (event_id, user_id) PK, status (going/interested/waitlisted/not_going/cancelled)                                                                                                                                                                                                                                                                                                                                       |

### Notifications, trust & safety (schema/notifications.ts, schema/trust.ts)

| Table                  | Key columns / constraints                                                                                                                                                                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `notifications`        | id PK, user_id FK cascade, type (9 types), actor_id FK set null, entity_type/entity_id, data jsonb, read_at, created_at, expires_at; indexes (user_id, created_at) and partial (user_id) WHERE read_at IS NULL                                                                   |
| `moderation_cases`     | id PK, subject_user_id FK set null, assigned_moderator_id FK set null, status (open/triaged/investigating/actioned/closed/escalated), priority (low/medium/high/urgent), summary 1–4000, resolution, opened_at, closed_at ≥ opened_at; queue index (status, priority, opened_at) |
| `reports`              | id PK, reporter_id / reported_user_id FK set null, category (8), description ≤2000, status, priority, context_type, context_id, context_snapshot jsonb, case_id FK set null, resolved_at; indexes queue, reported user, reporter, case                                           |
| `moderation_actions`   | id PK, case_id/moderator_id/target_user_id FK set null, action_type (10), reason 1–1000, notes ≤4000, metadata jsonb, created_at; indexes case, target, moderator                                                                                                                |
| `account_restrictions` | id PK, user_id FK cascade, type (warning/feature_restriction/suspension/ban), scopes[], reason 1–1000, issued_by_id FK set null, moderation_action_id FK set null, starts_at, expires_at > starts_at (nullable = permanent), lifted_at, lifted_by_id FK set null                 |
| `audit_logs`           | id bigserial PK, actor_id FK set null, actor_role, action, entity_type, entity_id, ip_hash, user_agent, metadata jsonb, created_at; indexes actor, entity, action, created_at. Append-only by convention (no update/delete code path)                                            |

## 2. Conventions

- **IDs**: UUID v4 via `gen_random_uuid()` (PostgreSQL built-in). `audit_logs` uses bigserial.
- **Timestamps**: `timestamptz`, default `now()`. Application layer sets `updated_at`.
- **Enums**: PostgreSQL enums; add values with `ALTER TYPE ... ADD VALUE` in a new migration.
- **Delete behaviour** is explicit on every FK: `cascade` for owned children (profiles,
  preferences, sessions, memberships), `set null` for authorship/actor references
  (messages.sender_id, audit_logs.actor_id, moderation actor ids, room owner/host).
- **Pagination**: keyset/cursor pagination using indexed columns; `PAGINATION.defaultLimit = 20`,
  max 100 (`@kismet/shared`).
- **Privacy**: no raw IP columns; only `ip_hash` (keyed HMAC, see `@kismet/security`).
- **No media**: no video/audio blobs, no recording metadata table.

### Phase 2 identity columns (`0001_identity_consent`)

`0001_identity_consent.sql` adds four nullable columns to `users`:
`terms_accepted_at` (timestamptz), `terms_version` (text), `age_policy_accepted_at`
(timestamptz), `age_policy_version` (text). Registration stores the acceptance time and the
policy versions from `@kismet/shared` (`TERMS_VERSION` and `AGE_POLICY_VERSION`, both
`2026-01`). `age_assurance_status` remains `self_declared` for every self-registered account:
self-declared date of birth is a policy gate, not proof of age, and the age-assurance
provider adapter (`AGE_ASSURANCE_PROVIDER=none`) is a Phase 7 item
([ADR-0007](docs/adr/0007-age-assurance-boundary.md)). The columns are nullable so existing
seeded/demo rows remain valid.

### Phase 4 matchmaking (`0003_matchmaking`)

`0003_matchmaking.sql` adds `same_timezone` to `region_preference`, creates
`matchmaking_queue` and `matchmaking_skips`, and extends `matches` with `call_id`, `filters`,
`expires_at`, the pair-history index, the two partial unique active-match indexes and the
outcome check constraint. No media columns exist.

## 3. Migration workflow

```bash
# 1. Edit packages/database/src/schema/*.ts
# 2. Generate SQL + journal from the schema diff
npm run db:generate -- --name=add_something
# 3. Review the generated SQL in packages/database/drizzle/ (never edit a released migration)
# 4. Apply to your local database
npm run db:migrate
# 5. Optional: seed demo data and verify
npm run db:seed && npm run db:verify
# 6. Run the tests (they apply all migrations to a fresh embedded PostgreSQL)
npm run test -w @kismet/database
```

`DATABASE_URL` is read from the environment (the CLI loads the repository root `.env` if
present). In containers, the `migrate` service runs `apps/api/dist/migrate-cli.js` with
`MIGRATIONS_FOLDER=/app/migrations`. Test helper: `startEmbeddedDatabase()` +
`runMigrations(pool)` from `@kismet/database/testing` / `@kismet/database/migrator`.

## 4. Seed data (idempotent, local only)

Fixed UUIDs in `SEED_IDS`; `ON CONFLICT DO NOTHING` everywhere. Creates: 16 interests; users
`mira`, `noah`, `kai` (`@kismet.local`, password from `SEED_DEMO_PASSWORD`); profiles,
languages, preferences, interests; accepted friendship (mira↔noah) and pending (kai→mira);
one ended match; community "Slow Mornings"; scheduled room "Sunday Film Club" + event + RSVPs;
direct conversation with 3 messages + reaction; event reminder notification; open moderation
case + spam report; one audit log row. Output reports live row counts. Guarded against
`NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true`.

## 5. Retention and cleanup (planned)

No cleanup jobs exist yet. Planned: purge expired/revoked sessions and used/expired tokens;
purge expired notifications and room invitations; expire temporary rooms; close stale cases;
aggregate/anonymize old matches; retain audit logs per policy. Indexes on `expires_at` columns
are already present to support these jobs. Also planned: database role separation (app role
without DDL), append-only enforcement for `audit_logs` (revoke UPDATE/DELETE or trigger).

### Phase 5 social layer (`0004_social_layer`)

- **`profiles.show_recently_met`** (boolean, default `true`): hides a member from other
  members' recently met lists when off.
- **`user_preferences`**: new `notify_reconnects` boolean (default `true`); `dm_policy`
  column default changed to `friends`, and existing `everyone` rows are updated to `friends`
  so the Phase 5 default is friends-only (members can opt back to everyone in privacy
  settings).
- **`notification_type`**: added enum value `matchmaking_reconnect`.
- **`recently_met`**: `id`, `user_id`, `other_user_id`, `match_id`, `call_id`, `met_at`;
  foreign keys cascade/set null, unique `(user_id, match_id)` and index `(user_id, met_at)`,
  check `user_id <> other_user_id`. Two rows are written when a matchmaking call is accepted
  (one per member), from the `matches` row linked by `call_id`; clearing deletes only the
  caller's rows, and hidden peers are filtered at read time.
- **Indexes**: `friendships_pair_idx` on the canonical unordered pair for list/mutual
  queries, `message_reactions_message_idx` for reaction loading; existing
  `friendships_canonical_pair_unique` (partial on pending/accepted), `blocks` primary key,
  `messages_conversation_created_idx` and `conversation_participants_user_idx` cover the
  Phase 5 list and pagination paths.
- **Receipts** use the existing `conversation_participants.last_read_at`; there is no
  per-message receipt table. Read state for a message is derived as
  `peer.last_read_at >= message.created_at`. Soft delete sets `messages.deleted_at` and
  replaces `messages.body` with `[deleted]`; original content is not retained.
- **Reports** reuse `reports` with `context_type = 'message'`, `context_id = message.id` and
  a minimal `context_snapshot` of conversation/message ids only.

## Phase 6 migration — rooms, events and invites

`packages/database/drizzle/0005_rooms_events.sql` extends the Phase 1 community tables in
place. The embedded database test now expects **38 tables** (including the new
`room_join_requests`) and applies `0000`–`0005` on PostgreSQL 19.

### New table

| Table                | Notes                                                                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room_join_requests` | `id` PK, `room_id` FK cascade, `user_id` FK cascade, `status` (`pending`/`approved`/`rejected`/`cancelled`), `message?`, `responded_by_id` FK set null, `responded_at`, `created_at`; unique partial index `(room_id, user_id) WHERE status = 'pending'`; indexes on `(room_id, status)` and `(user_id, status)` |

### Extended tables

- `rooms`: `category`, `language` (`^[a-z]{2}$` when set), `interests text[]`, `join_policy`
  (`room_join_policy` enum, default `open`), `is_locked boolean default false`; discovery
  index `(visibility, status, category)`. Existing `max_members`, `visibility`, `status`,
  `expires_at`, `owner_id`/`host_id`, `community_id` are reused.
- `room_memberships`: already has `(room_id, user_id)` PK, `role` (`host`/`co_host`/
  `moderator`/`participant`), `status` (`active`/`left`/`kicked`/`banned`), joined/left
  timestamps; service uses upsert on rejoin and blocks rejoin for active bans.
- `room_invitations`: adds `max_uses integer`, `use_count integer default 0`, `revoked_at`,
  `revoked_by_id` FK set null; check `use_count >= 0` and `max_uses` between 1 and 1000 with
  `use_count <= max_uses`; unique partial index `(room_id, invitee_id) WHERE status =
'pending' AND invitee_id IS NOT NULL`. `token_hash` stores only SHA-256 of link tokens.
- `room_bans`: existing `(room_id, user_id)` PK, `banned_by_id`, `reason?`, `expires_at?`,
  `created_at`; active bans are `expires_at IS NULL OR expires_at > now()`.
- `events`: adds `reminder_sent_at`, `cancelled_at`, `cancelled_by_id` FK set null; partial
  index `events_reminder_idx (starts_at) WHERE reminder_sent_at IS NULL`.
- `event_rsvps`: existing `(event_id, user_id)` PK with `status` (`going`/`interested`/
  `declined`/`not_going`), `created_at`, `updated_at`; service upserts and enforces capacity
  for `going`.
- `conversations`: adds `room_id uuid` FK `rooms(id) ON DELETE CASCADE`, unique index
  `conversations_room_unique`; the check `conversations_kind_target` becomes: direct
  conversations require `direct_key` and no `room_id`; group conversations allow a room link.
  Room chat messages use existing `messages` (`conversation_id` FK cascade) and are deleted
  with the room through the conversation cascade.
- Notifications: `notification_type` enum gains `event_cancelled` (existing `room_invite`,
  `event_reminder` and related types are reused).

All room-owned rows (memberships, join requests, invitations, bans, events, conversations,
messages) cascade on room deletion. Expired temporary rooms are ended by the service sweeper
(rows kept for history; discovery and joins exclude them).
