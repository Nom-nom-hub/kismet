# Phase 6 screenshots

Captured on CI by `npm run screenshots` against the local stack (embedded PostgreSQL, API on
:4000, web on :3000) at phone (390×844) and laptop/desktop (1440×900) sizes with the seeded
demo member. The local stack runs with `LIVEKIT_ENABLED=false`, so the room page shows the
honest unconfigured group video state; no fake video grid is rendered. No brand or design
tokens were changed in Phase 6.

## New Phase 6 screens

| Screen                                | Files                                                                     | What it shows                                                                                                                     |
| ------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Room discovery                        | `rooms-discovery-phone.png`, `rooms-discovery-laptop.png`                 | Public room cards with type/capacity/tags, filters/search, upcoming events and the Create room entry point                        |
| Room page                             | `room-page-phone.png`, `room-page-laptop.png`                             | Room header, membership/join action, capacity indicator, group video panel, room chat, events, members, invites and host controls |
| Room view — honest unconfigured video | `room-video-unconfigured-phone.png`, `room-video-unconfigured-laptop.png` | The group video panel saying "Group video is not configured on this server yet." with no join button and no fake grid             |
| Room chat                             | `room-chat-phone.png`, `room-chat-laptop.png`                             | The room chat panel with a sent member message and the chat composer                                                              |
| Invite link (host panel)              | `room-invite-link-phone.png`, `room-invite-link-laptop.png`               | The one-time invite link box created by the room host, with copy and share controls                                               |
| Invite landing page                   | `room-invite-page-phone.png`, `room-invite-page-laptop.png`               | The `/rooms/join/:token` invite page a new member sees before joining a private or invite-only room                               |
| Events list                           | `events-list-phone.png`, `events-list-laptop.png`                         | Upcoming events with time, room, RSVP state and the Schedule event entry point                                                    |
| Event page                            | `event-page-phone.png`, `event-page-laptop.png`                           | Event details, host/room links, RSVP buttons (Going / Interested / Decline), live join link and host cancel control               |

## Existing screens regenerated in the same run

- Auth and onboarding: `register`, `verify-email`, `login`, `forgot-password`,
  `reset-password`, `onboarding`.
- Member area: `home` (now with Upcoming events and Rooms/Events shortcuts), `public-profile`,
  `discover`, `friends`, `messages`, `notifications`.
- Settings: `settings-account`, `settings-profile`, `settings-privacy`,
  `settings-notifications`, `settings-sessions`, `settings-data`.

Reading the images: the local stack only contains seeded demo data plus accounts created by
the screenshot run; no real member data or external services are used. Earlier phase
screenshots remain in `docs/screenshots/phase-2/` and `docs/screenshots/phase-5/`.
