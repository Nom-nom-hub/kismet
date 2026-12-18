# ADR-0017: Separate admin console, sessions and role permissions

- Status: Accepted
- Date: 2026-12-18
- Phase: 8 (admin console)

## Context

Phase 7 shipped moderation, appeal, restriction, audit and age-assurance APIs under
`/api/v1/moderation/*`, but the only UI was for members. The admin console must be a real
operational tool on top of those APIs, not a mock dashboard. It needs a separate application
entry, a staff sign-in that is independent from member sessions, strict server-side role checks
on every endpoint, useful workspaces for moderation, appeals, users, rooms/events, metrics and
the audit log, and seeded development accounts that never appear in production.

Phase 7 moderator routes were authenticated with the member session cookie and only checked
that the user's role was `moderator`, `admin` or `super_admin`. That was sufficient for API
tests but too coarse for a console with different permissions for moderators and admins, and it
mixed member and staff session lifetimes.

## Decision

### Separate app and session handling

- The admin console is a separate workspace app, `@kismet/admin` (`apps/admin`), built with
  Vite at base `/admin/` and served on port 3001 in local development. It has its own entry,
  bundle, favicon and noindex metadata, and is never linked from the member navigation. It
  uses the existing `@kismet/ui` design tokens and components, React Query, and a small
  internal history router so no new routing dependency is added to the lockfile.
- Staff sessions use a separate `admin_sessions` table (migration
  `0007_admin_sessions.sql`) and separate cookies: `kismet_admin_session` (`HttpOnly`,
  `SameSite=Strict`, `Secure` in production, `Path=/`) and `kismet_admin_csrf` (readable
  double-submit token). The server stores only SHA-256 hashes of the session token and CSRF
  token, plus user agent hash, IP hash, expiry, idle timeout and revocation time.
- Admin session lifetime is `ADMIN_SESSION_TTL_HOURS` (default 12) with an idle timeout of
  `ADMIN_SESSION_IDLE_TIMEOUT_MINUTES` (default 60). Resolving a session checks revocation,
  expiry, idle timeout, that the account is still active, and that the account still has a
  staff role; if the role was removed, the session is revoked and the request gets `401`.
- Member cookies never authenticate admin routes, and admin cookies never authenticate member
  or `/api/v1/moderation/*` routes. Every admin mutation requires an allowed `Origin`, a
  valid admin session, the route permission, and the admin CSRF cookie matching
  `x-csrf-token` and the stored session hash.
- Staff accounts are seeded only outside production (`moderator@kismet.local` and
  `admin@kismet.local`, IDs `…0004` / `…0005`, same development demo password). The seed helper
  refuses staff seed rows when `NODE_ENV=production` even if `SEED_ALLOW_PRODUCTION=true`.
  There are no default production credentials and no production bootstrap user.

### Role permission matrix

Permissions live in `@kismet/shared` (`ADMIN_ROLE_PERMISSIONS`) and are copied into the staff
session user for the UI to hide controls and show role-denied screens. The server checks the
database role on every request and never trusts a client-side permission claim.

| Permission         | moderator | admin | super_admin |
| ------------------ | --------- | ----- | ----------- |
| `moderation:read`  | yes       | yes   | yes         |
| `moderation:write` | yes       | yes   | yes         |
| `appeals:read`     | yes       | yes   | yes         |
| `appeals:write`    | yes       | yes   | yes         |
| `users:read`       | yes       | yes   | yes         |
| `oversight:read`   | yes       | yes   | yes         |
| `oversight:write`  | no        | yes   | yes         |
| `audit:read`       | yes       | yes   | yes         |
| `metrics:read`     | no        | yes   | yes         |

The matrix uses least privilege for moderators: they can work cases, appeals, user records,
read-only room/event oversight, and the audit log, but cannot close rooms, cancel events, or
view operational metrics/system health. Role management (promoting/demoting staff) is not
exposed in Phase 8; there is no API or UI for changing roles.

### Admin API surface

All routes are under `/api/v1/admin`, reuse the existing envelopes, validation helpers,
`AppError`, trust-service transactions and audit writer, and require the admin session cookie
for everything except `POST /auth/login`:

- `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`.
- Cases: list with `status`, `priority`, `category`, `assigned=any|me|unassigned`; detail;
  assign (self or `moderatorId`); notes; status transition (enforced state machine, closing
  requires a resolution); apply restriction (`warning`, `feature_restriction`, `suspension`,
  `ban` with reason, optional scopes and expiry); lift restriction.
- Appeals: list, detail with original case, restriction and subject, decide `uphold` or
  `overturn` with a reason; the response includes the restored state (`restrictionLifted`,
  `restrictionLiftedAt`, `accountStatus`).
- Users: search/filter (`q`, `role`, `status`), detail with profile, account status, active
  sessions, restrictions history, cases and related audit entries. No role/status mutation is
  offered because the API supports none.
- Oversight: list/detail rooms and events, room members, event RSVPs; `POST /rooms/:id/close`
  and `POST /events/:id/cancel` require `oversight:write`, a reason, cancel scheduled events
  or notify active RSVPs, emit realtime closure where applicable and write audit entries.
- `GET /metrics` (`metrics:read`) returns counts from real SQL queries plus database/Redis
  health checks, service metadata and honest configuration flags.
- `GET /audit-logs` (`audit:read`) is read-only and supports actor (username/email/ID),
  target (entity ID or metadata, including target user IDs written by case actions), action
  (partial match), entity type, and ISO date range filters.

Existing `/api/v1/moderation/*` routes keep member-cookie auth and staff-role checks for Phase
7 API compatibility and tests; the admin console uses only `/api/v1/admin/*`. Both layers call
the same trust service, so authorization and audit behaviour stay consistent.

### Audit and UI behaviour

- Admin login success, failed login, denied login, logout, case assignment/notes/transitions/
  enforcement, restriction lifts, appeal decisions and oversight close/cancel actions write
  audit rows. Case assignment/note/transition metadata now includes `targetUserId` so the
  audit viewer's target search finds actions against a member.
- The console shows clear loading, empty, error and role-denied states; every screen is
  keyboard reachable (native links/buttons, labelled inputs, focus styles, skip link); dialogs
  require a written reason for audited/destructive actions. Layout works from 1440px laptop
  widths to 1920px wide desktops, with a compact top navigation below that.
- The moderator overview uses only data the moderator can read (case and appeal queues) and
  explains that metrics/health need an admin role rather than showing invented numbers.

## Alternatives considered

- Reusing the member session and `/api/v1/moderation/*` for the console: rejected because it
  couples session lifetimes and cookie policy, leaves no room for separate admin CSRF/Origin
  handling, and does not provide least-privilege permissions for oversight/metrics.
- Stateless JWT admin sessions: rejected to keep immediate revocation, idle timeout and
  server-side role checks consistent with the existing session model.
- A separate service or database: rejected; the admin console operates on the same domain data
  and should reuse the same transactional services and audit trail. Isolation is enforced by
  app entry, path, cookie and RBAC rather than a second data store.
- A new router dependency in the admin app: rejected to avoid lockfile churn; the custom
  history router is small, testable and base-path aware.

## Consequences

- Migration `0007_admin_sessions.sql` adds one table; database tests now expect 41 tables.
- Production deployments need a real staff provisioning process (manual DB/admin operation or
  a future role-management feature); no staff account is created by default. `PUBLIC_ADMIN_URL`
  and CORS must include the admin origin.
- Admins can close rooms and cancel events with audit and notifications; LiveKit room end is
  best-effort when LiveKit is configured. A real SFU/LiveKit environment was not available in
  the build sandbox, so live media closure was not exercised.
- Role-management UI/API, per-action reason templates, audit retention/enforcement at the
  database level and real-time admin notifications remain future work.
