import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Phase 9 advanced product flow against the local stack: circles (create, join,
 * private feed), interest discovery, prompt preferences and the daily prompt,
 * community activity favorites and language exchange, reputation feedback, mutual
 * interest signals on profiles, and the opt-in advanced matching preference.
 */
const DEMO_PASSWORD = 'kismet-demo-password';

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
  await expect(page.getByTestId('home-start-matching')).toBeVisible();
}

async function openContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: 'http://localhost:3000' });
}

test('circles, interests, prompts, activities, reputation and advanced matching', async ({
  browser,
}) => {
  const miraContext = await openContext(browser);
  const kaiContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const kai = await kaiContext.newPage();
  await logIn(mira, 'mira@kismet.local');
  await logIn(kai, 'kai@kismet.local');

  // Mira creates an open circle; Kai finds it, joins and posts in the private feed.
  await mira.goto('/circles');
  await expect(mira.getByRole('heading', { name: 'Circles', exact: true })).toBeVisible();
  await mira.getByTestId('circle-create-toggle').click();
  await mira.locator('#circle-name').fill('Weekend Creators');
  await mira.locator('#circle-description').fill('A small circle for weekend projects.');
  await mira.locator('#circle-policy').selectOption('open');
  await mira.locator('#circle-max').fill('4');
  await mira.locator('#circle-tags').fill('film, art');
  await mira.getByTestId('circle-create-submit').click();
  await expect(mira).toHaveURL(/\/circles\/[0-9a-f-]+$/);
  const circleUrl = mira.url();
  await expect(mira.getByTestId('circle-detail')).toBeVisible();
  await expect(mira.getByRole('heading', { name: 'Weekend Creators' })).toBeVisible();

  await kai.goto('/circles');
  await expect(kai.getByTestId('circle-card-weekend-creators')).toBeVisible();
  await kai.getByTestId('circle-card-weekend-creators').click();
  await expect(kai).toHaveURL(/\/circles\/[0-9a-f-]+$/);
  await kai.getByTestId('circle-join').click();
  await expect(kai.getByTestId('circle-leave')).toBeVisible();
  await expect(kai.getByTestId('circle-post-input')).toBeVisible();
  await kai.getByTestId('circle-post-input').fill('Hello from Kai in the circle.');
  await kai.getByTestId('circle-post-submit').click();
  await expect(kai.getByTestId('circle-post').first()).toContainText(
    'Hello from Kai in the circle.',
  );

  // Mira sees the member's post in the same circle feed.
  await mira.goto(circleUrl);
  await expect(mira.getByTestId('circle-post').first()).toContainText(
    'Hello from Kai in the circle.',
  );

  // Interest discovery: browse by interest and see suggested people and rooms.
  await mira.goto('/interests');
  await expect(mira.getByRole('heading', { name: 'Browse by interest' })).toBeVisible();
  await expect(mira.getByTestId('interest-person-noah')).toBeVisible();
  await mira.getByTestId('interest-film').click();
  await expect(mira.getByTestId('interest-detail')).toBeVisible();
  await expect(mira.getByTestId('interest-detail')).toContainText('Film');

  // Mutual-interest signal on a public profile.
  await mira.goto('/u/noah');
  await expect(mira.getByTestId('shared-interests')).toBeVisible();
  await expect(mira.getByTestId('shared-interests')).toContainText('Film');

  // Prompts: daily prompt, decks and opt-in preferences.
  await mira.goto('/prompts');
  await expect(mira.getByTestId('daily-prompt-card')).toBeVisible();
  await expect(mira.getByTestId('prompt-deck-call-icebreakers')).toBeVisible();
  await mira.getByTestId('conversation-enabled').check();
  await mira.getByTestId('conversation-depth').selectOption('light');
  await mira.getByTestId('conversation-save').click();
  await expect(mira.getByText('Conversation preferences saved')).toBeVisible();

  // Home keeps one clear action; the daily prompt now lives under Prompts.
  await mira.goto('/');
  await expect(mira.getByTestId('home-start-matching')).toBeVisible();
  await expect(mira.getByTestId('home-daily-prompt')).toHaveCount(0);

  // Community activities: favorite one and save a language exchange preference.
  await mira.goto('/activities');
  await expect(mira.getByTestId('daily-activity')).toBeVisible();
  await mira.getByTestId('favorite-language-exchange-cafe').click();
  await expect(mira.getByTestId('favorite-language-exchange-cafe')).toContainText('Favorited');
  await mira.getByTestId('language-enabled').check();
  await mira.getByTestId('language-native').fill('en');
  await mira.getByTestId('language-learning').fill('es');
  await mira.getByTestId('language-save').click();
  await expect(mira.getByText('Language exchange preference saved')).toBeVisible();

  // Reputation: transparent breakdown, rules and positive post-call feedback.
  await mira.goto('/reputation');
  await expect(mira.getByTestId('reputation-total')).toBeVisible();
  await expect(mira.getByTestId('reputation-row-conversation_completed')).toBeVisible();
  await expect(mira.getByTestId('reputation-rules')).toContainText('exact rules');
  await mira.getByTestId('rate-match-noah').click();
  await expect(mira.getByTestId('rate-conversations')).toContainText('Marked as helpful');

  // Advanced matching opt-in lives in the Filters dialog and persists across a reload.
  await mira.goto('/match');
  await mira.getByTestId('match-filters-open').click();
  const filters = mira.getByRole('dialog', { name: 'Filters' });
  await expect(filters).toBeVisible();
  const toggle = filters.getByTestId('advanced-matching-toggle');
  await expect(toggle).toBeEnabled();
  if (!(await toggle.isChecked())) await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(filters).toContainText('FIFO window');
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toHaveCount(0);
  await mira.reload();
  await mira.getByTestId('match-filters-open').click();
  const reloadedFilters = mira.getByRole('dialog', { name: 'Filters' });
  await expect(reloadedFilters.getByTestId('advanced-matching-toggle')).toBeChecked();
});
