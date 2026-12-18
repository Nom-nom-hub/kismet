# Reputation and advanced matching rules

Kismet reputation rewards participation that helps people. It never subtracts points, never
counts popularity (followers, likes, profile views) and never rewards unsafe disclosure or
harassment. Members see the exact breakdown on `/reputation` (`GET /api/v1/me/reputation`).
Reputation is private to the member and is never shown on public profiles.

## Positive events

| Kind (`reputation_events.kind`) | Exact rule                                                                                                                                                                 | Points  | Idempotency key                        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------- |
| `conversation_completed`        | A 1:1 match with outcome `completed` whose call lasted at least 60 seconds. Both members earn it.                                                                          | +2      | `(user, kind, 'match', matchId)`       |
| `positive_feedback`             | The other member answers "This conversation helped me" on a completed match.                                                                                               | +2      | `(user, kind, 'match', matchId)`       |
| `good_standing`                 | Each full 30-day period since account creation while the account is active and has no active non-warning restriction, up to 12 periods.                                    | +1 each | `(user, kind, 'standing', 'period:N')` |
| `helpful_report`                | A safety report the member sent whose case has a moderation action of type `warn`, `content_remove`, `restrict`, `suspend` or `ban`. Sending a report alone earns nothing. | +2      | `(user, kind, 'report', reportId)`     |

Neutral feedback (`helpful: false`) is stored so the member is not asked again, and awards
nothing. There is no endpoint that deducts points, and the database check requires
`1 <= points <= 10`.

## Badges (positive participation only)

| Key                  | Earned when                        | Label                   |
| -------------------- | ---------------------------------- | ----------------------- |
| `first_conversation` | `conversation_completed` count ≥ 1 | First good conversation |
| `kind_voice`         | `positive_feedback` count ≥ 1      | Kind voice              |
| `steady_member`      | `good_standing` count ≥ 3          | Steady member           |
| `helpful_neighbor`   | `helpful_report` count ≥ 1         | Helpful neighbour       |

## Advanced matching weights (opt-in)

Both members must enable advanced matching (`PUT /api/v1/me/matching/advanced` with
`{ "enabled": true }`). When only one member opted in, the match runs with the normal FIFO
compatibility rules.

```
advancedScore = 0.6 * compatibility + 0.2 * reputation + 0.2 * sharedInterests
```

- `compatibility`: existing `scoreCompatibility` from `@kismet/matchmaking` (0..1).
- `reputation`: average of both members' `min(1, max(0, totalPoints) / 20)`.
- `sharedInterests`: Jaccard overlap of both profiles' interest slugs (0..1).
- Weights sum to 1 and the result is clamped to 0..1.

Fairness and safety are preserved:

- Only the **oldest 10** compatible, non-blocked, avoidance-clear candidates are reordered
  (`ADVANCED_FIFO_WINDOW = 10`). Everyone else remains in strict FIFO order, so advanced
  matching cannot starve waiting members.
- Ties keep FIFO order (longest waiting first).
- Blocks are applied in both directions before selection, and recently-met avoidance is
  unchanged. The hard avoid window still excludes candidates entirely.
