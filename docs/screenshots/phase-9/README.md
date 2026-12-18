# Phase 9 — Advanced product layer screenshots

Captured from the real local stack (embedded PostgreSQL migrated and seeded, API on
`:4000`, member web app on `http://localhost:3000`) by `npm run screenshots:phase9`
(`e2e/screenshots-phase9.ts`) in GitHub Actions with Chromium.

The script signs in as Mira and Kai, creates the open circle "Slow Film Circle" with a
private post from Kai, marks a language-exchange activity as favorite and saves conversation
preferences, then captures the new Phase 9 screens at phone (390×844) and laptop (1440×900)
sizes. All screenshots are full-page PNGs.

## Files

| Screen                                   | Phone                         | Laptop                         |
| ---------------------------------------- | ----------------------------- | ------------------------------ |
| Home with daily prompt                   | `home-daily-prompt-phone.png` | `home-daily-prompt-laptop.png` |
| Circles browse and create                | `circles-phone.png`           | `circles-laptop.png`           |
| Circle detail and private feed           | `circle-detail-phone.png`     | `circle-detail-laptop.png`     |
| Interest discovery                       | `interests-phone.png`         | `interests-laptop.png`         |
| Prompt decks and preferences             | `prompts-phone.png`           | `prompts-laptop.png`           |
| Community activities and favorites       | `activities-phone.png`        | `activities-laptop.png`        |
| Reputation breakdown and rules           | `reputation-phone.png`        | `reputation-laptop.png`        |
| Match page with advanced matching opt-in | `match-advanced-phone.png`    | `match-advanced-laptop.png`    |

The local stack has no external services; reputation, prompts and advanced matching are
local database features. Browser capture and the Playwright flow run on GitHub Actions
because the build sandbox Chromium cannot launch.
