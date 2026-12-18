# ADR-0014: Direct message delivery, ordering and read receipts

- Status: Accepted
- Date: 2026-12-18
- Phase: 5

## Context

Phase 5 needs direct messages between members that stay reliable when HTTP and Socket.IO are
used together. Requirements: only participants may read or write a conversation; content
limits and rate limits; XSS-safe rendering; reliable ordering with ids the client can
reconcile; read receipts and ephemeral typing; reactions, soft delete, reports and blocking;
real-time events only to participants; no message content in logs; compatibility with the
existing `conversations`, `conversation_participants`, `messages` and `message_reactions`
tables from Phase 1 and the authenticated Socket.IO gateway from Phase 2.

## Decision

- **PostgreSQL is the source of truth.** A message is persisted before any realtime event is
  emitted. REST (`POST /api/v1/conversations/:id/messages`) and Socket.IO
  (`message:send`) call the same `MessagingService.sendMessage`, which validates the
  participant, checks blocks/restrictions and the recipient's `dm_policy`, normalizes and
  limits the body (NFC, no control characters, max 2000 code points via
  `@kismet/messaging`), applies a per-user send rate limit and inserts the row. The direct
  conversation key (`least(uuid):greatest(uuid)`) with a unique index guarantees one
  conversation per pair.
- **Ordering uses `(created_at, id)`** (timestamp with timezone plus UUID tiebreaker) and the
  existing `messages_conversation_created_idx`. History pagination is newest-first in SQL,
  returned oldest-to-newest per page, with an opaque base64url cursor of `createdAt|id` and
  `(created_at, id) < (cursor)` so concurrent inserts never duplicate or skip rows.
  Conversation list pagination uses `(coalesce(last_message_at, created_at), id)`.
- **Client reconciliation uses `clientId`.** The web client renders an optimistic pending
  message with `clientId`; the server echoes the same `clientId` in the HTTP response and the
  `message:new` payload, so the client replaces the pending row by `clientId` or server id and
  ignores duplicates. Pending/failed states are UI-only.
- **Realtime fan-out is per-user channels.** After commit the service emits
  `message:new`/`message:reaction`/`message:deleted`/`message:read` to both participants'
  `userChannel` rooms via a small in-process `RealtimeBus` attached to the Socket.IO server.
  A non-participant never receives the event and is rejected with `FORBIDDEN` before any
  database write. Socket handlers re-check session validity, parse payloads with Zod and
  apply per-user sliding-window rate limits. Message bodies are never logged.
- **Read receipts use `conversation_participants.last_read_at`** instead of a per-message
  receipt table. Opening a thread sends `message:read` with the latest message id; the
  participant row is advanced monotonically to the message's `created_at` (or `now()` when no
  id is given) and `message:read { conversationId, userId, lastReadAt, messageId }` is
  broadcast to both participants. History computes `readByPeer` as
  `peer.last_read_at >= message.created_at` for the sender's messages. This is O(1) storage
  per participant and converges across devices and reloads; it intentionally does not expose
  per-device read timestamps.
- **Typing is ephemeral.** `message:typing` is authorized like a send (participant, block,
  session) and relayed as `typing` only to the peer's channel; nothing is written to the
  database and the client expires the indicator after a few seconds.
- **Reactions** are rows in `message_reactions` keyed by `(message_id, user_id, emoji)`.
  Add is idempotent; remove deletes only the caller's row; the full aggregated reaction list
  is returned and broadcast. Reactions on deleted messages are refused (`CONFLICT`).
- **Soft delete** is sender-only: set `deleted_at = now()` and replace `body` with
  `[deleted]` so the original content is not retained. APIs return `deleted: true` with an
  empty `body`, previews say "Message deleted", and `message:deleted` updates open threads.
- **Safety actions**: reporting a message creates a `reports` row with
  `context_type = 'message'` and only conversation/message ids in the snapshot. Blocking from
  a conversation writes a block row, removes pending/accepted friendship rows and hides the
  conversation from lists; all sends check blocks both ways.
- **Notifications are coalesced**: at most one unread `message` notification exists per
  recipient and conversation (`entity_type = conversation`, `entity_id = conversation id`);
  a new one is created only after the previous is read. The notification stores ids only,
  honours `notify_messages` at creation time, respects conversation mute, and is pushed as
  `notification:new` when created.

## Alternatives considered

- **Per-message delivery/read receipt rows**: rejected for Phase 5 because one `last_read_at`
  per participant answers read state without quadratic growth; per-message receipts can be
  added later if group conversations need them.
- **Client-side sorting / local-only delivery**: rejected; refreshes would lose or reorder
  messages. Persist-first with server ordering keeps devices consistent.
- **Storing read receipts as a separate watermark message id**: considered; timestamps are
  enough for 1:1 and survive message deletion/import without extra joins. Clock ties are
  resolved by comparing `>=` on server timestamps.
- **Redis pub/sub for fan-out**: not required for a single API process; the `RealtimeBus`
  keeps the path simple and testable. Multi-replica deployments will need a shared bus (same
  limitation as the in-process rate limits).

## Consequences

- Message history, unread counts, reactions, receipts and deletion converge after reload;
  realtime events are optimization only. The rate limits are per process in memory, so
  multi-replica deployments need shared counters; database authorization and validation still
  hold.
- Read receipts mean "the peer's participant watermark is at or after this message", not a
  per-device receipt. Typing is best effort and never persisted.
- Browser push remains unbuilt; only live Socket.IO pushes and persisted in-app notifications
  exist. No SMS/email message notifications are sent.
