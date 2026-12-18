# Matchmaking engine (Phase 4)

The matchmaking engine pairs waiting members for a spontaneous 1:1 video call, reusing the
Phase 3 call signaling and `calls` record. It works through Socket.IO alone; the web page is a
client of the same events.

## Rules

- **One queue, one match.** A member has at most one `matchmaking_queue` row (primary key) and
  at most one active `matches` row (partial unique indexes on both user sides). A second join
  is rejected with `CONFLICT` (`ALREADY_QUEUED` / `ALREADY_MATCHED`). Self-matching is
  impossible: candidates exclude the caller's own id.
- **Filters are optional** (`@kismet/validation` `matchmakingFiltersSchema`):
  `sharedInterests` (boolean), `language` (from the member's profile languages), `topic` (one
  of the member's interest slugs), `region` (`any` | `same_country` | `same_timezone`), and
  `widenIfWaiting` (boolean, default true). Invalid filter values are rejected before
  queueing. No exact location is ever used: only country and IANA timezone.
- **Filters are mutual.** Both members' filters must hold for the pair. Empty filters match
  any eligible member.
- **Eligibility.** Only `active`, non-deleted accounts with a profile and no active
  suspension/ban or `feature_restriction` covering matchmaking may queue or be matched.
  Blocks are enforced in both directions; blocked pairs are never matched.
- **Fairness (FIFO within compatibility).** Candidates are ordered by `joined_at` then
  `joined_seq`. The longest-waiting compatible candidate wins. Scores from
  `@kismet/matchmaking` use weights: interests 0.35, language 0.25, topic 0.20,
  region/timezone closeness 0.20. Scores are available for diagnostics; FIFO decides the pair
  so an older waiter is never starved by newer joins.
- **Recently met avoidance.** A pair met inside `MATCHMAKING_AVOID_WINDOW_MINUTES` (default 120) is never rematched. Pairs met inside `MATCHMAKING_AVOID_ESCALATION_HOURS` (default 168) are deprioritized (clear candidates win first); the penalty escalates with the number
  of encounters. If only discouraged candidates wait, the longest-waiting one is used.
- **Widening.** When `widenIfWaiting` is on and a member waited past
  `MATCHMAKING_WIDEN_AFTER_SECONDS` (default 20), the sweeper relaxes their filters
  (`sharedInterests=false`, `language=null`, `topic=null`, `region=any`) and tries to pair
  them again. Members can also widen immediately with `matchmaking:widen`. The member is told
  honestly when nothing matches: `matchmaking:no_match` ("No match right now. Keep waiting or
  widen your filters.") after `MATCHMAKING_NO_MATCH_NOTICE_SECONDS` for restrictive filters.
- **Queue timeout.** After `MATCHMAKING_QUEUE_TIMEOUT_SECONDS` (default 300) a waiting member
  is removed and receives `matchmaking:timeout`.
- **Disconnects.** If the member's last socket drops while queued, the queue row is kept for
  `MATCHMAKING_DISCONNECT_GRACE_SECONDS` (default 15) and then removed. A reconnect clears the
  marker and `matchmaking:status` restores their place. For an active match, the Phase 3 call
  grace applies: reconnect within the call grace restores the call (`call.active`); otherwise
  the call ends `peer_left`, the match outcome is `peer_left`, and the peer is notified
  (`call.ended` + `matchmaking:ended`).
- **Skip and requeue.** `matchmaking:skip` ends the current match and its call with outcome
  `skipped`, counts one skip for the UTC day (`matchmaking_skips`), and requeues the skipper
  with the same filters when they are under `MATCHMAKING_SKIP_DAILY_LIMIT` (default 50).
  Over the limit returns `RATE_LIMITED` and leaves the match and call active.
- **Match TTL.** Every active match has `expires_at` (`MATCHMAKING_MATCH_TTL_SECONDS`,
  default 3600). The sweeper ends stale matches with outcome `expired` and ends the linked
  call with reason `expired`.
- **Outcomes.** `matches.ended_reason` is one of `completed` (accepted call ended by
  hangup), `skipped` (skip or rejected/cancelled/no_answer before connection), `expired`
  (TTL), `peer_left` (unrecovered disconnect, session end/expiry, unexpected end).

## Queue coordination and Redis fallback

Queue rows live in PostgreSQL (`matchmaking_queue`). Pairing runs in one database transaction
that takes `pg_advisory_xact_lock(hashtext('kismet_matchmaking'))`, finds the FIFO candidate,
inserts the `calls` row and the `matches` row, and deletes both queue rows atomically. Unique
constraints (queue primary key, one-active-match indexes, one-active-call indexes) are the
final invariant.

When `REDIS_URL` is set, the engine also wraps pairing in a short Redis distributed lock
(`SET kismet:mm:pairing_lock <token> PX 5000 NX`, released with a compare-and-delete Lua
script). If Redis is unavailable, pairing still proceeds under the PostgreSQL advisory lock.
Redis holds no durable or personal data; it is ephemeral coordination only. Without Redis
(default local dev and tests) the PostgreSQL path is used on its own.

**Honest gap:** the Redis lock path is implemented but was not executed in the build sandbox
(no Redis server available). The PostgreSQL path and all invariants are exercised against real
embedded PostgreSQL in tests.

## Timers

Ring timers, disconnect grace and the matchmaking sweeper run in-process in the API server
(one tick per second by default). A multi-replica deployment should rely on the unique
constraints for correctness; shared timers or a single sweeper replica is a follow-up (same
limitation as Phase 3 call timers).

## Audit

`audit_logs` records `matchmaking.join`, `matchmaking.leave`, `matchmaking.match`,
`matchmaking.skip`, `matchmaking.timeout`, `matchmaking.expire`, `matchmaking.no_match_notice`
and `matchmaking.end` with ids, mode, region and outcome only. No emails or private fields are
logged. `matches` stores the pair, kind, filters used, linked call id, timestamps, TTL and
outcome; no video or audio is stored.

## Events and privacy

See [WEBSOCKET_EVENTS.md](../WEBSOCKET_EVENTS.md). Match events carry the match id, call id,
role, mode, shared interest **names**, a common language code and the same minimal peer card
as call signaling (id, username, display name, avatar URL). No emails, dates of birth, block
lists or exact locations are emitted.

## Engine and frontend code

- `packages/matchmaking/src/index.ts`: pure scoring, filters, FIFO selection, avoidance,
  queue estimates and outcome mapping.
- `apps/api/src/services/matchmaking-service.ts`: queue, pairing transaction, skips, TTL.
- `apps/api/src/matchmaking.ts`: Socket.IO handlers, sweeper, audit and event emission.
- `apps/api/src/signaling.ts`: `call.ringing` for the matched caller, `endCallFromMatch` used
  by skip and expiry, and an `onCallEnded` hook that closes the linked match.
- `apps/web/src/lib/match-engine.ts`, `match.tsx`, `match-context.ts`, `pages/Match.tsx`:
  filters, queue screen, matched handoff, no-match, timeout, error, reconnect, skip and widen
  states; Home links to `/match`.
- `e2e/match-flow.spec.ts`: two browser contexts press Start matching and connect in a live
  call on CI.

## Configuration

See `.env.example` and `@kismet/config`: `MATCHMAKING_QUEUE_TIMEOUT_SECONDS`,
`MATCHMAKING_NO_MATCH_NOTICE_SECONDS`, `MATCHMAKING_WIDEN_AFTER_SECONDS`,
`MATCHMAKING_DISCONNECT_GRACE_SECONDS`, `MATCHMAKING_MATCH_TTL_SECONDS`,
`MATCHMAKING_SKIP_DAILY_LIMIT`, `MATCHMAKING_AVOID_WINDOW_MINUTES`,
`MATCHMAKING_AVOID_ESCALATION_HOURS`, `MATCHMAKING_AVG_MATCH_SECONDS`.

## Decision record

See [ADR-0013](adr/0013-matchmaking-queue-and-redis-fallback.md).
