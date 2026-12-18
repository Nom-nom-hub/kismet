# Kismet Privacy Notice (working draft)

Status: **draft / engineering policy.** Not legal advice. Must be reviewed by counsel before
public launch. This document describes what Kismet is designed to collect and why; it matches
the database schema in `packages/database` and the product plan in [PRD.md](PRD.md).

## Principles

1. **Collect the minimum needed to run the product.** No silent recording. No selling data.
   No advertising trackers in Phase 1 code (there are no analytics scripts at all).
2. **The user controls visibility.** Profile visibility, discoverability, presence visibility,
   DM/friend/room-invite policies and notification preferences are explicit settings.
3. **Privacy in logs.** IP addresses are stored/logged only as keyed HMAC hashes
   (`IP_HASH_SECRET`). Cookies, tokens, passwords and emails are redacted from logs.
4. **Local-first development.** Local dev uses no third-party services.

## What is collected (by design)

| Data                                                                                     | Purpose                                                  | Table(s)                                                                                  | Notes                                                                                                                   |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Email, username, password hash, date of birth, age-assurance status                      | Account, adult-only eligibility, login, security notices | `users`                                                                                   | Password is Argon2id hash only; never plaintext                                                                         |
| Display name, bio, avatar URL, country/city/timezone, languages, interests, social links | Profile and matching                                     | `profiles`, `user_languages`, `user_interests`                                            | Country is coarse (ISO-2); no precise location field                                                                    |
| Sessions, device fingerprints (hashed), user agent, hashed IP                            | Security, session management                             | `sessions`, `devices`                                                                     | Raw IP not stored; token only as SHA-256 hash                                                                           |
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

- Phase 1 web app sets no tracking cookies and loads no third-party scripts; fonts are
  self-hosted.
- Phase 2 will use a single HttpOnly, Secure, SameSite session cookie plus a CSRF token;
  details will be documented here before release.

## Retention (planned policy; jobs land with the features)

| Data                                        | Planned retention                                                                                                                                    |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sessions                                    | Until expiry (30 days default) or revocation, then purged by cleanup job                                                                             |
| Expired email/reset tokens                  | Purged 24 h after expiry                                                                                                                             |
| Notifications                               | 90 days unless expired sooner (`expires_at`)                                                                                                         |
| Match history                               | 12 months, then aggregated or deleted                                                                                                                |
| Messages                                    | Kept until a participant deletes them or the conversation is removed, subject to safety holds                                                        |
| Reports/cases/moderation actions/audit logs | Kept as required for safety and legal obligations (target 24 months for audit logs, configurable); access restricted to authorized moderators/admins |
| Deleted accounts                            | Enter `pending_deletion`, data removed after a grace period, audit/moderation records retained under a pseudonymous id where legally required        |

Cleanup jobs and the deletion/export flows are **planned**; they are not implemented in Phase 1.

## User rights (to be implemented in Phase 2+)

- Access and export: a machine-readable export of profile, preferences, friendships, messages
  authored by the user, and reports filed by the user (`data export` endpoint, planned).
- Deletion: account deletion with password re-authentication and grace period (planned).
- Rectification: profile and preferences are user-editable.
- Objection/restriction: privacy settings, block list, notification preferences.
- Contact: privacy contact address to be provided by the founder before launch.

## Processors / third parties

Phase 1 uses no third-party processors. Before launch the following must be documented here
with provider, region and data-processing terms:

- Hosting and database provider
- Email delivery provider (transactional email)
- Age assurance provider (if required in launch jurisdictions) — receives only what the
  provider needs; see [TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md)
- TURN server operator (relays encrypted WebRTC media; cannot read media contents)
- SFU provider (LiveKit) if cloud-hosted (sees room metadata and media streams in transit)
- Error tracking / monitoring provider

## Children

Kismet is **adult-only at launch (18+)**. Accounts for people under 18 must not be created.
Self-declared date of birth is a policy gate, not proof of age. See
[TRUST_AND_SAFETY.md](TRUST_AND_SAFETY.md).
