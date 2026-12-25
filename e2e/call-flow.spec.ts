import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two-browser 1:1 call test against the local stack. Chromium uses fake camera and
 * microphone devices, so a real WebRTC peer connection is negotiated between two
 * isolated browser contexts with no hardware and no external TURN server.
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
  // Seeded demo members have a profile but finish onboarding on first sign-in. The
  // post-login redirect can land on `/` first, so retry until Home is stable.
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
  // Wait until the signaling socket reports its authenticated connection.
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

async function startCallFromProfile(caller: Page): Promise<void> {
  await caller.goto('/u/noah');
  await caller.getByRole('button', { name: 'Start video call' }).click();
  await expect(phaseLocator(caller)).toHaveAttribute('data-phase', 'ringing');
  await expect(phaseLocator(caller)).toHaveAttribute('data-call-id', /.+/);
}

test('two browser contexts connect a real 1:1 call, toggle media and hang up', async ({
  browser,
}) => {
  const miraContext = await openContext(browser);
  const noahContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    await startCallFromProfile(mira);
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'incoming');
    await expect(noah.getByText('Incoming video call')).toBeVisible();
    const callId = await phaseLocator(mira).getAttribute('data-call-id');
    expect(callId).toBeTruthy();
    expect(await phaseLocator(noah).getAttribute('data-call-id')).toBe(callId);

    await noah.getByRole('button', { name: 'Accept call' }).click();
    await waitForConnected(mira);
    await waitForConnected(noah);

    // Both sides receive live remote video; local preview is shown too.
    await expectVideoHasFrames(mira);
    await expectVideoHasFrames(noah);
    await expect(phaseLocator(mira).locator('[data-testid="call-local"] video')).toHaveCount(1);

    // Media controls: mute/unmute and camera off/on stay local to the caller.
    await mira.getByRole('button', { name: 'Mute microphone' }).click();
    await expect(mira.getByRole('button', { name: 'Unmute microphone' })).toBeVisible();
    await mira.getByRole('button', { name: 'Unmute microphone' }).click();
    await expect(mira.getByRole('button', { name: 'Mute microphone' })).toBeVisible();
    await mira.getByRole('button', { name: 'Turn camera off' }).click();
    await expect(mira.getByRole('button', { name: 'Turn camera on' })).toBeVisible();
    await mira.getByRole('button', { name: 'Turn camera on' }).click();
    await expect(mira.getByRole('button', { name: 'Turn camera off' })).toBeVisible();

    // Device pickers live in Call options; switching a camera keeps the call connected.
    await noah.getByRole('button', { name: 'Call options' }).click();
    const options = noah.getByRole('dialog', { name: 'Call options' });
    await expect(options).toBeVisible();
    const cameraSelect = options.getByLabel('Camera device');
    const optionValues = await cameraSelect
      .locator('option')
      .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
    const firstCamera = optionValues.find((value) => value.length > 0);
    if (firstCamera) {
      await cameraSelect.selectOption(firstCamera);
      await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'connected');
    }
    await options.getByRole('button', { name: 'Close dialog' }).click();
    await expect(options).toHaveCount(0);
    await expect(noah.getByRole('button', { name: 'End call' })).toBeVisible();

    // End ends the call on both sides.
    await mira.getByRole('button', { name: 'End call' }).click();
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'ended');
    await expect(noah.getByText('The other person left the call.')).toBeVisible();
    await noah.getByRole('button', { name: 'Close' }).click();
    await expect(phaseLocator(noah)).toHaveCount(0);
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});

test('a declined call reports the decline to the caller', async ({ browser }) => {
  const miraContext = await openContext(browser);
  const noahContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    await startCallFromProfile(mira);
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'incoming');
    await noah.getByRole('button', { name: 'Decline call' }).click();
    await expect(phaseLocator(noah)).toHaveCount(0);
    await expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'ended');
    await expect(mira.getByText('The call was declined.')).toBeVisible();
    await mira.getByRole('button', { name: 'Close' }).click();
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});

test('a page refresh mid-call restores the call for both people', async ({ browser }) => {
  const miraContext = await openContext(browser);
  const noahContext = await openContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    await startCallFromProfile(mira);
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'incoming');
    await noah.getByRole('button', { name: 'Accept call' }).click();
    await waitForConnected(mira);
    await waitForConnected(noah);

    // Refresh the callee's tab: the session cookie survives, the socket reconnects,
    // the call is restored and both sides negotiate a fresh connection.
    await noah.reload();
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'connected', {
      timeout: 30_000,
    });
    await waitForConnected(mira);
    await expectVideoHasFrames(mira);
    await expectVideoHasFrames(noah);

    await noah.getByRole('button', { name: 'End call' }).click();
    await expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'ended');
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});
