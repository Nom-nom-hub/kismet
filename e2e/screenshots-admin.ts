import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createDatabasePool } from '@kismet/database';
import { ROOT, startStack, stopStack } from './stack.js';

/**
 * Captures the Phase 8 admin console screens from the running local stack
 * (embedded PostgreSQL, API on :4000, admin Vite server on :3001 under /admin/).
 *
 * - Laptop viewport: 1440 x 900 for every screen.
 * - Wide desktop viewport: 1920 x 1080 for key screens.
 *
 * Run with `npm run screenshots:admin` (needs a Chromium that Playwright can launch).
 */
const OUT_DIR = join(ROOT, 'docs/screenshots/phase-8');
const ADMIN_URL = 'http://localhost:3001/admin/';
const DEMO_PASSWORD = 'kismet-demo-password';
const ADMIN_EMAIL = 'admin@kismet.local';
const MODERATOR_EMAIL = 'moderator@kismet.local';
const NOAH_ID = '00000000-0000-4000-8000-000000000002';
const KAI_ID = '00000000-0000-4000-8000-000000000003';
const MODERATOR_ID = '00000000-0000-4000-8000-000000000004';
const SEED_ROOM_ID = '20000000-0000-4000-8000-000000000001';
const SEED_EVENT_ID = '30000000-0000-4000-8000-000000000001';

const CASE_ID = randomUUID();
const REPORT_ID = randomUUID();
const RESTRICT_ACTION_ID = randomUUID();
const NOTE_ACTION_ID = randomUUID();
const RESTRICTION_ID = randomUUID();
const APPEAL_ID = randomUUID();
const CASE_SUMMARY = 'Repeated promotional links posted in several rooms.';
const RESTRICTION_REASON = 'Messaging and discovery limited while promotional posts are reviewed.';

async function seedDemoState(dbUrl: string): Promise<void> {
  const pool = createDatabasePool({ connectionString: dbUrl, max: 2 });
  try {
    await pool.query(
      `insert into moderation_cases (id, subject_user_id, status, priority, summary, opened_at, updated_at)
       values ($1, $2, 'actioned', 'high', $3, now() - interval '5 hours', now() - interval '2 hours')`,
      [CASE_ID, KAI_ID, CASE_SUMMARY],
    );
    await pool.query(
      `insert into reports
         (id, reporter_id, reported_user_id, category, description, priority, context_type, context_id, case_id, status, created_at, resolved_at)
       values ($1, $2, $3, 'spam', $4, 'high', 'profile', $3, $5, 'resolved', now() - interval '5 hours', now() - interval '2 hours')`,
      [
        REPORT_ID,
        NOAH_ID,
        KAI_ID,
        'Posted the same promotional link in several rooms after being asked to stop.',
        CASE_ID,
      ],
    );
    await pool.query(
      `insert into moderation_actions
         (id, case_id, moderator_id, target_user_id, action_type, reason, notes, metadata, created_at)
       values ($1, $2, $3, $4, 'restrict', $5, $6, $7::jsonb, now() - interval '3 hours')`,
      [
        RESTRICT_ACTION_ID,
        CASE_ID,
        MODERATOR_ID,
        KAI_ID,
        RESTRICTION_REASON,
        'Member was reminded of the room rules before the limit was applied.',
        JSON.stringify({
          restrictionType: 'feature_restriction',
          scopes: ['messaging', 'discovery'],
        }),
      ],
    );
    await pool.query(
      `insert into moderation_actions
         (id, case_id, moderator_id, target_user_id, action_type, reason, notes, created_at)
       values ($1, $2, $3, $4, 'note', 'Case note', $5, now() - interval '4 hours')`,
      [
        NOTE_ACTION_ID,
        CASE_ID,
        MODERATOR_ID,
        KAI_ID,
        'Confirmed the same link appeared in three rooms. No threats or harassment involved.',
      ],
    );
    await pool.query(
      `insert into account_restrictions
         (id, user_id, type, scopes, reason, issued_by_id, moderation_action_id, starts_at, expires_at, created_at)
       values ($1, $2, 'feature_restriction', array['messaging', 'discovery'], $3, $4, $5, now() - interval '3 hours', now() + interval '7 days', now() - interval '3 hours')`,
      [RESTRICTION_ID, KAI_ID, RESTRICTION_REASON, MODERATOR_ID, RESTRICT_ACTION_ID],
    );
    await pool.query(
      `insert into appeals (id, user_id, restriction_id, case_id, status, reason, created_at)
       values ($1, $2, $3, $4, 'submitted', $5, now() - interval '90 minutes')`,
      [
        APPEAL_ID,
        KAI_ID,
        RESTRICTION_ID,
        CASE_ID,
        'I only shared one link in my own room. Please review this restriction.',
      ],
    );
    await pool.query(
      `insert into audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata, created_at)
       values
         ($1::uuid, 'moderator', 'moderation.case_assigned', 'moderation_case', $2::uuid, jsonb_build_object('assignedModeratorId', ($1::uuid)::text, 'targetUserId', ($3::uuid)::text), now() - interval '4 hours 30 minutes'),
         ($1::uuid, 'moderator', 'moderation.note_added', 'moderation_case', $2::uuid, jsonb_build_object('noteId', ($4::uuid)::text, 'targetUserId', ($3::uuid)::text), now() - interval '4 hours'),
         ($1::uuid, 'moderator', 'moderation.enforce', 'moderation_case', $2::uuid, jsonb_build_object('actionId', ($5::uuid)::text, 'restrictionId', ($6::uuid)::text, 'targetUserId', ($3::uuid)::text, 'type', 'feature_restriction'), now() - interval '3 hours'),
         ($1::uuid, 'moderator', 'restriction.create', 'account_restriction', $6::uuid, jsonb_build_object('userId', ($3::uuid)::text, 'type', 'feature_restriction', 'scopes', jsonb_build_array('messaging', 'discovery')), now() - interval '3 hours'),
         ($3::uuid, 'member', 'appeal.submit', 'appeal', $7::uuid, jsonb_build_object('restrictionId', ($6::uuid)::text, 'caseId', ($2::uuid)::text), now() - interval '90 minutes')`,
      [
        MODERATOR_ID,
        CASE_ID,
        KAI_ID,
        NOTE_ACTION_ID,
        RESTRICT_ACTION_ID,
        RESTRICTION_ID,
        APPEAL_ID,
      ],
    );
  } finally {
    await pool.end();
  }
}

async function newContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  return browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'en-US',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
}

function watch(page: Page): void {
  page.on('pageerror', (error) => console.warn('[pageerror]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.warn('[console]', message.text().slice(0, 300));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) console.warn('[http]', response.status(), response.url());
  });
}

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT_DIR, `${name}.png`), fullPage: true });
  console.info(`[screenshots:admin] ${name}.png`);
}

async function login(page: Page, email: string): Promise<void> {
  await page.goto(ADMIN_URL);
  await page.getByLabel(/Work email/).fill(email);
  await page.getByLabel(/Password/).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: /Welcome back/ }).waitFor();
}

async function captureLaptopScreens(context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  watch(page);

  await page.goto(ADMIN_URL);
  await page.getByRole('heading', { name: 'Sign in to the admin console' }).waitFor();
  await shot(page, 'login-laptop');

  await login(page, ADMIN_EMAIL);
  await page.getByText('Active sessions').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, 'overview-admin-laptop');

  await page.goto(`${ADMIN_URL}cases`);
  await page.getByRole('heading', { name: 'Case queue' }).waitFor();
  await page.locator('table').waitFor();
  await shot(page, 'cases-queue-laptop');

  await page.goto(`${ADMIN_URL}cases/${CASE_ID}`);
  await page.getByRole('heading', { name: CASE_SUMMARY }).waitFor();
  await page.getByText('Confirmed the same link appeared in three rooms').waitFor();
  await shot(page, 'case-detail-laptop');

  await page.goto(`${ADMIN_URL}appeals`);
  await page.getByRole('heading', { name: 'Appeals workspace' }).waitFor();
  await page.getByRole('button', { name: /@kai/ }).click();
  await page.getByText('Decide this appeal').waitFor();
  await page.getByText('Original restriction').waitFor();
  await shot(page, 'appeal-detail-laptop');

  await page.goto(`${ADMIN_URL}users`);
  await page.getByRole('heading', { name: 'Users', exact: true }).waitFor();
  await page.locator('table').waitFor();
  await shot(page, 'users-list-laptop');

  await page.goto(`${ADMIN_URL}users/${KAI_ID}`);
  await page.getByRole('heading', { name: 'Kai Sato' }).waitFor();
  await page.getByText('Restrictions (1)').waitFor();
  await shot(page, 'user-detail-laptop');

  await page.goto(`${ADMIN_URL}rooms`);
  await page.getByRole('heading', { name: 'Rooms', exact: true }).waitFor();
  await page.locator('table').waitFor();
  await shot(page, 'rooms-list-laptop');

  await page.goto(`${ADMIN_URL}rooms/${SEED_ROOM_ID}`);
  await page.getByRole('heading', { name: 'Sunday Film Club' }).waitFor();
  await shot(page, 'room-detail-laptop');

  await page.goto(`${ADMIN_URL}events`);
  await page.getByRole('heading', { name: 'Events', exact: true }).waitFor();
  await page.locator('table').waitFor();
  await shot(page, 'events-list-laptop');

  await page.goto(`${ADMIN_URL}events/${SEED_EVENT_ID}`);
  await page.getByText('Event details').waitFor();
  await shot(page, 'event-detail-laptop');

  await page.goto(`${ADMIN_URL}audit`);
  await page.getByRole('heading', { name: 'Audit log' }).waitFor();
  await page.locator('table').waitFor();
  await shot(page, 'audit-log-laptop');

  await page.close();

  // Moderator-only views: operational overview without metrics and the role-denied screen.
  await context.clearCookies();
  const moderatorPage = await context.newPage();
  watch(moderatorPage);
  await login(moderatorPage, MODERATOR_EMAIL);
  await moderatorPage.getByText('Priority queue').waitFor();
  await moderatorPage.waitForLoadState('networkidle');
  await shot(moderatorPage, 'overview-moderator-laptop');

  await moderatorPage.goto(`${ADMIN_URL}metrics`);
  await moderatorPage
    .getByRole('heading', { name: 'You do not have access to this screen' })
    .waitFor();
  await shot(moderatorPage, 'role-denied-metrics-laptop');
  await moderatorPage.close();
}

async function captureWideScreens(context: BrowserContext): Promise<void> {
  const page = await context.newPage();
  watch(page);
  await login(page, ADMIN_EMAIL);
  await page.getByText('Active sessions').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, 'overview-admin-wide');

  await page.goto(`${ADMIN_URL}cases/${CASE_ID}`);
  await page.getByRole('heading', { name: CASE_SUMMARY }).waitFor();
  await page.getByText('Confirmed the same link appeared in three rooms').waitFor();
  await shot(page, 'case-detail-wide');
  await page.close();
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const stack = await startStack();
  await seedDemoState(stack.embedded.connectionString);
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const laptop = await newContext(browser, { width: 1440, height: 900 });
    await captureLaptopScreens(laptop);
    await laptop.close();

    const wide = await newContext(browser, { width: 1920, height: 1080 });
    await captureWideScreens(wide);
    await wide.close();
  } finally {
    if (browser) await browser.close();
    await stopStack(stack);
  }
}

main().catch((error: unknown) => {
  console.error('[screenshots:admin] Failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
