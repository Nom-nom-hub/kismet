# Kismet Privacy Notice (working draft)

Status: **draft / engineering policy.** Not legal advice. Must be reviewed by counsel before
public launch. This document describes what Kismet is designed to collect and why; it matches
the database schema in `packages/database` and the product plan in [PRD.md](PRD.md).

## Principles

1. **Collect the minimum needed to run the product.** No silent recording. No selling data.
   No advertising trackers in Phase 1 code (there are no analytics scripts at all).
2. **The user controls visibility.** Profile visibility, discoverability, presence visibility,
   DM/friend/room-invite policies and notification preferences are explicit settings.
3. **Privacy in logs.** IP addresses are stored only as keyed HMAC hashes
   (`IP_HASH_SECRET`). Request logs contain method, path without query, host and status only;
   no raw IPs, cookies, headers or query strings. Credential-like fields are redacted.
   Phase 10 error-tracking webhooks send error metadata (no members, bodies, cookies or IPs).
4. **Local-first development.** Local dev uses no third-party services.

## What is collected (by design)

| Data                                                                                     | Purpose                                                  | Table(s)                                                                                  | Notes                                                                                                                   |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Email, username, password hash, date of birth, age-assurance status                      | Account, adult-only eligibility, login, security notices | `users`                                                                                   | Password is Argon2id hash only; never plaintext                                                                         |
| Display name, bio, avatar URL, country/city/timezone, languages, interests, social links | Profile and matching                                     | `profiles`, `user_languages`, `user_interests`                                            | Country is coarse (ISO-2); no precise location field                                                                    |
| Sessions, device fingerprints (hashed), user agent, hashed IP                            | Security, session management                             | `sessions`, `devices`                                                                     | Raw IP not stored; token only as SHA-256 hash                                                                           |
| Login backoff state (hashed account key, failure count, lock expiry)                     | Brute-force protection                                   | `login_attempts` (Phase 10)                                                               | Keyed by SHA-256 of lowercased email, never the raw email; cleared on successful login and purged after 24 h            |
| Email/password-reset tokens (hashed)                                                     | Verification and recovery                                | `email_verification_tokens`, `password_reset_tokens`                                      | Single use, expiring (Phase 2)                                                                                          |
| Passkey public keys                                                                      | Optional sign-in                                         | `webauthn_credentials`                                                                    | Public key material only (Phase 2)                                                                                      |
| Preferences                                                                              | Privacy, notifications, theme                            | `user_preferences`, `matchmaking_preferences`                                             |                                                                                                                         |
| Friendships, blocks, matches                                                             | Social graph and matching safety                         | `friendships`, `blocks`, `matches`                                                        | Match history supports recently-met avoidance                                                                           |
| Messages, reactions, read state                                                          | Direct messaging                                         | `conversations`, `messages`, `message_reactions`, `conversation_participants`             | Deleted account → sender set to null; message body stays for the other participant (to be revisited with deletion flow) |
| Rooms, memberships, invitations, events, RSVPs, communities                              | Community features                                       | `communities`, `rooms`, `room_*`, `events`, `event_rsvps`                                 | Invite and room-ban records                                                                                             |
| Notifications                                                                            | In-app notifications                                     | `notifications`                                                                           | Data payload holds ids/titles only, never message bodies                                                                |
| Reports, moderation cases/actions, restrictions, audit logs                              | Trust & safety and security                              | `reports`, `moderation_cases`, `moderation_actions`, `account_restrictions`, `audit_logs` | Report context is metadata/text. **No video or audio is ever recorded**                                                 |

## What is never collected

- Video or audio recordings of calls (there is no recording feature).
- Raw IP addresses in the database or logs (keyed hashes only; web server/CDN logs are an
  infrastructure concern to configure with short retention).
- Precise geolocation.
- Private messages for advertising or profiling.

## Cookies and client storage

- The member web app sets no tracking cookies, loads no third-party scripts or analytics and
  self-hosts fonts. Theme/UI preferences use local browser storage where needed.
- Authentication uses an opaque, HttpOnly, Secure (production), SameSite=Lax session cookie
  (`kismet_session`) plus a readable double-submit CSRF cookie (`kismet_csrf`). The admin
  console uses separate `kismet_admin_session` / `kismet_admin_csrf` cookies with shorter
  lifetimes. Session tokens are stored only as SHA-256 hashes.
- WebRTC media flows directly between members or through the configured TURN/SFU relay;
  Kismet servers do not receive or record media (SDP/ICE signaling is relayed and not
  persisted).

## Retention (implemented where noted; otherwise target policy)

| Data                                        | Retention / control                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessions and admin sessions                 | Until expiry (30 days default) or revocation; expired and long-revoked rows (7 days) purged by `db:cleanup` / `cleanup` service (Phase 10, implemented) |
| Email verification / password reset tokens  | Single use, expiring; expired rows purged by cleanup (Phase 10, implemented)                                                                            |
| Notifications                               | Expired rows and rows older than the retention window purged by cleanup (Phase 10, implemented)                                                         |
| Login backoff rows                          | Cleared on successful login; stale rows (>24 h since update) purged by cleanup (Phase 10, implemented)                                                  |
| Room invitations                            | Expired non-pending invitations purged by cleanup (Phase 10, implemented)                                                                               |
| Match history                               | Target 12 months, then aggregated or deleted (policy; not an automatic job yet)                                                                         |
| Messages                                    | Kept until a participant deletes them or the conversation is removed, subject to safety holds; message bodies are not stored in logs or notifications   |
| Reports/cases/moderation actions/audit logs | Kept as required for safety and legal obligations (target 24 months for audit logs, configurable); access restricted to authorized moderators/admins    |
| Deleted accounts                            | Soft-deleted/pseudonymized with sessions revoked and avatar files removed; audit/moderation records retained as legally required                        |

## User rights (implemented in the member app)

- Access and export: a machine-readable export of profile, preferences, friendships, messages
  authored by the user and reports filed by the user, behind authentication, CSRF and recent
  password confirmation.
- Deletion: account deletion with password re-authentication, session revocation, removal of
  personal profile fields and avatar files. Message bodies remain for the other participant
  with the sender removed where required for conversation integrity; audit/moderation records
  are retained.
- Rectification: profile and preferences are user-editable.
- Objection/restriction: privacy settings, block list, notification preferences, presence and
  discoverability controls.
- Contact: privacy contact address must be provided by the operator before launch; it is
  external configuration, not hard-coded in the codebase.

## Processors / third parties

No third-party processor is enabled by default in local development. Before public launch the
operator must document provider, region and data-processing terms for each service actually
used (all are external configuration, see [DEPLOYMENT.md](DEPLOYMENT.md)):

- Hosting and database provider
- Email delivery provider (transactional email)
- Age assurance provider (if required in launch jurisdictions) — receives only what the
  provider needs; see [TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md)
- TURN server operator (relays encrypted WebRTC media; cannot read media contents)
- SFU provider (LiveKit) if cloud-hosted (sees room metadata and media streams in transit)
- Error tracking / monitoring provider (optional Phase 10 webhook; no PII sent by the API)
- Object storage provider if avatars move off local disk

## Children

Kismet is **adult-only at launch (18+)**. Accounts for people under 18 must not be created.
Self-declared date of birth is a policy gate, not proof of age. See
[TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md).
