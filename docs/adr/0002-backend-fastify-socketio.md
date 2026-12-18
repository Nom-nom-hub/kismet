# ADR-0002: Fastify 5 + Socket.IO 4 for the API and realtime gateway

- Status: Accepted
- Date: 2026-12-18
- Phase: 1

## Context

The API must serve REST endpoints, WebRTC signaling and realtime social features (presence,
matchmaking, messages, rooms), with strong validation, structured logging and low overhead.
The directive allows Fastify or NestJS and requires Socket.IO. The API must run locally with no
paid services and scale to multiple replicas later.

## Decision

- **Fastify 5** with first-party plugins: `@fastify/cors`, `@fastify/helmet`,
  `@fastify/rate-limit`, `@fastify/sensible` is not needed. Config, validation and domain logic
  live in packages; Fastify only wires transport.
- **Socket.IO 4** attached to the same HTTP server at `/socket.io`. Phase 1 attaches the
  transport only (no client events) so it can be verified without exposing unauthenticated
  commands.
- One app factory `buildApp(deps)` used by both `server.ts` and tests (`app.inject()`), so
  tests never open a port.
- Uniform error envelope and request ids produced by a central error handler; validation done
  with Zod schemas from `@kismet/validation` in route handlers (`parseOrThrow`) rather than
  Fastify JSON-schema generics, so the client, API and database share one schema source.
- Logging with pino (Fastify's built-in) and a shared redaction list from `@kismet/security`.
- Production bundle with tsup (`server.js` + `migrate-cli.js`).
- Multi-replica realtime will use the Redis adapter (`@socket.io/redis-adapter`) in Phase 3/10.

## Alternatives considered

- **NestJS**: heavy DI/decorator framework; adds structure we do not need for one API and
  slows startup/tests. Fastify plugins plus small modules are enough.
- **Express**: slower, weaker built-in schema/validation story, more hand-wired middleware.
- **ws instead of Socket.IO**: fewer features (auto-reconnect, rooms, fallbacks, acknowledgements,
  adapter ecosystem) that the product needs directly.

## Consequences

- Small, fast bootstrap; tests run against the real HTTP stack in milliseconds.
- Realtime and HTTP share auth (Phase 2 cookie), CORS and config.
- Custom validation layer means OpenAPI docs would be generated from Zod in a later phase if
  needed; the contract is documented in `API.md` for now.
- Socket.IO handshake is unauthenticated in Phase 1 by design; Phase 3 must add handshake auth
  before any client event is registered (tracked in `SECURITY.md`).
