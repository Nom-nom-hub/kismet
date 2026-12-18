# Phase 10 Load and Performance Report

Date: 2026-12-18. Raw data: [PHASE10_LOAD_REPORT.json](PHASE10_LOAD_REPORT.json).
Harness: `load/load-smoke.ts` (`npm run load:smoke -- --out docs/PHASE10_LOAD_REPORT.json`).

## Method

- **Real stack in one process**: Node v24.22.1, Fastify + Socket.IO API built by the real
  `buildApp()`, real embedded PostgreSQL on the same host, migrated and seeded, real
  `socket.io-client` over WebSocket, real HTTP via `fetch`.
- **Not the production topology**: single API process, no Redis (in-memory rate limits and
  queue), embedded local database instead of a network-managed Postgres, load generator and
  server share the same CPU. Numbers are a **single-node local baseline**, not a capacity
  guarantee.
- Test config raises rate limits and socket/room/signaling budgets so scenarios measure
  handling rather than intentionally tripping limits (production defaults remain lower).
- Secondary users are inserted into seeded structures (hashed password cloned, profiles,
  preferences, language, interest, sessions) to exercise real registration-equivalent data.

## Measured results (run 2026-12-18T13:45:38Z)

### HTTP

| Scenario                               | Requests / concurrency | Success | Throughput  | p50      | p95      | p99      |
| -------------------------------------- | ---------------------- | ------- | ----------- | -------- | -------- | -------- |
| Auth login (Argon2id verify + session) | 40 / 20                | 40/40   | 101.7 req/s | 168.3 ms | 314.0 ms | 353.8 ms |
| Authenticated read `GET /api/v1/me`    | 300 / 25               | 300/300 | 496.1 req/s | 48.4 ms  | 69.2 ms  | 87.9 ms  |

Login latency is dominated by Argon2id hashing (mean 181.7 ms); reads are dominated by session
lookup + profile query (mean 49.8 ms). Max observed: login 353.8 ms, read 99.7 ms.

### Realtime

| Scenario               | Workload                                             | Success                      | Result                                                                                                         |
| ---------------------- | ---------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| WebSocket connections  | 24 concurrent authenticated sockets                  | 24/24                        | connect p50 42.5 ms, p95 56.3 ms; `/metrics` gauge reported `24`                                               |
| Concurrent matchmaking | 8 members join at once                               | 8/8 joins, 4/4 pairs matched | all matched in 76.9 ms; join ack p50 49.5 ms, p95 76.0 ms                                                      |
| Direct messages        | 60 sequential sends, friend conversation             | 60/60 delivered              | 123.7 msg/s; ack/delivery p50 7.3 ms, p95 11.6 ms                                                              |
| Room membership + chat | 5 concurrent joins, 40 room messages                 | 5/5 joins, 40/40 delivered   | join p50 31.4 ms; 184.2 msg/s; send ack p50 5.1 ms, p95 7.0 ms                                                 |
| Call signaling         | invite, accept, offer, answer, 20 ICE relays, hangup | 20/20 ICE                    | invite→incoming 10.1 ms; accept 5.9 ms; offer 2.6 ms; answer 2.4 ms; hangup 3.8 ms; ICE p50 1.8 ms, p95 2.1 ms |

No scenario had errors in the recorded run.

## Limits and bottlenecks observed

- **Argon2id** controls login throughput (~100 logins/s in-process); plan auth capacity
  separately from read capacity. Per-account backoff and Redis-backed rate limits protect this
  path in production.
- **Single-process CPU** shared between generator and server limits absolute numbers; more
  clients would saturate one core. Re-run the harness against the production Compose topology
  with Redis and a separate Postgres before sizing horizontally.
- **Shared state**: matchmaking and browser-room state in one process; Redis/Socket.IO adapter
  wiring exists but was not benchmarked here. Multi-replica behavior (sticky sessions, bus
  delivery, sweeper leadership) is unverified under load.
- **Media is not load-tested**: TURN and SFU bandwidth depend on external services and
  networks. Budget from bandwidth formulas in [COST_MODEL.md](COST_MODEL.md); test TURN relay
  manually on mobile networks.
- **Database growth**: message/session/audit tables grow with use; run `npm run db:cleanup`
  daily. Initial schema has indexes for sessions, messages, memberships, invitations,
  notifications, matchmaking queue, login backoff, audit logs and circle posts (checked in
  `database.test.ts`); query performance on large data is not yet measured.
- **No k6/artillery** was used; the Node harness is committed and repeatable. k6 was not
  available in the sandbox and is not required to reproduce the numbers.

## How to reproduce

```bash
npm run load:smoke -- --out docs/PHASE10_LOAD_REPORT.json
```

The script boots an embedded PostgreSQL, migrates and seeds it, start the real API on an
ephemeral port, runs all seven scenarios, prints the JSON report and writes the file. It
requires no Docker, Redis or external services and leaves no data behind.
