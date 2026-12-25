import { expect, test } from '@playwright/test';

/**
 * Phase 10 accessibility checks on core flows: keyboard skip link, landmark structure,
 * accessible form names, visible focus and reduced-motion support.
 */
const DEMO_PASSWORD = 'kismet-demo-password';

test('landing: skip link is first in keyboard order and moves focus to main', async ({ page }) => {
  await page.goto('/');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await skip.waitFor();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main-content$/);
  await expect(page.getByRole('main')).toBeFocused();
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();
});

test('login: labelled fields, alert on failure, landmarks and keyboard skip', async ({ page }) => {
  await page.goto('/login');
  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await skip.waitFor();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeVisible();
  await page.getByLabel('Email').fill('mira@kismet.local');
  await page.getByLabel('Password').fill('not-the-right-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect.');
});

test('member home: skip link, landmarks, mobile nav and visible keyboard focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  await page.getByLabel('Email').fill('mira@kismet.local');
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(onboarding)?$/);
  // Seeded demo members finish onboarding on first sign-in. The post-login redirect can
  // land on `/` first, so retry until the home page is stable.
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

  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Mobile' })).toBeVisible();

  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  // Secondary pages live behind the Menu button; opening it shows the full navigation.
  await page.getByRole('button', { name: /^Menu/ }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  const nav = menu.getByRole('navigation', { name: 'Primary' });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Rooms' })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Log out' })).toBeVisible();

  // A keyboard user tabs through the menu and sees a focus outline on the focused link.
  const homeLink = nav.getByRole('link', { name: 'Home' });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(homeLink).toBeFocused();
  const outline = await homeLink.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).not.toBe('0px');

  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

test('reduced motion is respected and images have accessible names', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const motion = await page.evaluate(() => {
    const link = document.querySelector('header a');
    if (!link) return null;
    const style = getComputedStyle(link);
    return {
      transition: style.transitionDuration,
      animation: style.animationDuration,
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    };
  });
  expect(motion?.matches).toBe(true);
  for (const duration of [motion?.transition, motion?.animation]) {
    const seconds = Math.max(...(duration ?? '0s').split(',').map((part) => parseFloat(part) || 0));
    expect(seconds).toBeLessThanOrEqual(0.001);
  }
  const namelessImages = await page.locator('img:not([alt])').count();
  expect(namelessImages).toBe(0);
});
