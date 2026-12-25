import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two-browser social flow against the local stack: discovery search, friend
 * request/accept, realtime direct messages without refresh, unread badges and
 * blocking from a conversation. No page reloads are used after login.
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

test('friends, realtime DMs, unread badges, blocking and discovery search', async ({ browser }) => {
  const miraContext = await openContext(browser);
  const kaiContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const kai = await kaiContext.newPage();

  await logIn(mira, 'mira@kismet.local');
  await logIn(kai, 'kai@kismet.local');

  // Discovery search finds a member and shows their public card.
  await mira.goto('/discover');
  await expect(mira.getByRole('heading', { name: 'Discover' })).toBeVisible();
  await mira.getByTestId('discover-search').fill('noah');
  await expect(mira.getByTestId('discover-card-noah')).toBeVisible();

  // Kai already sent Mira a friend request in the seed; Mira accepts it and both see the friendship.
  await mira.goto('/friends');
  await expect(mira.getByTestId('friends-incoming')).toBeVisible();
  await mira.getByRole('button', { name: 'Accept' }).click();
  await expect(mira.getByTestId('friend-card-kai')).toBeVisible();
  await kai.goto('/friends');
  await expect(kai.getByTestId('friend-card-mira')).toBeVisible();

  // Kai opens the chat from Mira's profile; Mira stays on the conversation list.
  await mira.goto('/messages');
  await expect(mira.getByRole('heading', { name: 'Messages' })).toBeVisible();
  await kai.goto('/u/mira');
  await kai.getByRole('button', { name: 'Message' }).click();
  await expect(kai).toHaveURL(/\/messages\?c=/);
  await expect(kai.getByTestId('message-composer')).toBeVisible();

  // Realtime delivery without refresh and unread badges.
  await kai.getByTestId('message-composer').fill('Hello from Kai');
  await kai.getByTestId('message-send').click();
  await expect(mira.getByTestId('conversation-unread-kai')).toContainText('1');
  // Unread counts show on the Messages link inside Menu.
  await mira.getByRole('button', { name: /^Menu/ }).click();
  await expect(mira.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expect(
    mira.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /Messages/ }),
  ).toContainText('1');
  await mira.keyboard.press('Escape');
  await expect(mira.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);

  await mira.getByTestId('conversation-kai').click();
  await expect(mira.getByTestId('message-thread')).toContainText('Hello from Kai');
  await expect(mira.getByTestId('message-composer')).toBeVisible();
  // The unread count clears and the read receipt reaches Kai live.
  await mira.getByRole('button', { name: /^Menu/ }).click();
  await expect(mira.getByRole('dialog', { name: 'Menu' })).toBeVisible();
  await expect(
    mira.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: /Messages/ }),
  ).not.toContainText('1');
  await mira.keyboard.press('Escape');
  await expect(mira.getByRole('dialog', { name: 'Menu' })).toHaveCount(0);
  await expect(kai.getByTestId('message-read').first()).toBeVisible();

  await mira.getByTestId('message-composer').fill('Hi Kai, got it');
  await mira.getByTestId('message-send').click();
  await expect(kai.getByTestId('message-thread')).toContainText('Hi Kai, got it');

  // Blocking from the conversation stops further messages in both directions.
  await kai.getByTestId('conversation-block').click();
  await expect(kai).not.toHaveURL(/\/messages\?c=/);
  await expect(kai.getByTestId('conversation-mira')).toHaveCount(0);
  await expect(kai.getByTestId('message-thread')).toHaveCount(0);

  await mira.getByTestId('message-composer').fill('After block');
  await mira.getByTestId('message-send').click();
  await expect(mira.getByTestId('message-thread')).toContainText('After block');
  await expect(mira.getByTestId('message-thread')).toContainText('Not sent');
  await expect(kai.getByTestId('message-thread')).toHaveCount(0);
});
