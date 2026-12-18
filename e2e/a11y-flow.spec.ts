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

test('member home: skip link, landmarks and visible keyboard focus', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('mira@kismet.local');
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL(/\/(onboarding)?$/);
  // Seeded demo members finish onboarding on first sign-in.
  if (new URL(page.url()).pathname === '/onboarding') {
    await page.getByRole('button', { name: 'Finish setup' }).click();
    await page.waitForURL(/\/u\//);
    await page.goto('/');
  }
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();

  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('contentinfo')).toBeVisible();

  const skip = page.getByRole('link', { name: 'Skip to main content' });
  await skip.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  // A keyboard user can reach the first navigation link and sees a focus outline.
  const homeLink = page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Home' });
  await homeLink.focus();
  const outline = await homeLink.evaluate((element) => {
    const style = getComputedStyle(element);
    return { style: style.outlineStyle, width: style.outlineWidth };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).not.toBe('0px');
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
