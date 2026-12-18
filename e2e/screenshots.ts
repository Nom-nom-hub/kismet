import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { createDatabasePool } from '@kismet/database';
import { ROOT, startStack, stopStack } from './stack.js';

/**
 * Captures the Phase 2 screens from the running local stack (embedded PostgreSQL,
 * API on :4000, web on :3000) at phone (390 x 844) and laptop (1440 x 900) sizes.
 * Screenshots are saved as PNG under docs/screenshots/phase-7/.
 *
 * Run with `npm run screenshots` (needs a Chromium that Playwright can launch).
 */
const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'laptop', width: 1440, height: 900 },
] as const;

const OUT_DIR = join(ROOT, 'docs/screenshots/phase-7');
const DEMO_EMAIL = 'mira@kismet.local';
const DEMO_PASSWORD = 'kismet-demo-password';
const NEW_PASSWORD = 'quiet-harbor-lantern-42';

async function newContext(browser: Browser, viewport: { width: number; height: number }) {
  return browser.newContext({
    baseURL: 'http://localhost:3000',
    viewport,
    deviceScaleFactor: 1,
    locale: 'en-GB',
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
}

function watch(page: Page): void {
  page.on('pageerror', (error) => console.warn('[pageerror]', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.warn('[console]', message.text().slice(0, 300));
  });
  page.on('response', (response) => {
    if (response.status() >= 400) console.warn('[http]', response.status(), response.url());
  });
  page.on('requestfailed', (request) =>
    console.warn('[requestfailed]', request.url(), request.failure()?.errorText),
  );
}

async function shot(page: Page, viewportName: string, name: string): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT_DIR, `${name}-${viewportName}.png`), fullPage: true });
  console.info(`[screenshots] ${name}-${viewportName}.png`);
}

async function shotElement(
  page: Page,
  testId: string,
  viewportName: string,
  name: string,
): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await page.getByTestId(testId).screenshot({ path: join(OUT_DIR, `${name}-${viewportName}.png`) });
  console.info(`[screenshots] ${name}-${viewportName}.png`);
}

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
}

async function captureGuestScreens(context: BrowserContext, viewportName: string, _dbUrl: string) {
  const suffix = Date.now().toString(36).slice(-6);
  const email = `elena.marsh.${suffix}@example.test`;
  const password = NEW_PASSWORD;

  // Register + verify email (a real account is created; the dev inbox shows the link).
  const registerPage = await context.newPage();
  watch(registerPage);
  await registerPage.goto('/register');
  await registerPage.locator('#register-email').fill(email);
  await registerPage.locator('#register-username').fill(`elena_marsh_${suffix}`);
  await registerPage.locator('#register-display-name').fill('Elena Marsh');
  await registerPage.locator('#register-dob').fill('1993-06-14');
  await registerPage.locator('#register-password').fill(password);
  await registerPage.locator('#register-confirm').fill(password);
  await registerPage.getByLabel(/I accept the Terms of Service/).check();
  await registerPage.getByLabel(/I confirm that I am 18 or older/).check();
  await shot(registerPage, viewportName, 'register');
  await registerPage.getByRole('button', { name: 'Create account' }).click();
  await registerPage.getByRole('heading', { name: 'Check your inbox' }).waitFor();
  await registerPage.getByText('Local development mode: no email was sent.').waitFor();
  await shot(registerPage, viewportName, 'verify-email');
  const verifyHref = await registerPage
    .getByRole('link', { name: /Open verification link/ })
    .getAttribute('href');
  await registerPage.close();

  // Login form, filled with the demo account.
  const loginPage = await context.newPage();
  watch(loginPage);
  await loginPage.goto('/login');
  await loginPage.locator('#login-email').fill(DEMO_EMAIL);
  await loginPage.locator('#login-password').fill(DEMO_PASSWORD);
  await shot(loginPage, viewportName, 'login');
  await loginPage.close();

  // Forgot password -> dev reset link -> reset password form.
  const forgotPage = await context.newPage();
  watch(forgotPage);
  await forgotPage.goto('/forgot-password');
  await forgotPage.locator('#forgot-email').fill(DEMO_EMAIL);
  await shot(forgotPage, viewportName, 'forgot-password');
  await forgotPage.getByRole('button', { name: /Send reset link/ }).click();
  const resetLink = forgotPage.getByRole('link', { name: /Open reset link/ });
  await resetLink.waitFor();
  const resetHref = await resetLink.getAttribute('href');
  if (resetHref) {
    await forgotPage.goto(resetHref);
    await forgotPage.locator('#reset-password').fill(NEW_PASSWORD);
    await forgotPage.locator('#reset-confirm').fill(NEW_PASSWORD);
    await shot(forgotPage, viewportName, 'reset-password');
  }
  await forgotPage.close();

  // First sign-in for the new account: onboarding.
  const onboardingPage = await context.newPage();
  watch(onboardingPage);
  if (verifyHref) await onboardingPage.goto(verifyHref);
  await onboardingPage.getByRole('heading', { name: 'Email verified' }).waitFor();
  await login(onboardingPage, email, password);
  await onboardingPage.waitForURL(/\/onboarding$/);
  await onboardingPage.getByText('Finish your profile').waitFor();
  await onboardingPage
    .locator('#onboarding-bio')
    .fill('Documentary editor in Lisbon. I look for people to trade film recommendations with.');
  const interests = onboardingPage.getByRole('group', { name: 'Interests' });
  for (const interest of ['Film', 'Music', 'Cooking']) {
    await interests.getByRole('button', { name: interest, exact: true }).click();
  }
  const languages = onboardingPage.getByRole('group', { name: 'Languages' });
  for (const language of ['English', 'Português']) {
    await languages.getByRole('button', { name: new RegExp(`^${language}`) }).click();
  }
  await shot(onboardingPage, viewportName, 'onboarding');
  await onboardingPage.close();
}

async function captureMemberScreens(context: BrowserContext, viewportName: string, dbUrl: string) {
  const page = await context.newPage();
  watch(page);
  await login(page, DEMO_EMAIL, DEMO_PASSWORD);
  await page.waitForURL(/\/$/);
  console.info('[screenshots] after login:', page.url());

  // Seeded demo members have a profile but have not confirmed onboarding yet. When that is
  // the case the app shows the onboarding form in place, so confirm it once before Home.
  const homeHeading = page.getByRole('heading', { name: /Welcome, Mira/ });
  const onboardingForm = page.getByText('Finish your profile');
  await homeHeading.or(onboardingForm).first().waitFor();
  if (await onboardingForm.isVisible()) {
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await page.waitForURL(/\/u\/mira$/);
    await page.goto('/');
  }
  await homeHeading.waitFor();
  await shot(page, viewportName, 'home');

  await page.goto('/u/mira');
  await page.getByRole('heading', { name: 'Mira Lane' }).waitFor();
  await shot(page, viewportName, 'public-profile');

  // Phase 5 social screens.
  await page.goto('/discover');
  await page.getByRole('heading', { name: 'Discover' }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'discover');

  await page.goto('/friends');
  await page.getByRole('heading', { name: 'Friends' }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'friends');

  await page.goto('/messages');
  await page.getByRole('heading', { name: 'Messages' }).waitFor();
  const firstConversation = page.locator('[data-testid^="conversation-"]').first();
  if ((await firstConversation.count()) > 0) {
    await firstConversation.click();
    await page.getByTestId('message-thread').waitFor();
  }
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'messages');

  await page.goto('/notifications');
  await page.getByRole('heading', { name: 'Notifications' }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'notifications');

  // Phase 6 community screens: room discovery, room page, honest unconfigured group video state, events.
  await page.goto('/rooms');
  await page.getByRole('heading', { name: 'Rooms', exact: true }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'rooms-discovery');

  await page.goto('/rooms/20000000-0000-4000-8000-000000000001');
  await page.getByRole('heading', { name: 'Sunday Film Club' }).waitFor();
  await page.getByTestId('group-video-unconfigured').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'room-page');
  await shotElement(page, 'group-video-panel', viewportName, 'room-video-unconfigured');

  // Room chat: send one message in the room and capture the chat panel.
  await page.getByTestId('room-chat-input').fill('Welcome to Sunday Film Club!');
  await page.getByTestId('room-chat-send').click();
  await page.getByTestId('room-message').first().waitFor();
  await shotElement(page, 'room-chat', viewportName, 'room-chat');

  // Invite link: create one from the host panel, capture the one-time link, then open the invite page.
  await page.getByTestId('room-invite-create-link').click();
  await page.getByTestId('invite-link-box').waitFor();
  await shotElement(page, 'invite-link-box', viewportName, 'room-invite-link');
  const inviteUrl = await page.getByTestId('invite-link-output').inputValue();
  const invitePath = new URL(inviteUrl).pathname;
  await page.goto(invitePath);
  await page.getByTestId('room-invite-page').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'room-invite-page');

  await page.goto('/events');
  await page.getByRole('heading', { name: 'Events', exact: true }).waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'events-list');

  await page.goto('/events/30000000-0000-4000-8000-000000000001');
  await page.getByTestId('event-detail').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'event-page');

  await page.goto('/settings/notifications');
  await page.getByRole('heading', { name: 'Notification categories' }).waitFor();
  await shot(page, viewportName, 'settings-notifications');

  const settings: Array<{ path: string; name: string; readyText: string }> = [
    { path: '/settings/account', name: 'settings-account', readyText: 'Account' },
    { path: '/settings/profile', name: 'settings-profile', readyText: 'About you' },
    { path: '/settings/privacy', name: 'settings-privacy', readyText: 'Privacy' },
    { path: '/settings/sessions', name: 'settings-sessions', readyText: 'Active sessions' },
    { path: '/settings/data', name: 'settings-data', readyText: 'Export' },
  ];
  for (const item of settings) {
    await page.goto(item.path);
    await page.getByText(item.readyText).first().waitFor();
    await shot(page, viewportName, item.name);
  }

  // Phase 7 trust and safety screens.
  await page.goto('/u/kai');
  await page.getByRole('heading', { name: 'Kai Sato' }).waitFor();
  await page.getByRole('button', { name: 'Report' }).click();
  await page.getByTestId('report-dialog').waitFor();
  await page.getByTestId('report-category').selectOption('harassment');
  await page
    .getByTestId('report-note')
    .fill('Sent repeated hostile messages after I asked them to stop.');
  await shotElement(page, 'report-dialog', viewportName, 'safety-report-dialog');
  await page.getByRole('button', { name: 'Close dialog' }).click();

  // Block the member from their profile, then show the blocked list in settings.
  await page.getByRole('button', { name: 'Block' }).click();
  await page.getByRole('button', { name: 'Unblock' }).waitFor();
  await page.goto('/settings/safety');
  await page.getByTestId('safety-centre').waitFor();
  await page.getByTestId('blocked-kai').waitFor();
  await shot(page, viewportName, 'settings-safety');
  await shotElement(page, 'safety-blocked', viewportName, 'safety-blocked-list');

  // Capture the honest unconfigured age-assurance state.
  await shotElement(page, 'safety-age-assurance', viewportName, 'safety-age-assurance');

  // Add a restriction fixture for Mira so the notice and appeal form are visible.
  const pool = createDatabasePool({ connectionString: dbUrl, max: 2 });
  try {
    await pool.query('delete from account_restrictions where user_id = $1', [
      '00000000-0000-4000-8000-000000000001',
    ]);
    await pool.query(
      `insert into account_restrictions (user_id, type, scopes, reason, expires_at)
       values ($1, 'feature_restriction', array['messaging'], $2, now() + interval '7 days')`,
      [
        '00000000-0000-4000-8000-000000000001',
        'Feature limit while a report about repeated promotional posts is reviewed.',
      ],
    );
  } finally {
    await pool.end();
  }
  await page.goto('/safety');
  await page.getByTestId('safety-centre').waitFor();
  await page.getByTestId('safety-restriction-item').waitFor();
  await page.waitForLoadState('networkidle');
  await shot(page, viewportName, 'safety-centre');

  // Submit an appeal and capture its status.
  await page
    .getByTestId('appeal-reason')
    .fill('I shared one film recommendation, not advertising. Please review this restriction.');
  await page.getByTestId('appeal-submit').click();
  await page.getByTestId('appeal-submitted').waitFor();
  await shotElement(page, 'safety-appeals', viewportName, 'safety-appeal-status');

  // Remove the temporary block, restriction and appeal so later member screens use seeded state.
  const cleanup = createDatabasePool({ connectionString: dbUrl, max: 2 });
  try {
    await cleanup.query('delete from blocks where blocker_id = $1', [
      '00000000-0000-4000-8000-000000000001',
    ]);
    await cleanup.query('delete from appeals where user_id = $1', [
      '00000000-0000-4000-8000-000000000001',
    ]);
    await cleanup.query('delete from account_restrictions where user_id = $1', [
      '00000000-0000-4000-8000-000000000001',
    ]);
  } finally {
    await cleanup.end();
  }
  await page.close();
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  const stack = await startStack();
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    for (const viewport of VIEWPORTS) {
      const guestContext = await newContext(browser, viewport);
      await captureGuestScreens(guestContext, viewport.name, stack.embedded.connectionString);
      await guestContext.close();

      const memberContext = await newContext(browser, viewport);
      await captureMemberScreens(memberContext, viewport.name, stack.embedded.connectionString);
      await memberContext.close();
    }
  } finally {
    if (browser) await browser.close();
    await stopStack(stack);
  }
}

main().catch((error: unknown) => {
  console.error('[screenshots] Failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
