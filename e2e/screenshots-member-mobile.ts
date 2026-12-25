import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import sharp from 'sharp';
import { ROOT, startStack, stopStack } from './stack.js';

/**
 * Captures the member phone-browser pass from the self-contained local stack:
 * Home, the Menu bottom sheet, a connected full-screen call at 390x844, and the same
 * call at 320x568 and 844x390. Chromium uses fake camera/microphone devices, so the
 * remote video is Playwright's test pattern, not a real person or physical camera.
 *
 * Output: docs/screenshots/member-mobile/ (1x WebP copies optimized from 2x captures).
 * Run with `npx tsx e2e/screenshots-member-mobile.ts` on a machine where Playwright
 * Chromium can launch.
 */
const OUT_DIR = join(ROOT, 'docs/screenshots/member-mobile');
const DEMO_PASSWORD = 'kismet-demo-password';
const PHONE = { width: 390, height: 844 };
const SMALL = { width: 320, height: 568 };
const LANDSCAPE = { width: 844, height: 390 };

const MEDIA_ARGS = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--autoplay-policy=no-user-gesture-required',
];

function watch(page: Page): void {
  page.on('pageerror', (error) => console.warn('[pageerror]', error.message));
}

async function openPhoneContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: 'http://localhost:3000',
    viewport,
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    locale: 'en-US',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    permissions: ['camera', 'microphone'],
  });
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

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

async function shot(page: Page, name: string): Promise<void> {
  await settle(page);
  const png = await page.screenshot({ type: 'png', animations: 'disabled' });
  const width = page.viewportSize()?.width ?? PHONE.width;
  await sharp(png)
    .resize({ width })
    .webp({ quality: 92 })
    .toFile(join(OUT_DIR, `${name}.webp`));
  console.info(`[screenshots:member-mobile] ${name}.webp`);
}

async function waitForViewportSync(page: Page): Promise<void> {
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
}

async function waitForVideoFrames(page: Page): Promise<void> {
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

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const stack = await startStack();
  const browser = await chromium.launch({ args: MEDIA_ARGS });
  const miraContext = await openPhoneContext(browser, PHONE);
  const noahContext = await openPhoneContext(browser, PHONE);
  const mira = await miraContext.newPage();
  const noah = await noahContext.newPage();
  watch(mira);
  watch(noah);
  try {
    await logIn(mira, 'mira@kismet.local');
    await logIn(noah, 'noah@kismet.local');

    // Home: one big Start action and the two-item mobile bottom bar.
    await shot(mira, 'home-390x844');

    // Mobile nav: the Menu bottom sheet with every secondary destination.
    const mobileNav = mira.getByRole('navigation', { name: 'Mobile' });
    await mobileNav.getByRole('button', { name: /^Menu/ }).click();
    const menu = mira.getByRole('dialog', { name: 'Menu' });
    await expect(menu).toBeVisible();
    await menu.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });
    await shot(mira, 'menu-390x844');
    await mira.getByRole('button', { name: 'Close menu' }).click();
    await expect(menu).toHaveCount(0);

    // Connected call: Start on both phones, accept, wait for real WebRTC frames.
    await mira.getByTestId('home-start-matching').click();
    await expect(mira.locator('[data-testid="match-phase"]')).toHaveAttribute(
      'data-phase',
      'queued',
      { timeout: 15_000 },
    );
    await noah.getByTestId('home-start-matching').click();
    const miraCall = mira.locator('[data-testid="call-phase"]');
    const noahCall = noah.locator('[data-testid="call-phase"]');
    await expect(noahCall).toHaveAttribute('data-phase', 'incoming', { timeout: 20_000 });
    await expect(miraCall).toHaveAttribute('data-phase', 'ringing', { timeout: 20_000 });
    await noah.getByRole('button', { name: 'Accept call' }).click();
    await expect(miraCall).toHaveAttribute('data-phase', 'connected', { timeout: 30_000 });
    await expect(noahCall).toHaveAttribute('data-phase', 'connected', { timeout: 30_000 });
    await waitForVideoFrames(mira);
    await waitForVideoFrames(noah);
    await shot(mira, 'call-390x844');

    // Same call on a small phone and in landscape.
    await mira.setViewportSize(SMALL);
    await waitForViewportSync(mira);
    await shot(mira, 'call-320x568');

    await mira.setViewportSize(LANDSCAPE);
    await waitForViewportSync(mira);
    await shot(mira, 'call-844x390');
  } finally {
    await miraContext.close().catch(() => undefined);
    await noahContext.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    await stopStack(stack).catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
