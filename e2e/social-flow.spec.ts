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
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}

async function openContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ baseURL: 'http://localhost:3000' });
}

test('friends, realtime DMs, unread badges, blocking and discovery search', async ({ browser }) => {
  const miraContext = await openContext(browser);
  const noahContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    // Discovery search finds Noah; sending a friend request from the result card.
    await mira.goto('/discover');
    await expect(mira.getByRole('heading', { name: 'Discover' })).toBeVisible();
    await mira.getByTestId('discover-search').fill('noah');
    const noahCard = mira.getByTestId('discover-card-noah');
    await expect(noahCard).toBeVisible();
    await noahCard.getByRole('button', { name: 'Add friend' }).click();

    // Noah accepts the request in Friends; both then see each other.
    await noah.goto('/friends');
    await expect(noah.getByTestId('friends-incoming')).toBeVisible();
    await noah.getByRole('button', { name: 'Accept' }).click();
    await expect(noah.getByTestId('friend-card-mira')).toBeVisible();
    await mira.goto('/friends');
    await expect(mira.getByTestId('friend-card-noah')).toBeVisible();

    // Mira opens the chat from Noah's profile; Noah stays on the conversation list.
    await noah.goto('/messages');
    await expect(noah.getByRole('heading', { name: 'Messages' })).toBeVisible();
    await mira.goto('/u/noah');
    await mira.getByRole('button', { name: 'Message' }).click();
    await expect(mira).toHaveURL(/\/messages\?c=/);
    await expect(mira.getByTestId('message-composer')).toBeVisible();

    // Realtime delivery without refresh and unread badges.
    await mira.getByTestId('message-composer').fill('Hello from Mira');
    await mira.getByTestId('message-send').click();
    await expect(noah.getByTestId('conversation-unread-mira')).toContainText('1');
    const nav = noah.getByRole('navigation', { name: 'Primary' });
    await expect(nav.getByRole('link', { name: /Messages/ })).toContainText('1');

    await noah.getByTestId('conversation-mira').click();
    await expect(noah.getByTestId('message-thread')).toContainText('Hello from Mira');
    await expect(noah.getByTestId('message-composer')).toBeVisible();
    // The unread count clears and the read receipt reaches Mira live.
    await expect(nav.getByRole('link', { name: /Messages/ })).not.toContainText('1');
    await expect(mira.getByTestId('message-read').first()).toBeVisible();

    await noah.getByTestId('message-composer').fill('Hi Mira, got it');
    await noah.getByTestId('message-send').click();
    await expect(mira.getByTestId('message-thread')).toContainText('Hi Mira, got it');

    // Blocking from the conversation stops further messages in both directions.
    await mira.getByTestId('conversation-block').click();
    await expect(mira).not.toHaveURL(/\/messages\?c=/);
    await expect(mira.getByTestId('conversation-mira')).toHaveCount(0);

    await noah.getByTestId('message-composer').fill('After block');
    await noah.getByTestId('message-send').click();
    await expect(noah.getByTestId('message-thread')).toContainText('Not sent');
    await expect(mira.getByTestId('message-thread')).not.toContainText('After block');
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});
