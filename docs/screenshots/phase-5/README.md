# Phase 5 screenshots — social layer

Captured by `npm run screenshots` on a Linux CI runner against the local stack (embedded
PostgreSQL, API on `:4000`, Vite web on `:3000`), at phone (390×844) and laptop (1440×900)
sizes with the dark Nocturne theme and reduced motion, using the same method as Phase 2.
Each screen is saved as `<name>-phone.png` and `<name>-laptop.png`.

## New social screens

| Screen                | Files                                                                   | What it shows                                                                                    |
| --------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Discover              | `discover-phone.png`, `discover-laptop.png`                             | Search, interest chips, language/country/timezone/online filters, member cards and honest totals |
| Friends               | `friends-phone.png`, `friends-laptop.png`                               | Friend requests, friend list, people suggestions and blocked-member controls                     |
| Messages              | `messages-phone.png`, `messages-laptop.png`                             | Conversation list, thread view, composer, read ticks, typing and safety actions                  |
| Notifications         | `notifications-phone.png`, `notifications-laptop.png`                   | In-app notification history with unread state and mark-read controls                             |
| Notification settings | `settings-notifications-phone.png`, `settings-notifications-laptop.png` | Per-category notification preferences                                                            |
| Home                  | `home-phone.png`, `home-laptop.png`                                     | Member home with the recently met section                                                        |
| Public profile        | `public-profile-phone.png`, `public-profile-laptop.png`                 | Profile with friend/message/block actions                                                        |

## Existing screens (regenerated in the same run)

- Auth and onboarding: `register`, `verify-email`, `login`, `forgot-password`,
  `reset-password`, `onboarding`.
- Settings: `settings-account`, `settings-profile`, `settings-privacy`,
  `settings-sessions`, `settings-data`.

Reading the images: the OS-independent local stack only contains seeded demo data plus the
local email inbox link; no real member data or external services are used. The Phase 2
screenshots remain in `docs/screenshots/phase-2/`.
