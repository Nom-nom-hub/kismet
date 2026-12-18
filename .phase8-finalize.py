from pathlib import Path

p = Path('PROJECT_STATUS.md')
t = p.read_text()

new_title = 'Last updated: 2026-12-18 · Version 0.8.0 · **Phase 8 — Admin console: implemented, pushed to main, CI green, screenshots captured**'
old_title = 'Last updated: 2026-12-18 · Version 0.8.0 · **Phase 8 — Admin console: implemented locally; push, CI and screenshots pending at the time of writing**'
dup_title = '# Kismet — Project Status\n\n# Kismet — Project Status\n\nLegend:'
if old_title in t:
    t = t.replace(old_title, new_title, 1)
elif dup_title in t:
    t = t.replace(dup_title, f'# Kismet — Project Status\n\n{new_title}\n\nLegend:', 1)
else:
    raise SystemExit('title block not found')

old_snap = """## Phase 8 verification snapshot (2026-12-18)

- Local sandbox checks run and passed: `npm run format`, `npm run format:check`,
  `npm run lint` (0 errors), `npm run typecheck`, `npm run test` (all workspaces), `npm run build`.
  The admin Vite dev server was checked to serve `/admin/` and deep SPA paths.
- Pending at the time of writing: push of the Phase 8 tree to `main`, GitHub Actions CI
  (format/lint/typecheck/test/build + Playwright including the new admin flow), and the
  Phase 8 screenshot capture workflow. This snapshot is updated after those complete.
- Not run here: Chromium/Playwright locally (no local Chromium), real LiveKit room end on
  admin room close (no LiveKit server), real SMTP/age provider (unchanged from Phase 7),
  Docker Compose/TURN/multi-replica limits still apply."""
new_snap = """## Phase 8 verification snapshot (2026-12-18)

- Local sandbox checks run and passed: `npm run format`, `npm run format:check`,
  `npm run lint` (0 errors), `npm run typecheck`, `npm run test` (all workspaces), `npm run build`.
  The admin Vite dev server was checked to serve `/admin/` and deep SPA paths.
- Pushed to `main`: Phase 8 code tree at `386cf5f5fd91352948b3e9c50bcd9c7c28f83917`
  (`feat: Phase 8 admin console`), followed by screenshot/e2e fixes and screenshots.
- GitHub Actions CI run `50292040595` on `088bb979f66210e31c9d575aec6bb9358c0c4afa` passed both
  jobs: format/lint/typecheck/test/build (298 tests) and Playwright e2e (12 tests, including
  `e2e/admin-flow.spec.ts`). The final docs/cleanup commit is checked by CI on `main`.
- Screenshots: GitHub Actions run `50291561990` (`Phase 8 screenshots`) captured 16 PNGs
  (1440×900 laptop screens plus 1920×1080 wide overview and case detail) and committed them
  with `docs/screenshots/phase-8/README.md` at `bb40e02389b435ade3442951540957b00ef27d18`.
- Temporary sync/screenshot/debug workflows and helper scripts were removed after use;
  `ci.yml` is the only workflow kept on `main`.
- Not run here: Chromium/Playwright locally (no local Chromium; run on CI), real LiveKit room
  end on admin room close (no LiveKit server), real SMTP/age provider (unchanged from Phase 7),
  Docker Compose/TURN/multi-replica limits still apply."""
if old_snap not in t:
    raise SystemExit('snapshot block not found')
t = t.replace(old_snap, new_snap, 1)

old_app = '**State**: **Implemented; unit tests pass; browser flow and\n  screenshots pending CI**.'
new_app = '**State**: **Implemented; unit tests and CI browser flow pass;\n  screenshots captured**.'
if old_app not in t:
    raise SystemExit('admin app state not found')
t = t.replace(old_app, new_app, 1)

old_tools = '**State**: **Implemented; local unit/integration tests pass;\n  Playwright and screenshots pending CI**.'
new_tools = '**State**: **Implemented; unit/integration tests and CI Playwright pass;\n  screenshots captured**.'
if old_tools not in t:
    raise SystemExit('tools state not found')
t = t.replace(old_tools, new_tools, 1)

p.write_text(t)
print('updated PROJECT_STATUS.md')
