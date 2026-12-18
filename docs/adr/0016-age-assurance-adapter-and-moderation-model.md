# ADR-0016: Age assurance adapter and moderation model

- Status: Accepted
- Date: 2026-12-18
- Phase: 7 (trust and safety)

## Context

Phase 1 defined the adult-only policy and a provider boundary in ADR-0007. Phase 7 must make
safety real: reports must become auditable moderation cases, restrictions must be enforced on
HTTP and realtime paths, restricted members must be able to appeal, and age assurance must
never claim a verification that did not happen, because no provider is configured yet. The
moderator UI is Phase 8; Phase 7 only exposes a moderator-only API.

## Decision

### Age assurance adapter

- One interface, `AgeAssuranceProvider` in `apps/api/src/services/age-assurance.ts`, with
  `startConsent({ userId, returnUrl? })` returning `unconfigured`, `pending`, `verified` or
  `failed`. `AGE_ASSURANCE_PROVIDER` accepts `none` (default) and `test`.
- `none` is an honest unconfigured adapter: it is `configured: false`, returns `unconfigured`,
  writes an audit entry, and **never** marks a user verified. The member app shows a clear
  "not configured" state and keeps self-declared date of birth (`age_assurance_status =
self_declared`).
- `test` is deterministic, labels results `assurance_level = test_only` and `provider = test`,
  and is rejected by config validation when `NODE_ENV=production`.
- Every configured check writes an `age_assurance_checks` row (provider, status, assurance
  level, reference, details, timestamp) and an audit entry. Only a `verified` result sets
  `users.age_assurance_status = provider_verified` and `age_assured_at`.
- Self-declared birthdays are validated as 18+ and stored separately; they never upgrade the
  status to verified. Kismet stores no identity documents, selfies or media, and no automated
  age detection runs on video or audio.
- **What a real provider must supply:** a compliance-approved vendor, API credentials held as
  environment variables, consent capture, a redirect or SDK flow, a signed callback/webhook or
  server-side result lookup, and a result limited to status + assurance level + minimal
  reference. Legal review decides which launch jurisdictions and features require it. Until
  then, `none` is honest and launch in assurance-required jurisdictions is blocked.

### Moderation model

- `POST /api/v1/reports` creates one `moderation_cases` row and one linked `reports` row in a
  transaction, with category, default priority, subject, reporter, context type/id and a
  minimal non-media `context_snapshot`. Message reports reuse the same trust service. Every
  report write is audited.
- Case lifecycle is enforced by `CASE_TRANSITIONS` in `@kismet/moderation`:
  `open → triaged | investigating | actioned | escalated | closed`, `triaged →
investigating | actioned | escalated | closed`, `investigating → actioned | escalated |
closed`, `escalated → investigating | actioned | closed`, `actioned → closed`, `closed`
  terminal. Closing requires a resolution. Transitions, assignment and notes are audited.
- Notes are `moderation_actions` rows with `action_type = note`; enforcement actions are
  `warn`, `restrict`, `suspend`, `ban` plus `lift_restriction`. Enforcement inserts an
  `account_restrictions` row (type, scopes, reason, issuer, expiry, linked action) and moves
  the case to `actioned`.
- Restriction scopes are `matchmaking`, `messaging`, `calls`, `rooms`, `discovery`, `events`.
  Warnings never block features. Feature restrictions, suspensions and bans are checked
  server-side in matchmaking eligibility, messaging, call signaling (`call.invite` and
  `call.accept`), room create/join/chat, discovery and profile surfaces. Bans and suspensions
  also make `isSessionActive` false so realtime sockets close, while HTTP sessions stay valid
  so the member can read the notice and appeal.
- Appeals (`appeals` table) can be submitted by a member with an active non-warning
  restriction or a suspended account. A moderator records `uphold` or `overturn` with a reason.
  Overturning lifts the linked restriction, lifts a legacy `users.status = suspended` value,
  logs a `lift_restriction` action, and immediately restores feature access. Both outcomes
  notify the member and are audited.
- Audit logs remain append-only in application code: safety/moderation writes go through
  `writeAudit`; the moderator-only read endpoint returns actor, role, action, entity, metadata
  and timestamp. DB-level append-only enforcement is still future work.

## Alternatives considered

- Blocking login for suspended users (Phase 2 behaviour): rejected for Phase 7 because it made
  appeal and restriction notice impossible in the member app. Feature paths now enforce the
  restriction instead, and realtime sessions close for suspension/ban.
- Storing one case per subject and merging reports: rejected for Phase 7 simplicity and clear
  evidence chains; merging can be added later without schema change.
- Simulating a provider in development so the UI shows "verified": rejected; it would violate
  the honesty rule. The `test` adapter is explicit, labelled, and production-blocked.

## Consequences

- Moderation API is ready for the Phase 8 admin app; no admin UI exists yet, so enforcement
  and appeal decisions are exercised by integration tests and a Playwright fixture.
- Real age assurance remains **requires external configuration** and is listed in
  `PROJECT_STATUS.md`; the default stays honest.
- Existing client/session expectations changed: suspended/banned members can sign in to reach
  the safety centre; tests were updated to assert this and to assert feature denial separately.
