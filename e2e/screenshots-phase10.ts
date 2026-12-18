import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ROOT, startStack, stopStack } from './stack.js';

/**
 * Captures the visible Phase 10 accessibility changes from the running local stack:
 * the skip-to-main-content link when focused (first keyboard tab stop) on the landing page,
 * the login page and the signed-in member home, at phone (390x844) and laptop (1440x900).
 * Output: docs/screenshots/phase-10/.
 *
 * Run with `npm run screenshots:phase10` (needs a Chromium that Playwright can launch).
 */
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'laptop', width: 1440, height: 900 },
] as const;

const OUT_DIR = join(ROOT, 'docs/screenshots/phase-10');
const DEMO_PASSWORD = 'kismet-demo-password';

function watch(page: Page): void {
  page.on('pageerror', (error) => console.warn('[pageerror]', error.message));
}

async function newContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: 'http://localhost:3000',
    viewport,
    deviceScaleFactor: 1,
    locale: 'en-US',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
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
  await page.getByRole('button', { name: 'Log out' }).waitFor();
}

async function shot(
  page: Page,
  viewportName: string,
  name: string,
  fullPage = false,
): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(250);
  await page.screenshot({
    path: join(OUT_DIR, `${name}-${viewportName}.png`),
    fullPage,
  });
  console.info(`[screenshots:phase10] ${name}-${viewportName}.png`);
}

async function captureViewport(
  browser: Browser,
  viewport: { name: string; width: number; height: number },
): Promise<void> {
  const context = await newContext(browser, viewport);
  const page = await context.newPage();
  watch(page);

  // Guest landing page: first Tab reveals and focuses the skip link.
  await page.goto('/');
  await page.keyboard.press('Tab');
  await page.getByRole('link', { name: 'Skip to main content' }).waitFor();
  await shot(page, viewport.name, 'landing-skip-link-focus');

  // Login page: skip link focused, labelled fields visible below.
  await page.goto('/login');
  await page.keyboard.press('Tab');
  await page.getByRole('link', { name: 'Skip to main content' }).waitFor();
  await shot(page, viewport.name, 'login-skip-link-focus');

  // Signed-in member home: skip link focused above the primary navigation.
  await logIn(page, 'mira@kismet.local');
  await page.goto('/');
  await page.keyboard.press('Tab');
  await page.getByRole('link', { name: 'Skip to main content' }).waitFor();
  await shot(page, viewport.name, 'member-home-skip-link-focus');

  await context.close();
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const stack = await startStack();
  const browser = await chromium.launch();
  try {
    for (const viewport of VIEWPORTS) {
      await captureViewport(browser, viewport);
    }
  } finally {
    await browser.close();
    await stopStack(stack);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
