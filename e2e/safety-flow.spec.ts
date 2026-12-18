import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createDatabasePool } from '@kismet/database';

/**
 * Two-browser safety flow: report a member, block another member and see them disappear from
 * discovery, then a restricted member reads the restriction notice and submits an appeal.
 * A restriction fixture is inserted into the throwaway test database because the
 * moderator UI arrives in Phase 8. The fixture and block are removed at the end so later
 * browser specs see the seeded relationships unchanged.
 */
const DEMO_PASSWORD = 'kismet-demo-password';
const MIRA_ID = '00000000-0000-4000-8000-000000000001';
const KAI_ID = '00000000-0000-4000-8000-000000000003';

async function logIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(onboarding)?$/);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.waitForLoadState('networkidle');
    if (new URL(page.url()).pathname === '/onboarding') {
      await page.getByRole('button', { name: 'Finish setup' }).click();
      await page.waitForURL(/\/u\//);
    }
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    if (new URL(page.url()).pathname !== '/onboarding') break;
  }
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}

async function openContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: 'http://localhost:3000' });
}

async function withDb<T>(
  fn: (query: (sql: string, params?: unknown[]) => Promise<unknown>) => Promise<T>,
): Promise<T> {
  const url = readFileSync(join(process.cwd(), 'test-results/e2e-db-url.txt'), 'utf8').trim();
  const pool = createDatabasePool({ connectionString: url, max: 2 });
  try {
    return await fn((sql, params) => pool.query(sql, params));
  } finally {
    await pool.end();
  }
}

async function cleanUp(): Promise<void> {
  await withDb(async (query) => {
    await query('delete from blocks where blocker_id = $1', [MIRA_ID]);
    await query('delete from account_restrictions where user_id = $1', [KAI_ID]);
  });
}

test('report, block, discovery exclusion and appeal from the safety centre', async ({
  browser,
}) => {
  const miraContext = await openContext(browser);
  const kaiContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const kai = await kaiContext.newPage();

  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(kai, 'kai@kismet.local');

    // Report a member from their profile.
    await mira.goto('/u/kai');
    await expect(mira.getByRole('heading', { name: 'Kai Sato' })).toBeVisible();
    await mira.getByRole('button', { name: 'Report' }).click();
    await expect(mira.getByTestId('report-dialog')).toBeVisible();
    await mira.getByTestId('report-category').selectOption('harassment');
    await mira
      .getByTestId('report-note')
      .fill('Repeated hostile messages after I asked them to stop.');
    await mira.getByTestId('report-submit').click();
    await expect(mira.getByText('Report submitted')).toBeVisible();

    await mira.goto('/settings/safety');
    await expect(mira.getByTestId('safety-centre')).toBeVisible();
    await expect(mira.getByTestId('safety-report-item').first()).toContainText('harassment');

    // Block another member from their profile; they disappear from discovery.
    await mira.goto('/u/noah');
    await expect(mira.getByRole('heading', { name: 'Noah Kim' })).toBeVisible();
    await mira.getByRole('button', { name: 'Block' }).click();
    await expect(mira.getByRole('button', { name: 'Unblock' })).toBeVisible();
    await mira.goto('/discover');
    await mira.getByTestId('discover-search').fill('noah');
    await mira.waitForLoadState('networkidle');
    await expect(mira.getByTestId('discover-card-noah')).toHaveCount(0);

    await mira.goto('/settings/safety');
    await expect(mira.getByTestId('safety-blocked')).toBeVisible();
    await expect(mira.getByTestId('blocked-noah')).toBeVisible();

    // Seed a feature restriction for Kai (moderator tools arrive in Phase 8).
    await withDb(async (query) => {
      await query('delete from account_restrictions where user_id = $1', [KAI_ID]);
      await query(
        `insert into account_restrictions (user_id, type, scopes, reason, expires_at)
         values ($1, 'feature_restriction', array['messaging', 'discovery'], $2, now() + interval '1 day')`,
        [KAI_ID, 'Repeated promotional posts while the case is reviewed.'],
      );
    });

    // Kai sees the restriction banner and notice, then submits an appeal.
    await kai.reload();
    await expect(kai.getByTestId('restriction-banner')).toBeVisible();
    await kai.goto('/settings/safety');
    await expect(kai.getByTestId('safety-restrictions')).toBeVisible();
    await expect(kai.getByTestId('safety-restriction-item')).toContainText(
      'Repeated promotional posts',
    );
    await kai.getByTestId('appeal-reason').fill('I did not post promotions. Please review this.');
    await kai.getByTestId('appeal-submit').click();
    await expect(kai.getByTestId('appeal-submitted')).toBeVisible();
    await expect(kai.getByTestId('safety-appeals')).toContainText('awaiting review');

    // Discovery is limited for the restricted member.
    await kai.goto('/discover');
    await kai.waitForLoadState('networkidle');
    await expect(kai.getByTestId('discover-people')).toHaveCount(0);
  } finally {
    await cleanUp();
    await miraContext.close();
    await kaiContext.close();
  }
});
