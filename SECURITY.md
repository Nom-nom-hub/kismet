# Kismet Security

Status: **skeleton + Phase 1 controls.** This document lists what exists today, what is
planned, and the known limitations. It will grow with every phase.

Report a vulnerability privately to the founder (do not open a public issue). Include steps to
reproduce and impact. We aim to acknowledge within 72 hours.

## 1. Controls implemented in Phase 1

| Control                      | Where                                         | Notes                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Argon2id password hashing    | `packages/auth/src/password.ts`               | OWASP baseline: m=19456 KiB, t=2, p=1, 32-byte output, random 16-byte salt; rehash detection                                                                                   |
| Password policy              | `packages/auth/src/policy.ts`                 | 10–128 chars, common-password blocklist, rejects account identifiers                                                                                                           |
| Opaque session tokens        | `packages/auth/src/session.ts`                | 256-bit random token; only SHA-256 hash stored; constant-time comparison helper                                                                                                |
| Server config validation     | `packages/config/src/server.ts`               | Fail-fast; messages names variables only, never values; production requires `IP_HASH_SECRET`; forbids wildcard CORS                                                            |
| Security headers             | `apps/api/src/app.ts` + `@kismet/security`    | CSP `default-src 'none'`, `frame-ancestors 'none'`, nosniff, CORP/COOP, Referrer-Policy, Permissions-Policy (camera/mic self only), HSTS in production, `x-powered-by` removed |
| CORS allowlist               | `@fastify/cors` + `isOriginAllowed`           | Exact-origin matching, credentials allowed only for listed origins                                                                                                             |
| Rate limiting                | `@fastify/rate-limit`                         | Global limit (default 300 / minute), shared error envelope on 429. **In-memory only in Phase 1**                                                                               |
| Body limit                   | Fastify `bodyLimit`                           | 256 KB; Socket.IO `maxHttpBufferSize` 64 KB                                                                                                                                    |
| Input validation             | `@kismet/validation` + `parseOrThrow`         | Every untrusted input parsed with Zod; errors returned as field details without stack traces                                                                                   |
| Error envelope / no leak     | `apps/api/src/errors.ts`                      | 5xx messages are replaced with a generic message; internal error logged with request id only                                                                                   |
| Request ids                  | `apps/api/src/app.ts`                         | UUID generated per request; incoming `x-request-id` only accepted if `[A-Za-z0-9_-]{8,64}`                                                                                     |
| Structured log redaction     | pino redact + `redactObject`                  | Cookies, authorization, tokens, passwords, emails, DOB redacted; request bodies are not logged                                                                                 |
| IP privacy                   | `hashIp` (HMAC-SHA256, truncated)             | IPs stored/logged only as keyed hashes; raw IPs are not in the schema                                                                                                          |
| UUID-validated channel names | `@kismet/realtime`                            | Prevents channel-name injection                                                                                                                                                |
| TURN credential design       | `@kismet/webrtc`                              | Short-lived HMAC credentials (≤ 24 h hard cap, default 1 h), never static passwords in clients                                                                                 |
| Secrets hygiene              | `.gitignore`, `.env.example`, `.dockerignore` | No real `.env` committed; env values are not echoed in config errors                                                                                                           |

## 2. Planned controls by phase

- **Phase 2 (Identity)**: HttpOnly + `Secure` + `SameSite=Lax/Strict` session cookies, session
  rotation on login/password change, session listing and revocation, CSRF protection for
  cookie-authenticated state changes (double-submit token or SameSite + origin check),
  email-verification and reset token hashing with single use + expiry, login throttling and
  account lockout backoff (Redis), password change invalidates other sessions, passkey
  (WebAuthn) support, account deletion with session/token cleanup, data export.
- **Phase 3 (Realtime)**: Socket.IO handshake authentication from session cookie, per-event
  authorization, per-socket rate limits, payload validation via `@kismet/realtime`, origin
  checks, signaling abuse limits, no private data in signaling payloads, relay policy option.
- **Phase 4 (Matchmaking)**: per-user queue locks, atomic pairing in Redis, IP/participant
  abuse limits, no private data in match events.
- **Phase 5 (Social)**: messaging authorization on every read/write, block enforcement
  everywhere, DM privacy policy checks, reaction/message rate limits, unread count integrity.
- **Phase 6 (Rooms)**: room authorization on join/publish, SFU token minting scoped to one
  room and identity, host/mod permission checks, invite-token hashing + expiry, room bans.
- **Phase 7 (Safety)**: report/abuse rate limits, moderation RBAC, append-only audit logs,
  evidence access controls, restrictions enforced server-side on every protected route.
- **Phase 8 (Admin)**: separate admin sessions, strict RBAC (least privilege), every
  privileged action authorized + audited, admin route isolation from member app.
- **Phase 10 (Production)**: Redis-backed shared rate limiting, dependency audit + SCA,
  secret manager, CSP for web apps with hashes/nonces if inline scripts are ever added,
  penetration test / threat-model review, backup encryption, least-privilege DB roles.

## 3. Threat model (working list)

| Threat                                                 | Impact | Phase 1 posture                                                     | Planned mitigation                                                         |
| ------------------------------------------------------ | ------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Account takeover (credential stuffing, weak passwords) | High   | Argon2id + password policy + no auth routes yet                     | Rate limits, lockout backoff, email verification, 2FA/passkeys             |
| Session theft (XSS, cookie theft)                      | High   | No sessions yet; logs redact cookies                                | HttpOnly/Secure cookies, CSP, session rotation/revocation                  |
| Malicious WebSocket events                             | High   | No client events registered                                         | Auth handshake, envelope + payload schemas, per-event authz/limits         |
| Unauthorized room access                               | High   | No rooms yet                                                        | Server-side membership checks, scoped SFU tokens                           |
| Matchmaking manipulation / duplicate matches           | Medium | No queue yet                                                        | Atomic Redis claim, one queue per user, rate limits                        |
| Signaling abuse                                        | Medium | No signaling yet                                                    | Authenticated signaling, payload validation, size/rate limits              |
| Peer IP exposure                                       | Medium | Policy + TURN config only                                           | TURN relay mode for privacy; STUN default documented; relay hides peer IPs |
| Spam / impersonation / harassment                      | High   | Taxonomy only                                                       | Block/report, rate limits, human moderation, audit                         |
| Data leakage in logs/errors                            | Medium | Redaction + envelope                                                | Keep review in each PR; no PII in logs                                     |
| Admin privilege escalation                             | High   | Admin app has no functions                                          | Separate auth, RBAC, audit, least privilege                                |
| CSRF on state-changing requests                        | Medium | No state-changing routes yet                                        | CSRF tokens + SameSite + origin checks in Phase 2                          |
| SQL injection                                          | High   | Drizzle parameterized queries only; no raw string SQL with input    | Keep parameterized queries; review raw SQL                                 |
| XSS                                                    | High   | React escaping by default; no `dangerouslySetInnerHTML`; CSP on API | Web CSP via proxy; sanitize any user HTML (profiles/bios are plain text)   |
| Secret leakage                                         | High   | Only `.env.example`; config errors hide values                      | Secret manager in production; rotate leak immediately                      |
| Age bypass                                             | High   | Adult-only policy + DOB field; no assurance yet                     | Age-assurance provider adapter boundary + human escalation (Phase 7)       |
| Abuse of exports/deletion                              | Medium | Not built                                                           | Auth + rate limit + audit when built                                       |

## 4. Known limitations (read before any public exposure)

1. **No authentication exists yet.** Do not deploy the API or admin app beyond a private
   development environment until Phase 2 (identity) and Phase 8 (admin) are complete.
2. Socket.IO accepts connections without authentication; no events are handled, but a socket
   gateway with no authentication must not be exposed as a feature.
3. Rate limiting is in-process memory; it resets on restart and is not shared across replicas.
4. There is no CSRF protection yet because no cookie-authenticated mutation exists yet.
5. No automated dependency-vulnerability scanning or SAST is wired into CI yet.
6. Docker/Compose, coturn and LiveKit configs have not been exercised in this environment.
7. Email verification, password reset and other email flows do not exist yet; no enumeration
   protections are needed until those endpoints exist.

## 5. Secret management

- Local: copy `.env.example` → `.env`; never commit `.env`.
- Production: inject secrets as environment variables from your hosting secret store. Keep
  `IP_HASH_SECRET`, `TURN_STATIC_AUTH_SECRET`, `LIVEKIT_API_SECRET`, database and Redis
  passwords out of images and logs. Rotate `IP_HASH_SECRET` to break linkability of old IP
  hashes. Rotate the TURN secret (short-lived credentials expire on their own).
- If a secret is ever committed: rotate it immediately, then purge history.
