# ADR-0006: TURN policy — self-hosted coturn, short-lived HMAC credentials, optional relay-only privacy mode

- Status: Accepted
- Date: 2026-12-18
- Phase: 1 (credential issuance and client ICE config in Phase 3)

## Context

1:1 calls must connect across home NATs, carrier-grade NAT and restrictive firewalls. STUN
alone fails for roughly 10–20% of pairs, so a TURN relay is mandatory for reliability. TURN
relays media and is the largest variable infrastructure cost. TURN credentials embedded in
clients would leak and allow abuse. In peer-to-peer calls, ICE candidates can reveal a
participant's IP address to the other participant; some users need to hide it.

## Decision

- **Self-hosted coturn** as the default TURN server (Compose service `coturn`, config in
  `infra/docker/turnserver.conf`), with a clean option to switch to any TURN provider that
  speaks the same REST API. coturn is not run or verified in Phase 1 (no Docker).
- **REST-style time-limited credentials** (the coturn `use-auth-secret` scheme):
  `username = <expiry-unix>:<label>`, `credential = base64(HMAC-SHA1(static-auth-secret,
username))`. Implemented and unit-tested in `@kismet/webrtc`
  (`generateTurnCredentials`). Default TTL 1 hour; hard maximum 24 hours; secret must be ≥ 16
  characters and is shared only between the API and coturn. The API will issue credentials per
  session in Phase 3; **no static TURN password ever reaches a client**.
- The `<label>` is a non-identifying tag (planned: hash of user id + session epoch), so TURN
  logs do not directly identify users. Each issued credential is bound to one call where
  practical by TTL and server-side expiry.
- **Default transport policy `all`**: try direct host/srflx candidates, then relay. STUN +
  TURN URLs are configurable via `STUN_URLS` / `TURN_URLS`; TURN requires
  `TURN_STATIC_AUTH_SECRET` (enforced in config).
- **Optional relay-only privacy mode**: `ICE_TRANSPORT_POLICY=relay` makes the client gather
  only relayed candidates, so neither peer learns the other's IP address. It is a per-product
  or per-user option (Phase 3), with a clear trade-off: every call pays TURN bandwidth.
- Hardening in `turnserver.conf`: no plaintext CLI passwords in production, TLS listener on
  5349 for `turns:` in production, restricted relay port range (49160–49200/UDP), denied
  relaying to private/loopback ranges, per-session bandwidth cap (`max-bps`), no multicast,
  fingerprint and stale-nonce on, logging to stdout with rotation disabled (container logs).
- TURN URLs must include a `turns:` (TLS) URL in production; a `turn:` URL is acceptable only
  for local development.

## Alternatives considered

- **Public free TURN services**: unreliable, no SLA, privacy risk; rejected for anything
  beyond manual testing.
- **Managed TURN (Twilio NTS, Cloudflare, Metered)**: valid alternative behind the same
  REST credential scheme if self-hosting proves costly; requires external account/keys.
- **TURN over TCP/TLS only**: covers restrictive networks at a bandwidth/latency cost; kept as
  fallback (`turn:...?transport=tcp`, `turns:`), not the default.

## Consequences

- Cost exposure is explicit: TURN egress must be monitored and capped; relay-only mode
  multiplies bandwidth, so it is opt-in.
- One more service to operate (coturn) with public IP and UDP ports; it is isolated from the
  app database and holds no user data.
- The policy is small and testable: ICE config assembly, credential format and TTL validation
  are already covered by `@kismet/webrtc` tests; Phase 3 adds an integration test that the
  API-issued credentials verify against coturn's HMAC scheme.
