# Kismet Cost Model

Status: planning estimates (2026-12-18). Numbers are formulas and illustrative monthly ranges,
not vendor quotes. Re-measure with real traffic using [PHASE10_LOAD_REPORT.md](PHASE10_LOAD_REPORT.md)
and your hosting provider's current pricing.

## Assumptions

| Variable      | Meaning                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `MAU`         | Monthly active members                                                                           |
| `DAU` / `CCU` | Daily active / peak concurrent members in calls or rooms                                         |
| `MSG`         | Messages per active day per member                                                               |
| `VIDEO_MIN`   | Member-minutes of 1:1 video per month                                                            |
| `SFU_MIN`     | Member-minutes of group video per month                                                          |
| `TURN_SHARE`  | Fraction of calls that must relay through TURN (corporate NAT/mobile; plan 20–40%)               |
| `MEDIA_GB_H`  | Relayed media bandwidth: roughly 0.25–0.5 GB per member-minute (two-way audio+video at 1–2 Mbps) |
| `SFU_GB_H`    | SFU egress/ingress bandwidth: roughly 1–3 GB per member-minute for group calls                   |
| `STORAGE_GB`  | Avatars + database + backups retained                                                            |

## Monthly components

1. **Application servers** — 2 small containers (API + web/admin) or one VM:
   `ceil(CCU / 300) * (2 vCPU / 4 GB)` baseline plus headroom. The Phase 10 baseline served
   ~100 logins/s and ~500 authenticated reads/s on one local process with embedded Postgres;
   production sizing must be re-measured with managed Postgres and Redis (SQL/Redis network
   round trips dominate). Estimate: small VM/2 containers per ~300–500 CCU.
2. **PostgreSQL** — managed instance with HA + PITR. Size by connections and data volume, not
   message count alone: messages, audit logs, notifications, sessions. Budget 2× storage for
   WAL/backups. Small managed instance for early traffic; scale tier as `MSG * DAU` grows.
3. **Redis** — managed small instance for rate limits, queue coordination and presence.
   Memory scales with concurrent sessions and Socket.IO adapter rooms, not historical data.
4. **TURN bandwidth** — usually the largest variable cost for video:
   `TURN_GB = VIDEO_MIN * TURN_SHARE * MEDIA_GB_H`. Egress traffic is billed per GB by most
   clouds; prefer a provider with cheap egress or a dedicated TURN host. TURN credentials are
   short-lived (time-limited HMAC), so abuse requires leaking an active credential.
5. **SFU bandwidth (group video)** — only if `LIVEKIT_ENABLED`: `SFU_GB = SFU_MIN * SFU_GB_H`.
   One participant's stream is forwarded to N-1 others, so group calls scale faster than 1:1.
   Keep group rooms small/capacity-limited until measured.
6. **Storage and backups** — avatar uploads (WebP after validation, small), database size,
   and off-host logical backups. `STORAGE_GB` grows with `MAU` and message history. Use
   object storage with lifecycle rules when running more than one host.
7. **Monitoring and logging** — metrics scraper, log retention, error tracker, uptime checks.
   Usually a fixed low monthly cost until log volume grows; sample/retain logs 14–30 days.
8. **Moderation** — human moderator hours (largest non-infrastructure cost at scale),
   admin console hosting (included in app servers), and optional age-assurance provider fees
   per verification. No automated content scanning is included by default; budget for a
   human queue and document escalation in [TRUST_AND_SAFETY.md](../TRUST_AND_SAFETY.md).

## Illustrative scenario (early production, 5,000 MAU / 500 DAU / 80 CCU)

| Item                      | Assumption                                                      | Monthly estimate (order of magnitude)                                                |
| ------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| App compute               | 1–2 small VMs/containers, web/admin static via CDN or same host | $20–80                                                                               |
| PostgreSQL                | Small managed HA instance + 50 GB + PITR                        | $40–150                                                                              |
| Redis                     | Small managed instance                                          | $15–40                                                                               |
| TURN                      | 120,000 video-min × 30% relay × 0.35 GB ≈ 12,600 GB egress      | Dominant: $500–1,800 depending on egress rate; self-hosted TURN VM can cut unit cost |
| SFU                       | Disabled or small managed plan                                  | $0–150                                                                               |
| Storage/backups           | 50–100 GB object storage + off-host backups                     | $5–25                                                                                |
| Monitoring/error tracking | Scraper + logs + error tracker                                  | $0–80                                                                                |
| Moderation/age assurance  | Part-time human coverage; provider fees only if enabled         | Policy/budget decision                                                               |

## Cost levers

- Keep `ICE_TRANSPORT_POLICY=relay` (privacy + predictable media path), but negotiate egress
  or run TURN on a host with included transfer; monitor `TURN_SHARE` from coturn metrics.
- Cap 1:1 call duration and room capacity; disable group video until TURN/SFU costs are
  understood.
- Run cleanup daily to purge expired sessions/tokens/notifications and control database growth.
- Use a CDN for static web/admin assets and avatars when moving to object storage.
- Sample logs and set retention windows; keep metrics low-cardinality (already route-based).
- Horizontal scaling adds managed Redis/Postgres round-trip costs; measure before scaling.

All estimates exclude engineering salaries, legal counsel for privacy/terms, and payment
processing (Kismet has no payments). Revisit this model after the first month of real traffic.
