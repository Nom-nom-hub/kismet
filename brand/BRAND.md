# Kismet Brand Guide

Short reference for the Kismet identity. Tokens live in code at
`packages/ui/src/styles/kismet.css`; live examples are on the `/styleguide` page.

## Name and tagline

- **Name**: Kismet (always capitalised in prose: "Kismet"; lowercase "kismet" only in the wordmark).
- **Tagline**: _Meet someone new. Stay for the people._
- **One line**: Kismet is a browser-based social video network for spontaneous conversations
  and the communities you keep.
- **Pronunciation**: KIZ-met.

## Story of the mark — "The Crossing"

Kismet is about chance encounters that turn into something lasting. The mark is a **K** built
from two paths that meet at a single point:

- an **ivory stem** — you, steady;
- an **Ember upper arm** — warmth, the spark of meeting someone;
- a **Tide lower arm** — attention and what stays after;
- a **small ink dot at the crossing** — the moment of "kismet".

It reads as a K at 16 px (favicon) and as an abstract crossing at billboard size. The tile is
a rounded square (radius 16/64 = 25%) with a subtle ink gradient and a 1.5 px border.

Files:

| File                                               | Use                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------- |
| `brand/logo-mark.svg`                              | Primary mark on dark (tile included)                                      |
| `brand/favicon.svg`                                | Simplified mark without border for favicons (transparent-safe)            |
| `brand/logo-wordmark.svg`                          | Mark + "kismet" wordmark for dark backgrounds                             |
| `brand/logo-wordmark-on-light.svg`                 | Mark + ink wordmark for light backgrounds                                 |
| `brand/logo-mark-192.png`, `-512.png`, `-1024.png` | App icons / avatars / store assets                                        |
| `apps/web/public/*`, `apps/admin/public/*`         | favicon.svg, favicon-16/32/48.png, apple-touch-icon.png, icon-192/512.png |

Regenerate PNGs after changing an SVG: `npm run brand:assets`.

Do: keep clear space of at least half the tile width around the mark; use the full lockup on
first contact; use the mark alone where space is tight (favicon, avatar, app icon).
Do not: rotate, recolour the arms, add glows/outlines, stretch, place the light wordmark on
a light background, or put the mark inside another shape.

The wordmark is lowercase **kismet** in Fraunces (weight 600, tight tracking). It is set as
live text in the app (`KismetWordmark`); in static SVG files it falls back to Georgia/serif if
Fraunces is not available.

## Colour — "Nocturne"

Dark-first: a near-black aubergine canvas makes video and faces the brightest thing on screen.

| Role                        | Token                             | Hex                               | Notes                                                                                   |
| --------------------------- | --------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------- |
| Canvas                      | `ink-950`                         | `#09080f`                         | page background                                                                         |
| Surface                     | `ink-900` / `ink-850` / `ink-800` | `#0f0d18` / `#13101f` / `#191524` | panels, inputs, raised cards                                                            |
| Line                        | `ink-700` / `ink-600`             | `#221c31` / `#2e2740`             | borders, secondary surfaces                                                             |
| Primary text                | `cream-50` / `cream-100`          | `#f7f4fd` / `#f1edfa`             | headings and body                                                                       |
| Secondary text              | `cream-300` / `cream-400`         | `#b9b1d0` / `#9a93b3`             | supporting copy                                                                         |
| Muted                       | `cream-500` / `cream-600`         | `#77708f` / `#5b5572`             | metadata, placeholders                                                                  |
| **Ember** (primary accent)  | `ember-500`                       | `#ff6b4a`                         | the next action, warmth, people; `ember-400 #ff8a68` hover, `ember-600 #e9532f` pressed |
| **Tide** (secondary accent) | `tide-500`                        | `#57e2c6`                         | live, online, healthy, success                                                          |
| **Iris** (focus/special)    | `iris-400` / `iris-500`           | `#bda4ff` / `#a385ff`             | focus rings, links, special badges                                                      |
| Danger                      | `danger-500`                      | `#ff5c6c`                         | destructive actions, errors                                                             |
| Warning                     | `warning-500`                     | `#ffc24b`                         | caution, degraded states                                                                |
| Info                        | `info-500`                        | `#77b7ff`                         | neutral information                                                                     |

Usage rules:

- One Ember primary action per view. Ember is never used for large background fills except
  buttons/badges and the hero's italic line.
- Tide marks what is live or healthy; do not use it for ordinary buttons.
- Gradients are limited to `bg-aurora` (hero backdrops, very low alpha) and the logo tile.
  No "gradient soup", no glow borders.
- Text contrast: cream-50/100/200/300 pass WCAG AA on ink-900/850; cream-400 for secondary
  text only at 14 px+; cream-500/600 for meta/placeholder only (not body copy).

## Typography

| Role                       | Family                                                           | Notes                                                                                   |
| -------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Display / headings / names | **Fraunces Variable** (soft serif, weight ~560, optical size on) | Warm, editorial, a little unexpected for a video product. Used at 20 px+ and for names. |
| UI text & chat             | **Instrument Sans Variable**                                     | Compact, clear, holds up at 12–16 px in dense video/chat layouts                        |
| Code, timers, timestamps   | **JetBrains Mono Variable**                                      | `04:12`, `@kismet/ui`, timestamps                                                       |

All three are self-hosted through `@fontsource-variable` packages (no external font requests).
Type scale: 2xs 11 · xs 12 · sm 14 · base 16 · lg 18 · xl 22 · 2xl 28 · 3xl 36 · 4xl 46 ·
5xl 60 · 6xl 76 · 7xl 96 px. Headings use `text-wrap: balance`; body line-height 1.6.

## Layout, shape, motion

- **Spacing**: 4 px base (4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128).
- **Radius**: xs 6, sm 10, md 14 (inputs), lg 20 (panels, video tiles), xl 28 (dialogs/hero
  blocks), 2xl 40, full (buttons, chips).
- **Elevation**: `shadow-lift` (panels), `shadow-pop` (dialogs, menus, toasts),
  `shadow-ember` (primary buttons only).
- **Breakpoints**: xs 480, sm 640, md 768, lg 1024, xl 1280, 2xl 1536.
- **Motion**: controls 150 ms, entrances 200–420 ms, standard easing `(0.2, 0, 0, 1)`,
  entrance `(0.16, 1, 0.3, 1)`. Motion must feel quick and calm; everything respects
  `prefers-reduced-motion`.

## Voice and tone

- **Warm and direct.** Talk like a good host: "Check your camera and mic, then go."
- **Honest.** Say what Kismet does and what it does not do ("No silent recording"). Never claim
  automated detection is reliable. Never promise features that are not built.
- **Playful, not cute.** "Hello, stranger." is fine. Emoji in product copy: rare; in user chat:
  up to them.
- **No dark patterns.** No fake urgency, no guilt on leaving, no streak punishment, no
  engagement bait.
- **Inclusive, plain English.** Short sentences. Avoid jargon in member-facing copy.
- Example microcopy:
  - Empty friends list: "No friends yet. When you and someone both choose to stay in touch
    after a match, they will show up here."
  - Permission denied: "Kismet needs your camera and microphone to start a video chat. You can
    allow them in your browser settings and try again."
  - Error state: "We could not load your messages. The messaging service did not answer. Your
    messages are safe."

## Asset checklist (Phase 1)

- [x] Mark SVG + favicon SVG + dark/light wordmark SVGs
- [x] PNG icons 192/512/1024 in `brand/`; favicons + app icons in both apps' `public/`
- [x] Tokens in `packages/ui/src/styles/kismet.css`
- [x] Brand components in `packages/ui` (`KismetMark`, `KismetWordmark`, `KismetLogo`)
- [x] Live brand section on `/styleguide`
- [ ] `og-image.png` social card (meta tags exist; image not generated yet)
- [ ] Wordmark with outlined text for environments without Fraunces
