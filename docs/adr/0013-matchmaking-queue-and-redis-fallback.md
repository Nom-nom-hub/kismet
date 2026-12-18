# ADR-0013: Matchmaking queue coordination in PostgreSQL with an optional Redis lock

- Status: Accepted
- Date: 2026-12-18
- Phase: 4

## Context

Phase 4 needs an atomic matchmaking queue: concurrent joins must never create a duplicate or
self-match, never put one member in two matches or two queue entries, and never match a blocked
pair. The build sandbox has PostgreSQL (embedded, used by tests) but no Redis server, so the
engine must work without Redis while using Redis for coordination when `REDIS_URL` is set.
Pairing must also reuse the Phase 3 `calls` record and signaling instead of duplicating them.

## Decision

- **Queue state lives in PostgreSQL (`matchmaking_queue`)**, one row per waiting member with
  filters, `joined_at`, `joined_seq` and disconnect/widen/no-match markers. The primary key on
  `user_id` makes a double join impossible. Queue rows are ephemeral: they are deleted on
  pairing, leave, timeout or disconnect grace expiry. Redis holds no queue data.
- **Pairing is one transaction under a transaction-scoped advisory lock**
  (`pg_advisory_xact_lock(hashtext('kismet_matchmaking'))`). Inside it: check the member is
  not already queued/matched/in a call, insert the queue row, load blocked/restricted/busy
  candidates and encounter history, pick the longest-waiting compatible candidate (FIFO),
  insert the `calls` row (`ringing`) and the `matches` row (`active`, `call_id`, filters,
  `expires_at`), and delete both queue rows. Unique partial indexes on `matches` (one active
  match per user side) and `calls` are the final invariant.
- **Redis is an optional distributed lock** when `REDIS_URL` is set: `SET
kismet:mm:pairing_lock <token> PX 5000 NX` with a compare-and-delete Lua release. If Redis
  is down or absent, pairing proceeds under the PostgreSQL lock. Redis is used for ephemeral
  coordination only and stores no personal data.
- **Outcomes are four values**: `completed`, `skipped`, `expired`, `peer_left` in
  `matches.ended_reason` (check constraint). Status maps from outcome. Matches store pair,
  mode (`kind`), filters used, timestamps, call id and TTL; no media.
- **Calls are reused**: matching inserts a `calls` row and the caller receives `call.ringing`
  while the callee receives the existing `call.incoming`. Accept/offer/answer/ICE/hangup use
  the Phase 3 handlers unchanged. The signaling layer calls an `onCallEnded` hook so every
  end path updates the linked match.
- **Pure rules live in `@kismet/matchmaking`** (scoring, mutual filters, FIFO selection,
  avoidance tiers, widening, queue estimators, outcome mapping) and are unit tested without
  infrastructure.
- **Timers are in-process**: a one-second sweeper expires stale matches, queue timeouts,
  disconnected queue entries, auto-widening and no-match notices, and pushes live queue
  position/estimate updates.

## Alternatives considered

- **Redis sorted set as the primary queue**: rejected for the default path because the
  sandbox and CI have no Redis; it would also duplicate state that must stay consistent with
  PostgreSQL matches and calls. The optional Redis lock gives cross-replica coordination
  without a second source of truth.
- **Pairing in application memory**: rejected; it would break under concurrency and restart.
- **Ranking purely by compatibility score**: rejected; it can starve older waiters. FIFO
  within compatibility is the primary rule and score is recorded for diagnostics.

## Consequences

- Concurrent joins are proven safe against real embedded PostgreSQL (12 concurrent joiners,
  blocked pairs, duplicate joins). The Redis lock path is implemented but **not executed** in
  this sandbox; verify it on a machine with Redis before relying on multi-replica pairing.
- The sweeper and rate limits are per API process. Multiple replicas need one sweeper or
  shared timers; database constraints still prevent duplicate matches.
- The `matchmaking_queue` table is ephemeral but lives in PostgreSQL; operators may truncate
  it safely when the API is stopped.
