import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * Phone-browser pass: one Start action on Home, secondary pages tucked into Menu, a
 * full-screen call with Mute / Next / Camera / End, Next skipping to a new match, and no
 * sideways scroll or cut-off controls at portrait, small-phone and landscape viewports.
 * Chromium uses fake camera and microphone devices so a real WebRTC call is negotiated.
 */
const MEDIA_ARGS = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
];

test.use({ launchOptions: { args: MEDIA_ARGS } });

const DEMO_PASSWORD = 'kismet-demo-password';
const PHONE = { width: 390, height: 844 };

function phaseLocator(page: Page) {
  return page.locator('[data-testid="call-phase"]');
}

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
  await page.waitForSelector('html[data-signaling="connected"]', { state: 'attached' });
}

async function openPhoneContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: 'http://localhost:3000',
    viewport: PHONE,
    hasTouch: true,
    isMobile: true,
    permissions: ['camera', 'microphone'],
  });
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  // The viewport hook updates --app-height from a visualViewport resize event, so give it a
  // tick after programmatic resizes before comparing it with the visible viewport.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const appHeight = getComputedStyle(document.documentElement)
          .getPropertyValue('--app-height')
          .trim();
        const visualHeight = Math.round(window.visualViewport?.height ?? window.innerHeight);
        return appHeight === `${visualHeight}px`;
      }),
    )
    .toBe(true);
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    appHeight: getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
    visualHeight: Math.round(window.visualViewport?.height ?? window.innerHeight),
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.appHeight).toBe(`${metrics.visualHeight}px`);
}

async function expectCallFits(page: Page): Promise<string[]> {
  const report = await page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const root = document.querySelector('[data-testid="call-phase"]')?.getBoundingClientRect();
    const buttons = Array.from(document.querySelectorAll('[data-testid="call-phase"] button')).map(
      (element) => {
        const rect = element.getBoundingClientRect();
        const name =
          element.getAttribute('aria-label') || element.textContent?.replace(/\s+/g, ' ').trim();
        return {
          name,
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
      },
    );
    return {
      vw,
      vh,
      scrollWidth: document.documentElement.scrollWidth,
      root: root
        ? { left: root.left, top: root.top, width: root.width, height: root.height }
        : null,
      buttons,
    };
  });
  expect(report.scrollWidth).toBeLessThanOrEqual(report.vw);
  expect(report.root).not.toBeNull();
  expect(report.root?.left).toBe(0);
  expect(report.root?.top).toBe(0);
  expect(report.root?.width).toBe(report.vw);
  expect(report.root?.height).toBe(report.vh);
  for (const button of report.buttons) {
    expect(button.left, `${button.name} left`).toBeGreaterThanOrEqual(-0.5);
    expect(button.top, `${button.name} top`).toBeGreaterThanOrEqual(-0.5);
    expect(button.right, `${button.name} right`).toBeLessThanOrEqual(report.vw + 0.5);
    expect(button.bottom, `${button.name} bottom`).toBeLessThanOrEqual(report.vh + 0.5);
    expect(button.width, `${button.name} width`).toBeGreaterThanOrEqual(44);
    expect(button.height, `${button.name} height`).toBeGreaterThanOrEqual(44);
  }
  return report.buttons.map((button) => button.name ?? '');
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

test('phone browser: Start, tappable Menu, full-screen call, Next skip and small/landscape fit', async ({
  browser,
}) => {
  const miraContext = await openPhoneContext(browser);
  const noahContext = await openPhoneContext(browser);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  try {
    // Use Noah and Kai: earlier specs pair Mira with Noah and leave a block from Kai to Mira.
    await logIn(mira, 'noah@kismet.local');
    await logIn(noah, 'kai@kismet.local');

    // --- Home: one big action, real visible height, bottom bar inside the viewport ---------
    const viewportMeta = await mira.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewportMeta).toContain('viewport-fit=cover');
    expect(viewportMeta).toContain('interactive-widget=resizes-content');
    await expectNoSidewaysScroll(mira);
    const start = mira.getByTestId('home-start-matching');
    const startBox = await start.boundingBox();
    expect(startBox?.height).toBeGreaterThanOrEqual(56);
    expect(startBox?.width).toBeGreaterThanOrEqual(200);
    expect((startBox?.x ?? 0) + (startBox?.width ?? 0)).toBeLessThanOrEqual(PHONE.width + 0.5);

    const mobileNav = mira.getByRole('navigation', { name: 'Mobile' });
    await expect(mobileNav).toBeVisible();
    const navBox = await mobileNav.boundingBox();
    expect(navBox).not.toBeNull();
    expect((navBox?.y ?? 0) + (navBox?.height ?? 0)).toBeLessThanOrEqual(PHONE.height + 0.5);
    expect((navBox?.y ?? 0) + (navBox?.height ?? 0)).toBeGreaterThanOrEqual(PHONE.height - 1);
    const homeLink = mobileNav.getByRole('link', { name: 'Home' });
    const homeLinkBox = await homeLink.boundingBox();
    expect(homeLinkBox?.height).toBeGreaterThanOrEqual(44);
    const menuTrigger = mobileNav.getByRole('button', { name: /^Menu/ });
    expect((await menuTrigger.boundingBox())?.height).toBeGreaterThanOrEqual(44);

    // --- Menu: every secondary page and Log out live in a bottom sheet that fits ------------
    await menuTrigger.click();
    const menu = mira.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await menu.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    const menuBox = await menu.boundingBox();
    expect(menuBox?.y).toBeGreaterThanOrEqual(0);
    expect((menuBox?.y ?? 0) + (menuBox?.height ?? 0)).toBeLessThanOrEqual(PHONE.height + 0.5);
    for (const name of ['Rooms', 'Events', 'Circles', 'Friends', 'Messages', 'Notifications']) {
      const link = menu.getByRole('link', { name: new RegExp(`^${name}`) });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', /.+/);
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    const settingsLink = menu.getByRole('link', { name: 'Settings', exact: true });
    await settingsLink.scrollIntoViewIfNeeded();
    await expect(settingsLink).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Log out' })).toBeVisible();
    await mira.getByRole('button', { name: 'Close menu' }).click();
    await expect(menu).toHaveCount(0);

    // --- Start opens matchmaking directly and the browser permission was requested on tap ---
    await start.click();
    await expect(mira).toHaveURL(/\/match$/);
    await expect(mira.getByTestId('match-phase')).toHaveAttribute('data-phase', 'queued', {
      timeout: 15_000,
    });
    await expect(mira.getByTestId('match-looking')).toBeVisible();
    await expect(mira.locator('[data-testid="match-looking"] video')).toHaveCount(1);
    await expectNoSidewaysScroll(mira);

    await noah.getByTestId('home-start-matching').click();
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'incoming', {
      timeout: 20_000,
    });
    await expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'ringing', {
      timeout: 20_000,
    });

    // Incoming screen fits and keeps big touch targets.
    await expect(noah.getByText('Incoming video call')).toBeVisible();
    expect(await expectCallFits(noah)).toEqual(['Accept call', 'Decline call']);

    await noah.getByRole('button', { name: 'Accept call' }).click();
    await expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'connected', {
      timeout: 30_000,
    });
    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'connected', {
      timeout: 30_000,
    });
    await expectVideoHasFrames(mira);
    await expectVideoHasFrames(noah);
    await expect(mira.locator('[data-testid="call-local"] video')).toHaveCount(1);

    // --- Call: remote video fills the screen; Mute, big Next, Camera and End fit at 390x844 ---
    let names = await expectCallFits(mira);
    expect(names).toEqual(
      expect.arrayContaining([
        'Call options',
        'Mute microphone',
        'Next',
        'Turn camera off',
        'End call',
      ]),
    );
    const nextBox = await mira.getByTestId('call-skip').boundingBox();
    expect(nextBox?.height).toBeGreaterThanOrEqual(56);
    expect(nextBox?.width).toBeGreaterThanOrEqual(120);
    const remoteBox = await mira.getByTestId('call-remote').boundingBox();
    expect(remoteBox?.width).toBe(PHONE.width);
    expect(remoteBox?.height).toBe(PHONE.height);

    await mira.getByRole('button', { name: 'Mute microphone' }).click();
    await expect(mira.getByRole('button', { name: 'Unmute microphone' })).toBeVisible();
    await mira.getByRole('button', { name: 'Unmute microphone' }).click();
    await mira.getByRole('button', { name: 'Turn camera off' }).click();
    await expect(mira.getByRole('button', { name: 'Turn camera on' })).toBeVisible();
    await expect(
      mira.getByTestId('call-local').getByText('Camera off', { exact: true }),
    ).toBeVisible();
    await mira.getByRole('button', { name: 'Turn camera on' }).click();
    await expect(mira.getByRole('button', { name: 'Turn camera off' })).toBeVisible();

    // Call options keeps devices, prompts, report and block out of the call chrome.
    await mira.getByRole('button', { name: 'Call options' }).click();
    const options = mira.getByRole('dialog', { name: 'Call options' });
    await expect(options).toBeVisible();
    await expect(options.getByLabel('Camera device')).toBeVisible();
    await expect(options.getByTestId('call-report')).toBeVisible();
    await expect(options.getByTestId('call-block')).toBeVisible();
    const optionsBox = await options.boundingBox();
    expect(optionsBox?.y).toBeGreaterThanOrEqual(0);
    expect((optionsBox?.y ?? 0) + (optionsBox?.height ?? 0)).toBeLessThanOrEqual(
      PHONE.height + 0.5,
    );
    await options.getByRole('button', { name: 'Close dialog' }).click();
    await expect(options).toHaveCount(0);

    // --- Small phone: 320x568 keeps every call control inside the screen --------------------
    await mira.setViewportSize({ width: 320, height: 568 });
    await expectNoSidewaysScroll(mira);
    names = await expectCallFits(mira);
    expect(names).toEqual(expect.arrayContaining(['Mute microphone', 'Next', 'End call']));

    // --- Landscape phone: 844x390 keeps every call control inside the screen ----------------
    await mira.setViewportSize({ width: 844, height: 390 });
    await expectNoSidewaysScroll(mira);
    names = await expectCallFits(mira);
    expect(names).toEqual(expect.arrayContaining(['Mute microphone', 'Next', 'End call']));
    await expect(phaseLocator(mira)).toHaveAttribute('data-phase', 'connected');
    await mira.setViewportSize(PHONE);

    // --- Next skips to a new person: Mira searches again, Noah sees the skipped call end ----
    await mira.getByTestId('call-skip').click();
    await expect(mira.getByTestId('match-phase')).toHaveAttribute('data-phase', 'queued', {
      timeout: 15_000,
    });
    await expect(mira).toHaveURL(/\/match$/);
    await expect(mira.getByTestId('match-looking')).toBeVisible();
    await expect(mira.getByText('The match was skipped.')).toHaveCount(0);
    await expectNoSidewaysScroll(mira);

    await expect(phaseLocator(noah)).toHaveAttribute('data-phase', 'ended', { timeout: 15_000 });
    await expect(noah.getByText('The other person skipped to a new match.')).toBeVisible();
    expect(await expectCallFits(noah)).toEqual(['Close']);
    await noah.getByRole('button', { name: 'Close' }).click();
    await expect(phaseLocator(noah)).toHaveCount(0);

    // Leave the queue cleanly so the test leaves no matchmaking state behind.
    await mira.getByTestId('match-cancel').click();
    await expect(mira.getByTestId('match-phase')).toHaveAttribute('data-phase', 'idle');
  } finally {
    await miraContext.close();
    await noahContext.close();
  }
});
