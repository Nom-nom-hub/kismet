# ADR 0018 — Advanced product layer (Phase 9)

Status: Accepted · 2026-12-18

## Context

Phase 9 adds six member-facing features on top of the verified Phase 8 tree: circles,
interest discovery, positive-only reputation, conversation prompts/preferences, community
activities, and opt-in advanced matching weights. Each needs a real migration, API, member-app
screens with loading/empty/error states, tests and honest status reporting. Nothing may be
punitive, popularity-based, or depend on a paid or external service.

## Decision

### Schema (migration `0008_advanced_phase9.sql`)

- **Circles**: `circles`, `circle_members`, `circle_join_requests`, `circle_invitations`,
  `circle_posts`, `circle_post_replies`. Circle size is bounded in the database
  (`max_members` between 3 and 25). Join policies: `open`, `request`, `invite`. Roles:
  `owner`, `moderator`, `member`. `discoverable=false` hides a circle from lists/search and
  from non-members. Rooms and events gain a nullable `circle_id` (set null on delete) so they
  can be linked to one circle. The discussion feed is readable and writable by members only.
- **Interest discovery** reuses existing `interests`, `user_interests` and `rooms.interests`.
  No new tables. `PublicProfile.sharedInterests` adds the mutual-interest signal for signed-in
  viewers only.
- **Reputation**: append-only `reputation_events` (points constrained 1..10, unique per
  `(user_id, kind, source_type, source_id)` so every award is idempotent), opt-in positive
  `conversation_feedback` (one row per rater and match), and `member_badges` derived only
  from positive events.
- **Prompts**: catalog tables `prompt_decks` and `prompts` seeded by the migration (safe
  static content), plus `conversation_preferences` (opt-in, depth light/medium/deep, up to 8
  topic slugs).
- **Activities**: catalog `community_activities` seeded by the migration, `activity_favorites`,
  and `language_exchange_preferences`.
- **Advanced matching**: `matchmaking_preferences.advanced_matching_enabled` defaults to
  `false`.

### Reputation rules (implemented in `apps/api/src/services/reputation-service.ts`)

Positive-only; no rule or endpoint subtracts points or enables punitive scoring.

| Kind                   | Award                                                                                                               | Points              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------- |
| conversation_completed | 1:1 match marked completed and lasting at least 60 seconds                                                          | +2                  |
| positive_feedback      | Another member marks a post-call conversation as helpful                                                            | +2                  |
| good_standing          | Each full 30-day period of an active account with no active restriction                                             | +1 (max 12 periods) |
| helpful_report         | A report by the member linked to a case with a moderation action (warn / content_remove / restrict / suspend / ban) | +2                  |

Points never count followers, likes, time online, message volume or people met. The member
sees a full breakdown (`GET /api/v1/me/reputation`) and the same rules in the UI and
`docs/REPUTATION.md`. Neutral feedback is stored and awards nothing. Badges are derived only
from these positive counts.

### Circles rules

- Owner creates a circle and is the only member who can close it or change roles. Owners
  cannot leave; they close the circle.
- Join rules: `open` joins directly (capacity checked), `request` creates a pending request
  the owner/moderator approves or rejects, `invite` requires an invitation from the owner or
  a moderator that the invitee accepts. Capacity is re-checked on approval and acceptance.
- Owners and moderators can remove members (moderators cannot remove other moderators or the
  owner). Members can leave. Closed circles are read-only and hidden from non-members.
- Blocks are enforced both ways: blocked owners hide circles, blocked users cannot be
  invited or join, and feed entries from blocked users are filtered out.
- Reports use the existing safety report boundary (`POST /api/v1/reports`, `contextType:
other`, `contextId` = circle id).

### Advanced matching weights (in `@kismet/matchmaking`)

Applied only when **both** members set `advanced_matching_enabled = true`. Otherwise the
existing FIFO compatibility behavior is unchanged.

```
advancedScore = 0.6 * compatibility + 0.2 * reputation + 0.2 * sharedInterests
```

- `compatibility` is the existing Phase 4 `scoreCompatibility` score (0..1).
- `reputation` is the average of both members' normalised positive reputation:
  `min(1, max(0, points) / 20)`. It can never be negative.
- `sharedInterests` is the Jaccard overlap of the two profiles' interest slugs.
- Ranking only reorders the oldest **10** compatible candidates (`ADVANCED_FIFO_WINDOW`),
  preserving FIFO fairness: nobody can be starved indefinitely by newer joins, and ties keep
  FIFO order. Blocks, restrictions and the recently-met hard avoid window are applied before
  ranking and are never bypassed.

### Privacy and safety boundaries

- No video or audio is recorded or stored; prompts and feedback are text/metadata only.
- No external services, paid APIs or model vendors are used. Daily prompt and daily activity
  rotation is deterministic from the UTC day.
- Reputation is never shown publicly and is not a trust verification claim.

## Consequences

- 15 new tables (56 total) and one forward-only migration.
- Existing rooms/events code ignores the new nullable `circle_id`; linking is done through
  `POST /api/v1/circles/:id/links` and restricted to circle managers who own/host the item.
- Good-standing and helpful-report events are computed lazily and idempotently when the
  member's reputation is read (or when an opted-in matching pool is evaluated); completed
  conversations and positive feedback are awarded eagerly and also repaired lazily.
- Tests: `apps/api/src/__tests__/advanced.test.ts`,
  `packages/matchmaking/src/__tests__/advanced.test.ts`,
  `packages/validation/src/__tests__/advanced.test.ts`,
  `apps/web/src/__tests__/advanced.test.tsx`, and `e2e/advanced-flow.spec.ts`.
