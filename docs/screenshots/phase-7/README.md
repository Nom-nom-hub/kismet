# Phase 7 screenshots

Captured from the local stack (embedded PostgreSQL, API on :4000, web on :3000) at phone
(390×844) and laptop (1440×900). The member safety screens use the same Kismet design system
(Nocturne tokens); no brand or design tokens were changed in Phase 7.

The safety-centre screens include a temporary feature-restriction and appeal fixture created
by `e2e/screenshots.ts` in the throwaway local database only. Age assurance is shown in its
honest unconfigured state (`AGE_ASSURANCE_PROVIDER=none`).

## New Phase 7 screens

| Screen                               | Files                                                               | What it shows                                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Safety centre (restricted member)    | `safety-centre-phone.png`, `safety-centre-laptop.png`               | Restriction notice with reason and expiry, age-assurance gate, blocked users, appeals form and status, report history and the restriction banner |
| Report dialog                        | `safety-report-dialog-phone.png`, `safety-report-dialog-laptop.png` | Shared report dialog opened from a member profile: category select, optional note and honest "no recording/media scanning" text                  |
| Blocked members list                 | `safety-blocked-list-phone.png`, `safety-blocked-list-laptop.png`   | Blocked members in Settings → Safety with a working Unblock action                                                                               |
| Settings → Safety                    | `settings-safety-phone.png`, `settings-safety-laptop.png`           | Safety tab in account settings with restriction status, age assurance, blocked list and reports                                                  |
| Age assurance (unconfigured, honest) | `safety-age-assurance-phone.png`, `safety-age-assurance-laptop.png` | Honest "not configured" state, self-declared date-of-birth form, provider notice and check history                                               |
| Appeal submitted                     | `safety-appeal-status-phone.png`, `safety-appeal-status-laptop.png` | The appeals panel after a restricted member submits an appeal, showing "submitted" status and the awaiting-review notice                         |

## Existing screens regenerated in the same run

- Auth and onboarding: `register`, `verify-email`, `login`, `forgot-password`,
  `reset-password`, `onboarding`.
- Member area: `home`, `public-profile`, `discover`, `friends`, `messages`, `notifications`,
  `rooms-discovery`, `room-page`, `room-video-unconfigured`, `room-chat`, `room-invite-link`,
  `room-invite-page`, `events-list`, `event-page`.
- Settings: `settings-account`, `settings-profile`, `settings-privacy`,
  `settings-notifications`, `settings-sessions`, `settings-data`.

Reading the images: the local stack only contains seeded demo data plus accounts and safety
fixtures created by the screenshot run; no real member data or external services are used.
Earlier phase screenshots remain in their phase folders (`phase-2`, `phase-5`, `phase-6`).
