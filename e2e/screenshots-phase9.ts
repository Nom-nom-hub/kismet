import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ROOT, startStack, stopStack } from './stack.js';

/**
 * Captures the Phase 9 advanced product screens from the running local stack
 * (embedded PostgreSQL, API on :4000, web on :3000) at phone (390 x 844) and
 * laptop (1440 x 900) sizes. Output: docs/screenshots/phase-9/.
 *
 * Run with `npm run screenshots:phase9` (needs a Chromium that Playwright can launch).
 */
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'laptop', width: 1440, height: 900 },
] as const;

const OUT_DIR = join(ROOT, 'docs/screenshots/phase-9');
const DEMO_PASSWORD = 'kismet-demo-password';

function watch(page: Page): void {
  page.on('pageerror', (error) => console.warn('[pageerror]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.warn('[console]', message.text().slice(0, 300));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) console.warn('[http]', response.status(), response.url());
  });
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

async function shot(page: Page, viewportName: string, name: string): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT_DIR, `${name}-${viewportName}.png`), fullPage: true });
  console.info(`[screenshots:phase9] ${name}-${viewportName}.png`);
}

async function seedCircle(browser: Browser): Promise<string> {
  const miraContext = await newContext(browser, { width: 1280, height: 900 });
  const mira = await miraContext.newPage();
  watch(mira);
  await logIn(mira, 'mira@kismet.local');
  await mira.goto('/circles');
  await mira.getByTestId('circle-create-toggle').click();
  await mira.locator('#circle-name').fill('Slow Film Circle');
  await mira
    .locator('#circle-description')
    .fill('Pick one scene a week, watch it together and talk about it afterwards.');
  await mira.locator('#circle-policy').selectOption('open');
  await mira.locator('#circle-max').fill('8');
  await mira.locator('#circle-tags').fill('film, art');
  await mira.getByTestId('circle-create-submit').click();
  await mira.waitForURL(/\/circles\/[0-9a-f-]+$/);
  const circleUrl = mira.url();

  const kaiContext = await newContext(browser, { width: 1280, height: 900 });
  const kai = await kaiContext.newPage();
  watch(kai);
  await logIn(kai, 'kai@kismet.local');
  await kai.goto('/circles');
  await kai.getByTestId('circle-card-slow-film-circle').click();
  await kai.waitForURL(/\/circles\/[0-9a-f-]+$/);
  await kai.getByTestId('circle-join').click();
  await kai.getByTestId('circle-leave').waitFor();
  await kai
    .getByTestId('circle-post-input')
    .fill('First meeting is Sunday — bring a favourite scene.');
  await kai.getByTestId('circle-post-submit').click();
  await kai.getByTestId('circle-post').first().waitFor();
  return circleUrl;
}

async function captureViewport(
  browser: Browser,
  viewport: { name: string; width: number; height: number },
  circleUrl: string,
): Promise<void> {
  const context = await newContext(browser, viewport);
  const page = await context.newPage();
  watch(page);
  await logIn(page, 'mira@kismet.local');

  await page.goto('/');
  await page.getByTestId('home-daily-prompt').waitFor();
  await shot(page, viewport.name, 'home-daily-prompt');

  await page.goto('/circles');
  await page.getByTestId('circle-card-slow-film-circle').waitFor();
  await shot(page, viewport.name, 'circles');

  await page.goto(circleUrl);
  await page.getByTestId('circle-post').first().waitFor();
  await shot(page, viewport.name, 'circle-detail');

  await page.goto('/interests');
  await page.getByTestId('interest-film').click();
  await page.getByTestId('interest-detail').waitFor();
  await shot(page, viewport.name, 'interests');

  await page.goto('/prompts');
  await page.getByTestId('daily-prompt-card').waitFor();
  await page
    .getByTestId('conversation-enabled')
    .check()
    .catch(() => undefined);
  await page.getByTestId('conversation-save').click();
  await shot(page, viewport.name, 'prompts');

  await page.goto('/activities');
  await page.getByTestId('daily-activity').waitFor();
  await page.getByTestId('favorite-language-exchange-cafe').click();
  await page.getByTestId('favorite-language-exchange-cafe').waitFor();
  await shot(page, viewport.name, 'activities');

  await page.goto('/reputation');
  await page.getByTestId('reputation-total').waitFor();
  await shot(page, viewport.name, 'reputation');

  await page.goto('/match');
  const toggle = page.getByTestId('advanced-matching-toggle');
  await toggle.waitFor();
  await toggle.isEnabled().catch(() => undefined);
  if (await toggle.isEnabled()) {
    await toggle.check().catch(() => undefined);
  }
  await shot(page, viewport.name, 'match-advanced');

  await context.close();
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const stack = await startStack();
  const browser = await chromium.launch();
  try {
    const circleUrl = await seedCircle(browser);
    for (const viewport of VIEWPORTS) {
      await captureViewport(browser, viewport, circleUrl);
    }
  } finally {
    await browser.close();
    await stopStack(stack);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
