# Rooms and Communities

Phase 6 adds small group rooms with real membership, invites, events and room chat. The
server is the source of truth for every role, capacity, ban and privacy decision.

## Room types and join policies

| Room type (`visibility`) | Join policy (`joinPolicy`)        | In discovery? | How to join                                                           |
| ------------------------ | --------------------------------- | ------------- | --------------------------------------------------------------------- |
| `public`                 | `open`                            | Yes           | Join directly (`POST /api/v1/rooms/:id/join`)                         |
| `public`                 | `approval`                        | Yes           | Request to join; host/co-host/moderator approves or rejects           |
| `private`                | `open`, `approval`, `invite_only` | **Never**     | Direct link (open) or approval/invite; visible only to active members |
| `invite_only`            | must be `invite_only`             | **Never**     | Link invite token, or username invite accepted by the invited member  |

- `public` rooms cannot use `invite_only` join policy; `invite_only` visibility forces
  `invite_only` join policy (validated in the API and the database/service layer).
- Temporary rooms (`isTemporary = true`, `expiresAt` required in the future) are closed by the
  expiry sweeper: status becomes `ended`, the room is locked and `room:closed` is published.
  Ended rooms disappear from discovery and reject joins, invites, chat and tokens.
- Capacity defaults to **12** and is validated between **2** and **100**. Joined members
  (including the host, co-hosts and moderators) count toward capacity.
- `isLocked` (set by host/co-host/moderator) blocks new joins, approvals, invite accepts and
  invite-token accepts. Existing members can still use the room.

## Roles and permissions

Room membership roles (`room_memberships.role`): `host`, `co_host`, `moderator`, `participant`.
The creator is inserted as `host`; `rooms.owner_id` and `rooms.host_id` point at the host and
are protected in the service layer.

| Action                                       | Host               | Co-host                     | Moderator         | Participant |
| -------------------------------------------- | ------------------ | --------------------------- | ----------------- | ----------- |
| View a public room                           | Yes                | Yes                         | Yes               | Yes         |
| View a private/invite-only room              | Member only        | Member only                 | Member only       | Member only |
| Join open room / request approval            | — (creator)        | —                           | —                 | Yes         |
| Read/write room chat                         | Yes                | Yes                         | Yes               | Yes         |
| Use group video (when configured)            | Yes                | Yes                         | Yes               | Yes         |
| Get LiveKit `roomAdmin` grant                | Yes                | Yes                         | Yes               | No          |
| Edit room details                            | Yes                | Yes                         | No                | No          |
| Create/revoke invites, view pending requests | Yes                | Yes                         | Yes               | No          |
| Approve/reject join requests                 | Yes                | Yes                         | Yes               | No          |
| Ask a member to mute                         | Yes                | Yes except co-hosts         | Participants only | No          |
| Kick / ban a member                          | Yes, except host   | Moderators and participants | Participants only | No          |
| Unban                                        | Yes                | Yes                         | Yes               | No          |
| Promote/demote co-hosts and moderators       | Yes                | No                          | No                | No          |
| Lock/unlock room                             | Yes                | Yes                         | Yes               | No          |
| End room for all / delete room               | Yes                | End only                    | No                | No          |
| Schedule events in the room                  | Yes                | Yes                         | Yes               | No          |
| Leave room                                   | No (close instead) | Yes                         | Yes               | Yes         |

- **Owner protection:** the host cannot be kicked, banned, muted, demoted or removed by
  anyone; the host cannot leave without closing the room.
- A kicked member's membership becomes `kicked`; they may rejoin an open room until banned.
  A ban adds a `room_bans` row and blocks every join/approval/invite path; unban removes it.
- Blocked users: if a member blocks the room owner or host (or vice versa), discovery hides
  the room, room detail returns 404, joining and invites fail, and room chat is refused.

## Discovery

`GET /api/v1/rooms` lists only active public rooms with a non-`invite_only` policy. Filters:
`q` (name, description, tags), `category`, `tag`, `language`; cursor pagination (`limit`,
`cursor`). The response also includes popular categories and the next five public upcoming
events in public rooms. Each room summary includes its soonest public upcoming event.
Private and invite-only rooms, ended rooms and rooms whose owner/host blocked the viewer are
never returned.

## Invites

Privileged room members (host, co-host, moderator) create invites:

- **Link invite** — no username: 32 random bytes encoded base64url, returned once; only its
  SHA-256 hash is stored in `room_invitations.token_hash`. Optional `maxUses` (1–100) and
  `expiresInHours` (1–720, default 72). Accepting increments `use_count`; when the limit is
  reached the invite becomes `accepted` and further accepts return 409. The link opens
  `/rooms/join/<token>` in the web app.
- **Username invite** — friends only (`friendships.status = accepted`), no blocks either way,
  target not already a member and no existing pending invite. Creates a `room_invitations` row
  for the invitee and a `room_invite` notification. The invitee accepts or declines from
  `GET /api/v1/rooms/invites`.
- Revoking sets `status = revoked`, `revoked_at`, `revoked_by_id`; preview returns
  `valid: false`, accepts return `INVALID_TOKEN`. Expired invites are marked `expired` and
  accepts return `TOKEN_EXPIRED` (400).
- Invite creation is rate-limited per member (default **20 per hour**).
- Invite tokens are never logged or listed after creation; the list endpoint returns only
  metadata.

## Room chat

Room chat reuses the messaging schema: each room has one `conversations` row with
`kind = 'group'` and `room_id` set (unique), and messages live in `messages`. Access is
authorized by active room membership, not conversation participants:

- REST: `GET/POST /api/v1/rooms/:id/messages`
- Socket.IO: `room:message:send` → `room:message:new` on the room channel

Non-members, kicked/banned members, restricted accounts and members who blocked the host are
rejected. Messages are capped at 2000 characters and rate-limited per member (20 sends per
10 seconds). The conversation is created lazily on the first message and is cascade-deleted
with the room. In-call room chat from Phase 5 is therefore available on the room page as soon
as a member joins.

## Events

Events belong to a room (or create a room in the same request with `createRoom`). The room
host/co-host/moderator or the event creator manages the event. See [API.md](API.md) for
fields. Key rules:

- Event visibility: `public` events in public rooms are visible to all members; events in
  private/invite-only rooms and events with `community`/`invite_only` visibility are visible
  only to room members and the creator.
- RSVP statuses: `going`, `interested`, `not_going` (API input; stored as `rsvp_status`).
  `going` respects the event capacity (409 when full); changing an RSVP is an upsert.
- Reminders: a sweeper runs every 60 seconds (startup-safe, in-process) and picks scheduled
  events that start within **15 minutes** by default (`EVENT_REMINDER_LEAD_MINUTES`) and have
  not been reminded. It marks `reminder_sent_at` once and creates `event_reminder`
  notifications (respecting `notify_event_reminders`) for members with `going` or
  `interested` RSVPs.
- Cancel: sets `status = cancelled`, `cancelled_at`, `cancelled_by_id` and sends
  `event_cancelled` notifications to `going`/`interested` RSVPs. Further RSVPs return 409.
- Events appear on room cards (`upcomingEvent`), on room discovery (`upcomingEvents`), on Home
  (upcoming list) and on `/events`.

## Expiry cleanup and deletion

- Room deletion (host only) cancels scheduled events for the room, removes the room row
  (cascades memberships, join requests, invitations, bans, room-chat conversation and its
  messages), emits `room:closed` with `reason: deleted` and best-effort deletes the LiveKit
  room.
- Expired temporary rooms are marked ended/locked, emit `room:closed` with
  `reason: expired`, and their LiveKit room is deleted best-effort. Pending invitations past
  `expires_at` are marked `expired` by the same sweeper.

## Known limits

- Sweepers and rate limits are per API process (same limitation as the rest of Kismet).
- Room discovery uses one page query plus batched membership/event lookups; there is no
  full-text search index yet.
- Community-level membership tables (`communities`, `community_members`) already exist from
  Phase 1 and are linked to rooms via `rooms.community_id`; community management UI is not part
  of Phase 6.
