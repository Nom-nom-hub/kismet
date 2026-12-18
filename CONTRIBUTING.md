# Contributing to Kismet

Thanks for helping build Kismet. Read [AGENTS.md](AGENTS.md) first — it covers conventions in
detail. This file is the short version of the workflow.

## Set up

```bash
git clone https://github.com/Nom-nom-hub/kismet.git
cd kismet
npm install
cp .env.example .env
# start PostgreSQL + Redis (Docker or your own), then:
npm run db:migrate && npm run db:seed
npm run dev
```

Requirements: Node.js 22+ (tested on 24), npm 10+, optional Docker for the full stack.

## Before you open a pull request

```bash
npm run format        # writes Prettier formatting
npm run lint
npm run typecheck
npm run test
npm run build
```

All five must pass. `npm run check` runs format:check, lint, typecheck, test and build in one
go. Do not suppress errors or disable lint rules to make a check pass — fix the cause.

## Branching and commits

- Branch from `main`: `feat/<area>-<short>`, `fix/<area>-<short>`, `docs/<short>`.
- Keep commits focused; explain **why** in the body when it is not obvious.
- Conventional prefixes are encouraged: `feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`.
- Do not commit secrets, real `.env` files, build output (`dist/`) or `node_modules/`.

## What a good change includes

1. **Tests** that prove the behaviour (unit for pure logic, component tests for UI, integration
   with embedded PostgreSQL / `app.inject()` for API and data rules, real browser contexts for
   WebRTC/media once Phase 3 starts).
2. **Validation and authorization** for every new input and route. Server-side checks only.
3. **UI states**: loading, empty, error, and keyboard/focus behaviour. Show new components on
   the `/styleguide` page.
4. **Docs**: update `PROJECT_STATUS.md` and `CHANGELOG.md`; update `API.md`,
   `WEBSOCKET_EVENTS.md`, `WEBRTC.md`, `DATABASE.md` when contracts or schema change; add an
   ADR in `docs/adr/` for significant decisions.
5. **Honest status**: mark what you tested and what you did not. "Implemented but not run" is
   acceptable; "done" without verification is not.

## Migrations

- Schema changes go in `packages/database/src/schema/`, then `npm run db:generate -- --name=…`.
- Review the generated SQL. Never edit a migration that has been released; add a new one.
- Add indexes for new FK lookups and queue/feed orderings; put invariants in the DB with
  constraints where practical.

## Design and brand

- Use tokens and components from `@kismet/ui`. No raw hex colours in app code.
- Copy follows the Kismet voice: warm, direct, honest, no hype or dark patterns.
- Original work only: do not copy competitor branding, assets, code or protected UI.
- Respect `prefers-reduced-motion` and keep keyboard access and visible focus.

## Reporting security issues

Do not open public issues for vulnerabilities. Report privately to the maintainer; see
[SECURITY.md](SECURITY.md).

## Code of conduct

Be decent. Harassment, discrimination and personal attacks are not welcome in any Kismet
space, including the repository.
