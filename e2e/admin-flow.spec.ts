import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createDatabasePool } from '@kismet/database';

/**
 * Admin console flow: a member is denied at the staff sign-in, a moderator signs in, works a
 * case from the queue (assign, note, apply a restriction, close), overturns an appeal with the
 * original case and restriction visible, sees a role-denied metrics screen, and the audit log
 * records the actions. Fixtures live in the throwaway e2e database and are cleaned up afterwards.
 */
const DEMO_PASSWORD = 'kismet-demo-password';
const NOAH_ID = '00000000-0000-4000-8000-000000000002';
const KAI_ID = '00000000-0000-4000-8000-000000000003';
const MODERATOR_ID = '00000000-0000-4000-8000-000000000004';
const SEED_CASE_ID = '70000000-0000-4000-8000-000000000001';
const SEED_REPORT_ID = '60000000-0000-4000-8000-000000000001';
const SEED_CASE_SUMMARY = 'Demo case: possible spam in a direct message.';
const SEED_CASE_RESTRICTION_REASON = 'Temporary messaging limit while the demo case is reviewed.';
const SEED_CASE_RESOLUTION = 'Warning and temporary messaging limit issued.';
const SEED_CASE_NOTE = 'Reviewed the message evidence during the admin flow test.';
const APPEAL_CASE_ID = randomUUID();
const APPEAL_REPORT_ID = randomUUID();
const APPEAL_RESTRICTION_ID = randomUUID();
const APPEAL_ID = randomUUID();
const APPEAL_CASE_SUMMARY = 'Admin flow appeal case: repeated promotional posts.';
const APPEAL_RESTRICTION_REASON = 'Messaging limited while promotional posts are reviewed.';
const APPEAL_REASON = 'I believe this restriction was applied by mistake.';

interface DbResult {
  rows: Array<Record<string, unknown>>;
}

type DbQuery = (sql: string, params?: unknown[]) => Promise<DbResult>;

async function withDb<T>(fn: (query: DbQuery) => Promise<T>): Promise<T> {
  const url = readFileSync(join(process.cwd(), 'test-results/e2e-db-url.txt'), 'utf8').trim();
  const pool = createDatabasePool({ connectionString: url, max: 2 });
  try {
    return await fn(async (sql, params) => (await pool.query(sql, params)) as DbResult);
  } finally {
    await pool.end();
  }
}

async function seedAppealFixture(): Promise<void> {
  await withDb(async (query) => {
    await query(
      `insert into moderation_cases (id, subject_user_id, status, priority, summary, opened_at)
       values ($1, $2, 'actioned', 'high', $3, now() - interval '3 hours')`,
      [APPEAL_CASE_ID, KAI_ID, APPEAL_CASE_SUMMARY],
    );
    await query(
      `insert into reports
         (id, reporter_id, reported_user_id, category, description, priority, context_type, context_id, case_id, status)
       values ($1, $2, $3, 'spam', $4, 'high', 'profile', $3, $5, 'resolved')`,
      [
        APPEAL_REPORT_ID,
        NOAH_ID,
        KAI_ID,
        'Posted the same promotional link in several rooms after being asked to stop.',
        APPEAL_CASE_ID,
      ],
    );
    await query(
      `insert into account_restrictions
         (id, user_id, type, scopes, reason, issued_by_id, starts_at, expires_at)
       values ($1, $2, 'feature_restriction', array['messaging', 'discovery'], $3, $4, now() - interval '2 hours', now() + interval '7 days')`,
      [APPEAL_RESTRICTION_ID, KAI_ID, APPEAL_RESTRICTION_REASON, MODERATOR_ID],
    );
    await query(
      `insert into appeals (id, user_id, restriction_id, case_id, status, reason, created_at)
       values ($1, $2, $3, $4, 'submitted', $5, now() - interval '1 hour')`,
      [APPEAL_ID, KAI_ID, APPEAL_RESTRICTION_ID, APPEAL_CASE_ID, APPEAL_REASON],
    );
  });
}

async function cleanUp(): Promise<void> {
  await withDb(async (query) => {
    await query('delete from appeals where id = $1', [APPEAL_ID]);
    await query('delete from account_restrictions where id = $1', [APPEAL_RESTRICTION_ID]);
    await query('delete from account_restrictions where user_id = $1 and reason = $2', [
      KAI_ID,
      APPEAL_RESTRICTION_REASON,
    ]);
    await query('delete from reports where id = $1', [APPEAL_REPORT_ID]);
    await query('delete from moderation_cases where id = $1', [APPEAL_CASE_ID]);
    // Restore the seeded case that the flow worked through the UI.
    await query('delete from account_restrictions where user_id = $1 and reason = $2', [
      NOAH_ID,
      SEED_CASE_RESTRICTION_REASON,
    ]);
    await query('delete from moderation_actions where case_id = $1', [SEED_CASE_ID]);
    await query(
      `update moderation_cases
       set status = 'open', assigned_moderator_id = null, resolution = null, closed_at = null, updated_at = now()
       where id = $1`,
      [SEED_CASE_ID],
    );
    await query(
      `update reports set status = 'open', resolved_at = null, updated_at = now() where id = $1`,
      [SEED_REPORT_ID],
    );
  });
}

async function loginAdmin(page: Page, email: string, password: string): Promise<void> {
  await page.goto('http://localhost:3001/admin/');
  await page.getByLabel(/Work email/).fill(email);
  await page.getByLabel(/Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('member is denied, moderator works a case and overturns an appeal, audit records writes', async ({
  browser,
}) => {
  await seedAppealFixture();
  const context = await browser.newContext({
    baseURL: 'http://localhost:3001',
    viewport: { width: 1440, height: 900 },
  });
  const page = await context.newPage();

  try {
    // A member account cannot sign in to the admin console.
    await loginAdmin(page, 'mira@kismet.local', DEMO_PASSWORD);
    await expect(page.getByRole('alert')).toContainText(/admin console access/i);
    await expect(page.getByRole('heading', { name: 'Sign in to the admin console' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toHaveCount(0);

    // Sign in as a seeded moderator.
    await page.getByLabel(/Work email/).fill('moderator@kismet.local');
    await page.getByLabel(/Password/).fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Welcome back, moderator' })).toBeVisible();

    // Work a case from the queue.
    await page.getByRole('link', { name: 'Cases', exact: true }).first().click();
    await expect(page.getByRole('heading', { name: 'Case queue' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByRole('link', { name: SEED_CASE_SUMMARY }).click();
    await expect(page.getByRole('heading', { name: SEED_CASE_SUMMARY })).toBeVisible();
    await expect(page.getByText('Sent the same link several times in a row.')).toBeVisible();

    await page.getByRole('button', { name: 'Assign to me' }).click();
    await expect(page.getByText('This case is assigned to you.')).toBeVisible();

    await page.getByLabel('Add an internal note').fill(SEED_CASE_NOTE);
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByText(SEED_CASE_NOTE)).toBeVisible();

    await page.getByRole('button', { name: 'Apply restriction' }).click();
    const restrictionDialog = page.getByRole('dialog');
    await expect(
      restrictionDialog.getByRole('heading', { name: 'Apply restriction' }),
    ).toBeVisible();
    await restrictionDialog.getByLabel('Restriction type').selectOption('feature_restriction');
    await restrictionDialog.getByLabel('Messaging').check();
    await restrictionDialog.getByLabel('Reason').fill(SEED_CASE_RESTRICTION_REASON);
    await restrictionDialog.getByRole('button', { name: 'Apply feature restriction' }).click();
    await expect(page.getByText('Restriction applied')).toBeVisible();
    await expect(page.getByText('Actioned', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Close case' }).click();
    const closeDialog = page.getByRole('dialog');
    await expect(closeDialog.getByRole('heading', { name: 'Close this case' })).toBeVisible();
    await closeDialog.getByLabel('Resolution').fill(SEED_CASE_RESOLUTION);
    await closeDialog.getByRole('button', { name: 'Close case' }).click();
    await expect(page.getByText('Case closed')).toBeVisible();
    await expect(page.getByText(`This case is closed: ${SEED_CASE_RESOLUTION}`)).toBeVisible();

    // Overturn an appeal and see the restored state.
    await page.getByRole('link', { name: 'Appeals', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Appeals workspace' })).toBeVisible();
    await page.getByRole('button', { name: /@kai/ }).click();
    await expect(page.getByText(APPEAL_REASON).first()).toBeVisible();
    await expect(page.getByText(APPEAL_CASE_SUMMARY).first()).toBeVisible();
    await expect(page.getByText(APPEAL_RESTRICTION_REASON).first()).toBeVisible();
    await page.getByLabel('Decision reason').fill('The report was mistaken; restoring access.');
    await page.getByRole('button', { name: 'Overturn' }).click();
    await expect(page.getByText('Access restored — restriction lifted')).toBeVisible();
    await expect(page.getByText('The restriction was lifted at')).toBeVisible();
    await expect(page.getByText('Account status:').last()).toContainText('Active');

    const restrictionRow = await withDb(async (query) => {
      const result = await query(
        'select lifted_at, lifted_by_id from account_restrictions where id = $1',
        [APPEAL_RESTRICTION_ID],
      );
      return result.rows[0];
    });
    expect(restrictionRow.lifted_at).not.toBeNull();
    expect(restrictionRow.lifted_by_id).toBe(MODERATOR_ID);

    // Role-denied screen for a moderator.
    await page.goto('http://localhost:3001/admin/metrics');
    await expect(
      page.getByRole('heading', { name: 'You do not have access to this screen' }),
    ).toBeVisible();
    await expect(page.getByText('metrics:read')).toBeVisible();

    // Audit log shows actor/target/action writes from the flow.
    await page.goto('http://localhost:3001/admin/audit');
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    await expect(page.locator('table')).toContainText('appeal.overturn');
    await expect(page.locator('table')).toContainText('moderation.enforce');
    await page.getByLabel('Actor').fill('moderator');
    await page.getByLabel('Action').fill('admin.login');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.locator('table')).toContainText('admin.login');
    await expect(page.locator('table')).not.toContainText('appeal.overturn');
  } finally {
    await context.close();
    await cleanUp();
  }
});
