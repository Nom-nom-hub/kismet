# Kismet — Product Requirements Document (PRD)

Status: living document. Phase 1 (Foundation) is delivered; everything else is planned unless
noted in [PROJECT_STATUS.md](PROJECT_STATUS.md). The founder's master directive
(`kismet-directive.md`) is the ultimate source; this PRD structures it for the team.

## 1. Product

- **Name**: Kismet
- **Tagline**: Meet someone new. Stay for the people.
- **Category**: browser-based social video network.
- **Core loop**: one-click random video encounter → optional text chat → add as friend →
  message, join rooms, follow communities, attend events. Discovery is the front door;
  relationships are the product.
- **Platform**: responsive web only (desktop + mobile browsers). No mandatory download.
- **Originality**: original brand ("Nocturne" design system), original UX, no competitor
  assets, code, branding or protected UI.

## 2. Target users and jobs

| User                 | Job to be done                                                                  |
| -------------------- | ------------------------------------------------------------------------------- |
| The curious newcomer | "I want to talk to someone new right now, safely, without installing anything." |
| The regular          | "I want to find the people I clicked with and keep talking to them."            |
| The community host   | "I want a room and a schedule for my people, with tools to keep it welcoming."  |
| The safety moderator | "I want reports to reach me quickly with context, and tools to act and audit."  |

## 3. Principles

1. **Privacy-conscious by default**: no silent recording; minimal data; users control visibility
   and presence; IPs hashed in logs/audit; relay option hides peer IPs.
2. **Safety is a product feature**: adult-only launch, instant skip/block/report, human
   moderation, audit trails, honest limits (no claim that automated detection is reliable).
3. **No manipulative engagement**: no streaks that punish leaving, no fake urgency, no
   popularity contests, no rewarding harassment or oversharing.
4. **Self-hostable, open-source-friendly dependencies**, no paid services required for local
   development, clear production cost model.
5. **Real functionality over screenshots**: nothing is "done" until it works end to end and is
   tested.

## 4. Functional requirements by domain

Each requirement lists the phase that delivers it. **(P1)** = delivered in Phase 1.

### 4.1 Brand & public site (P1)

- Original identity: mark, wordmark, favicon, app icons, palette, typography, tone (P1).
- Public landing page explaining the product with honest state of the build (P1).
- Live design-system style guide page (P1).

### 4.2 Identity & profiles (Phase 2)

- Register with email + username + password, DOB (adult-only: 18+), email verification.
- Login/logout, secure HttpOnly cookie sessions, session list + revocation, device tracking.
- Password recovery, password change, Argon2id hashing, password policy, abuse rate limits.
- Optional passkeys (WebAuthn storage exists).
- Account deletion (grace period) and data export.
- Profile: display name, bio, avatar, country/city, languages, interests, social links,
  visibility (`public/members/friends/private`), discoverability, presence visibility.
- Templates and foundations for all of the above exist in Phase 1 (`users`, `profiles`,
  `sessions`, `devices`, `user_languages`, `user_interests`, `webauthn_credentials`,
  `@kismet/auth`).

### 4.3 Video 1:1 & realtime (Phase 3)

- Camera/mic preview, device detection/selection/switching mid-call, graceful permission errors.
- Audio/video toggle, fullscreen, PiP where supported, timer, connection quality, end/skip/next.
- Reconnect and error recovery; ICE restart; trickle ICE; STUN/TURN from server config.
- Text chat during video.
- Dedicated reusable WebRTC layer: lifecycle, offer/answer, ICE, timeout, cleanup, duplicate
  connection prevention, browser compatibility, graceful disconnect.
- P2P for 1:1 when practical; configurable TURN fallback; relay policy options.

### 4.4 Matchmaking (Phase 4)

- Instant random, interest, language, topic, geographic preference, community and event matching.
- Redis atomic coordination; one active queue per user; race-safe pairing; no private data in
  matching events; position estimate; timeout; skip/requeue; recently-encountered avoidance;
  disconnect recovery; fairness weights; concurrency tests.

### 4.5 Friends & messaging (Phase 5)

- Friend requests: send/accept/decline/cancel/remove; friends list, online friends, recently
  met, suggestions, mutual friends where privacy allows.
- Blocks enforced across matchmaking, messaging, rooms and discovery.
- DMs: history, real-time delivery, read receipts, typing, reactions, delete, report, unread
  counts, conversation management, notifications, privacy settings.
- Discovery: people, interests, communities, public rooms, trending topics, featured events,
  search and filters; no public directory of sensitive data.

### 4.6 Rooms, communities, events (Phase 6)

- Communities (public/private, owned, members/roles), rooms (public/private/invite-only; open,
  interest, topic, temporary, scheduled, community), events with RSVP.
- SFU-based group video (LiveKit), participants, active speaker, tiles, host/mod controls,
  removal, capacity, invite links, reconnection, no unbounded mesh.
- Room moderation: bans, reports, permissions, expiry, discovery.

### 4.7 Trust & safety (Phase 7)

- Adult-only launch policy; age assurance appropriate to jurisdiction via a provider adapter
  boundary (never invented results); self-declared DOB is not proof.
- Immediate disconnect, block, report; categories: harassment, impersonation, spam, suspicious
  behavior, sexual content, hate, violence/threats, other.
- Restrictions, suspensions, bans, appeals, rate limits, abuse signals, bot mitigation.
- Separate moderation interface in admin: queues, case management, notes, account history,
  evidence (no silent recording), actions, audit trails, moderator permissions, human escalation.

### 4.8 Administration (Phase 8)

- Admin auth + RBAC (least privilege), user search/details, restrictions, reports, cases,
  appeals, bans, rooms, sessions, matchmaking and WebRTC health, infra health, abuse metrics,
  audit logs, moderator management, configuration. Every privileged action authorized and audited.

### 4.9 Advanced product (Phase 9)

- Circles, shared-interest discovery, conversation challenges, daily discovery, community
  events, language exchange, favourites, recently met, badges, reputation without popularity
  gaming, themed rooms, profile customisation, activity controls, group activities.

### 4.10 Notifications (Phase 5+, extended later)

- Friend requests/accepts, messages, room invites, event reminders, security, moderation,
  account notices. In-app, unread counts, history, preferences; browser push only after an
  explicit user action.

### 4.11 Non-functional

- Security controls per [SECURITY.md](SECURITY.md); WCAG-minded design system; performance
  budgets measured not guessed; observability (structured logs, health, metrics, error hooks);
  automated tests at unit/integration/browser/WebRTC levels; complete docs.

## 5. Out of scope (for now)

- Native mobile apps.
- Anonymous encounters that bypass safety (optional later, still safety-gated).
- Recording or storing video/audio.
- Paid subscriptions or ads.
- Automated age or harm detection claims.

## 6. Success criteria for Phase 1 (met)

- Brand assets + brand doc exist and are distinctive, dark-first, original.
- Monorepo with `apps/web`, `apps/admin`, `apps/api` and packages `ui`, `shared`, `validation`,
  `database`, `auth`, `realtime`, `webrtc`, `matchmaking`, `messaging`, `moderation`,
  `security`, `config`.
- Design system with real components and a style guide page.
- PostgreSQL schema for every model in the directive, migrations, constraints, indexes, seed.
- Docker Compose dev environment + `.env.example` everywhere + README quickstart.
- Core API bootstrap: health, structured logs, config, security headers, error envelope,
  validation.
- Docs + ADRs; unit tests; typecheck, lint, format and builds pass.

## 7. Open questions for the founder

1. Production domain name(s) and email sender (needed for Phase 2 verification emails).
2. Email provider for transactional mail (SMTP/Resend/SES).
3. Age assurance provider and launch jurisdictions (Phase 7).
4. Object storage for avatars/covers (S3-compatible vs local disk for self-hosting).
5. LiveKit Cloud vs self-hosted LiveKit for production group rooms.
