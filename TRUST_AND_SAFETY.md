# Kismet Trust & Safety

Status: policy + implemented workflow (Phases 7–10). Reporting, moderation cases, appeals,
restrictions, audit logs, the admin console RBAC UI and abuse rate limits are implemented; a real
age-assurance provider still requires external configuration.

## 1. Launch policy: adults only

- Kismet is for people **18 and older** at launch. Registration requires a date of birth; users
  under 18 are refused. Age-restricted accounts are not permitted.
- **Self-declared date of birth is not proof of age.** It is a policy gate, and nothing in the
  product or documents may claim otherwise.
- Age assurance appropriate to the launch jurisdiction must be added before public launch
  where required. The architecture provides a provider boundary
  (`AGE_ASSURANCE_PROVIDER`, `users.age_assurance_status`, `users.age_assured_at`):
  - `AGE_ASSURANCE_PROVIDER=none` (Phase 1): only self-declared DOB is recorded, status is
    `self_declared`. If a jurisdiction requires assurance, this configuration is not
    acceptable for launch there.
  - Provider adapter (Phase 7, **requires external configuration**): calls the configured
    provider, stores only the result status + timestamp (+ minimal reference id if required),
    never invents or simulates a "verified" result. Provider credentials must be supplied.
  - Human escalation: age-related concerns are routed to a moderator; automated results are
    not treated as infallible, and users can appeal.
- No claim of reliable automated age or harm detection. Automated signals can **flag** for
  human review only.

## 2. No silent recording

- Kismet never records or stores video or audio.
- Reports capture **context metadata and text** only: what type of context (match, message,
  profile, room, event, community), a context id, an optional snapshot of non-media metadata,
  and the reporter's description.
- There is no server-side media pipeline that could record a call. Group rooms use an SFU that
  forwards media; recording is disabled and must never be enabled by configuration.

## 3. Safety controls in the product

| Control                               | Target phase           | Notes                                                                                                                                                                                |
| ------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Instant skip/end, next match          | 3–4                    | One click, no confirmation friction                                                                                                                                                  |
| Block                                 | 5 (enforced 4–6)       | Enforced across matchmaking, messaging, rooms, discovery; stored in `blocks`                                                                                                         |
| Report                                | 7 (schema ready in P1) | Categories: harassment, impersonation, spam, suspicious behavior, sexual content, hate speech, violence/threats, other; "other" requires a description                               |
| Mute / leave room                     | 6                      | Room-level controls                                                                                                                                                                  |
| Account restrictions                  | 7                      | warning, feature_restriction (scoped), suspension, ban; with start/expiry/lift and audit                                                                                             |
| Rate limits & abuse controls          | ongoing                | Global + auth limits (Redis store when configured), per-account login backoff (5 attempts, exponential lock to 15 min), per-socket/action limits. No CAPTCHA/WAF built in (external) |
| Email verification / session controls | 2                      | Reduce spam and takeover                                                                                                                                                             |
| Safety centre                         | 7                      | Privacy, blocked users, reports history, age assurance status                                                                                                                        |

## 4. Moderation workflow (Phase 7 design, schema present in Phase 1)

1. **Report** (user) → `reports` row with category, priority (default from taxonomy),
   context, optional description; optional merge into a `moderation_cases` row.
2. **Triage** (moderator, admin app) → queue ordered by priority then age; assign to self;
   view account history, prior actions and context (no media recording exists).
3. **Investigate** → add notes/actions (`moderation_actions`: note, warn, content_remove,
   restrict, suspend, ban, dismiss, escalate, lift_restriction). Every action records
   moderator, reason, timestamp and case.
4. **Act** → `account_restrictions` row (scope, reason, start/expiry, issued_by,
   moderation_action_id). Restrictions are checked server-side on every protected action.
5. **Notify** → `notifications` (type `moderation` / `account`) with the outcome and reason.
6. **Appeal** → user submits an appeal (Phase 7 table/workflow); a different moderator
   reviews; outcome recorded in the case and audit log.
7. **Audit** → `audit_logs` records every privileged action (actor, role, action, entity,
   hashed IP, user agent, metadata). Append-only in application code; DB-level append-only
   enforcement and retention policy are planned.
8. **Escalation** → urgent categories (sexual content, violence/threats) default to `urgent`
   priority; cases can be escalated; super_admin can review.

**Human escalation is always available.** Automated signals never replace a human decision;
users can contact support and appeal any automated action.

## 5. Community and room safety (Phase 6–7)

- Hosts and moderators can remove participants and ban from their room (`room_bans` with
  optional expiry); room-level bans do not override platform blocks.
- Rooms have visibility (public/private/invite-only), capacity limits and expiry for
  temporary rooms; invite links use hashed, expiring tokens.
- Reports can be made from inside a room; room owners are responsible for their scheduled
  events, with platform moderation overriding.

## 6. What we will not build

- Recording of calls.
- Engagement mechanics that punish leaving or reward harassment/popularity gaming.
- Automatic bans with no human review or appeal path.
- Claims that automated age or harm detection is reliable.
- Public directories of sensitive data (precise location, contact details, private messages).

## 7. Incident response (working outline)

1. Triage severity and user impact.
2. Contain: disable affected account/feature via restriction; revoke sessions if needed.
3. Preserve evidence: audit logs, reports, case notes (no media exists to preserve).
4. Notify affected users and, where required, authorities/regulators per legal advice.
5. Post-incident review; update this document and controls.

Contact: founder/CEO provides the safety contact address and response targets before launch.

## 9. Phase 10 operations notes

- Per-account login backoff (`login_attempts`, `LOGIN_MAX_ATTEMPTS`, exponential lock up to
  `LOGIN_BACKOFF_MAX_SECONDS`) returns 429 with a retry hint and records an `auth.login_blocked`
  audit event; successful login clears the row. Combined with Redis-backed rate limits this
  reduces credential stuffing and brute-force attempts without locking accounts permanently.
- Retention cleanup (`npm run db:cleanup`, Compose `cleanup` profile) removes expired sessions,
  tokens, notifications, stale login rows and expired invitations; run it daily.
- Metrics and optional 5xx error webhook are documented in [OPERATIONS.md](OPERATIONS.md); they
  do not carry member content, emails or raw IPs.
- Still external/not built: human moderation staffing and SLAs, age-assurance provider
  (default honest `none`), CAPTCHA/WAF, legal review of this policy, and production execution
  of the Docker/Caddy topology in the build sandbox.

## 8. Phase 7 implementation notes

- **Age assurance:** `AGE_ASSURANCE_PROVIDER=none` is the honest default: no check is
  configured, the safety centre says so, and self-declared DOB stays `self_declared`.
  `AGE_ASSURANCE_PROVIDER=test` is a deterministic dev/test adapter only (rejected when
  `NODE_ENV=production`). A real provider must be compliance-approved, supply credentials and
  a signed result/reference, and keep identity documents on its own systems. No media is
  scanned or stored.
- **Reports and cases:** each report creates a moderation case (`open`, priority from the
  category) and records context references only. Case transitions are enforced by
  `CASE_TRANSITIONS`; closing requires a resolution. Notes, assignment, enforcement and
  transitions write audit rows.
- **Restrictions:** warning, scoped feature restriction (`matchmaking`, `messaging`, `calls`,
  `rooms`, `discovery`, `events`), suspension, ban — with reason, expiry, lift and audit.
  Enforced in matchmaking, call signaling, DMs, room create/join/chat, discovery and profiles.
- **Appeals:** restricted/suspended/banned members can appeal from the safety centre; a
  moderator upholds or overturns with a reason. Overturn lifts the restriction and restores
  access. Both outcomes notify the member and are audited.
- **Audit:** append-only in application code via `writeAudit`; moderator-only read API
  `GET /api/v1/moderation/audit-logs`. DB-level append-only enforcement and retention policy
  are still planned before launch.
- **Open before launch:** real age-assurance provider selection and jurisdictional scope;
  moderation staffing/SLAs; DB-level audit immutability and retention; Phase 8 admin UI.
