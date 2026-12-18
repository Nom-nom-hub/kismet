# Phase 8 — Admin console screenshots

Captured from the real local stack (embedded PostgreSQL migrated and seeded, API on
`:4000`, admin Vite app on `http://localhost:3001/admin/`) by `npm run screenshots:admin`
(`e2e/screenshots-admin.ts`) in GitHub Actions with Chromium.

The script seeds one high-priority case for Kai with evidence, a note, a moderation action, an
active feature restriction and a submitted appeal, plus matching audit entries, so the queue,
detail and audit screens show real records. The seeded "Demo case: possible spam in a direct
message." and demo room/event are also visible.

All screenshots are full-page PNGs at 1440×900 (laptop) unless the filename ends in `-wide`,
which is 1920×1080 (wide desktop). The local stack has no real LiveKit, TURN, SMTP or age
provider, and the metrics screen shows those limits honestly.

## Files

| File                             | Screen                                                                   |
| -------------------------------- | ------------------------------------------------------------------------ |
| `login-laptop.png`               | Staff sign-in screen (separate admin app)                                |
| `overview-admin-laptop.png`      | Admin overview: live metrics from the database and service health checks |
| `overview-admin-wide.png`        | Admin overview at 1920×1080                                              |
| `overview-moderator-laptop.png`  | Moderator overview: case/appeal queues without admin-only metrics        |
| `role-denied-metrics-laptop.png` | Role-denied screen when a moderator opens metrics                        |
| `cases-queue-laptop.png`         | Case queue with status/priority/category/assigned filters                |
| `case-detail-laptop.png`         | Case detail: evidence, notes, history, restrictions, workflow            |
| `case-detail-wide.png`           | Case detail at 1920×1080                                                 |
| `appeal-detail-laptop.png`       | Appeals workspace: member statement, original restriction/case, decision |
| `users-list-laptop.png`          | User search and list with role, status, restrictions and open cases      |
| `user-detail-laptop.png`         | User detail: profile, account, restriction history, cases, audit history |
| `rooms-list-laptop.png`          | Room oversight list                                                      |
| `room-detail-laptop.png`         | Room detail with members and admin-only close action                     |
| `events-list-laptop.png`         | Event oversight list                                                     |
| `event-detail-laptop.png`        | Event detail with RSVPs and admin-only cancel action                     |
| `audit-log-laptop.png`           | Read-only audit log viewer with actor/target/action/date filters         |
