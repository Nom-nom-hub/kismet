import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two-browser matchmaking test against the local stack: both members press
 * "Start matching", the queue pairs them and the existing 1:1 call UI opens
 * automatically. Chromium uses fake camera and microphone devices.
 */
const MEDIA_ARGS = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
];

test.use({ launchOptions: { args: MEDIA_ARGS } });

const DEMO_PASSWORD = 'kismet-demo-password';

function phaseLocator(page: Page) {
  return page.locator('[data-testid="call-phase"]');
}

async function logIn(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(onboarding)?$/);
  // Seeded demo members have a profile but still finish onboarding on first sign-in.
  // The post-login redirect can land on `/` first, so retry until the home page is stable
  // instead of relying on the URL at a single instant.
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
  await page.waitForSelector('html[data-signaling="connected"]', { state: 'attached' });
}

async function openContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: 'http://localhost:3000',
    permissions: ['camera', 'microphone'],
  });
}

async function waitForConnected(page: Page): Promise<void> {
  await expect(phaseLocator(page)).toHaveAttribute('data-phase', 'connected', { timeout: 30_000 });
}

async function expectVideoHasFrames(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.locator('[data-testid="call-remote"] video').evaluate((element) => {
          const video = element as HTMLVideoElement;
          return video.videoWidth > 0 && video.readyState >= 2 && !video.paused;
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

async function openMatchPage(page: Page): Promise<void> {
  await page.goto('/match');
  await expect(page.getByRole('heading', { name: 'Start matching' })).toBeVisible();
  await expect(page.getByTestId('match-start')).toBeEnabled({ timeout: 15_000 });
}

test('two browser contexts press Start matching and land in a live call', async ({ browser }) => {
  const miraContext = await openContext(browser);
  const noahContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    await openMatchPage(mira);
    await openMatchPage(noah);

    // Home has a clear entry point to the match page.
    await mira.goto('/');
    await expect(mira.getByTestId('home-start-matching')).toBeVisible();
    await mira.getByTestId('home-start-matching').click();
    await expect(mira).toHaveURL(/\/match$/);
    await expect(mira.getByTestId('match-start')).toBeEnabled({ timeout: 15_000 });

    // First member joins the queue and sees live queue state.
    await mira.getByTestId('match-start').click();
    await expect(mira.getByTestId('match-phase')).toHaveAttribute('data-phase', 'queued');
    await expect(mira.getByTestId('match-position')).toBeVisible();

    // Second member presses Start matching; both get matched.
    const miraRinging = expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'ringing', {
      timeout: 20_000,
    });
    await noah.getByTestId('match-start').click();
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'incoming', {
      timeout: 20_000,
    });
    await miraRinging;

    const callId = await phaseLocator(mira).getAttribute('data-call-id');
    expect(callId).toBeTruthy();
    expect(await phaseLocator(noah).getAttribute('data-call-id')).toBe(callId);
    await expect(noah.getByText('Incoming video call')).toBeVisible();

    // Accepting hands the pair into the existing call UI and a real connection.
    await noah.getByRole('button', { name: 'Accept call' }).click();
    await waitForConnected(mira);
    await waitForConnected(noah);
    await expectVideoHasFrames(mira);
    await expectVideoHasFrames(noah);

    // Hang up ends the call for both sides.
    await mira.getByRole('button', { name: 'Hang up' }).click();
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'ended');
    await expect(noah.getByText('The other person left the call.')).toBeVisible();
    await noah.getByRole('button', { name: 'Close' }).click();
    await expect(phaseLocator(noah)).toHaveCount(0);
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});
