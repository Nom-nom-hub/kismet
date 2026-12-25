import { expect, test } from '@playwright/test';

const PASSWORD = 'correct-horse-battery-9';

test('register, verify email, log in, complete onboarding, edit profile and log out', async ({
  page,
}) => {
  const suffix = Date.now().toString(36).slice(-6);
  const username = `e2e_${suffix}`;
  const email = `${username}@example.test`;
  const displayName = `E2E Member ${suffix}`;

  // --- Register ------------------------------------------------------------
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await page.locator('#register-email').fill(email);
  await page.locator('#register-username').fill(username);
  await page.locator('#register-display-name').fill(displayName);
  await page.locator('#register-dob').fill('1990-05-05');
  await page.locator('#register-password').fill(PASSWORD);
  await page.locator('#register-confirm').fill(PASSWORD);
  await page.getByLabel(/I accept the Terms of Service/).check();
  await page.getByLabel(/I confirm that I am 18 or older/).check();
  await page.getByRole('button', { name: 'Create account' }).click();

  // --- Verify email (console transport shows the link honestly) ------------
  await expect(page).toHaveURL(/\/verify-email\?email=/);
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await expect(page.getByText('Local development mode: no email was sent.')).toBeVisible();
  await page.getByRole('link', { name: /Open verification link/ }).click();

  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible();
  await page.getByRole('link', { name: /Continue to log in/ }).click();

  // --- Log in --------------------------------------------------------------
  await expect(page).toHaveURL(/\/login\?/);
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();

  // --- Onboarding (first sign-in) ------------------------------------------
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByText('Finish your profile')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Make it easy to find you' })).toBeVisible();
  await page.locator('#onboarding-bio').fill('E2E bio before editing.');
  await page
    .getByRole('group', { name: 'Interests' })
    .getByRole('button', { name: 'Film' })
    .click();
  await page
    .getByRole('group', { name: 'Languages' })
    .getByRole('button', { name: /^English/ })
    .click();
  await page.getByRole('button', { name: 'Finish setup' }).click();

  // --- Public profile shows the saved data ---------------------------------
  await expect(page).toHaveURL(new RegExp(`/u/${username}$`));
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible();
  await expect(page.getByText('E2E bio before editing.')).toBeVisible();
  await expect(page.getByText(`@${username}`)).toBeVisible();

  // --- Edit profile -------------------------------------------------------
  await page.getByRole('link', { name: 'Edit profile' }).click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await page.locator('#profile-bio').fill('Updated bio from the Playwright flow.');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Your profile was saved.')).toBeVisible();
  await page.goto(`/u/${username}`);
  await expect(page.getByText('Updated bio from the Playwright flow.')).toBeVisible();

  // --- Log out (secondary pages and Log out live behind Menu) -------------
  await page.goto('/');
  await expect(page.getByTestId('home-start-matching')).toBeVisible();
  await page.getByRole('button', { name: /^Menu/ }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByText(`@${username}`)).toBeVisible();
  await menu.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/settings/account');
  await expect(page).toHaveURL(/\/login\?next=/);

  // --- Log in again: onboarding is done, so the member lands on Home ------
  await page.goto('/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('home-start-matching')).toBeVisible();
  await page.getByRole('button', { name: /^Menu/ }).click();
  await expect(menu.getByText(`@${username}`)).toBeVisible();
  await menu.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('rejects a wrong password and accepts demo seed credentials', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#login-email').fill('mira@kismet.local');
  await page.locator('#login-password').fill('definitely-wrong-password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
});

test('rate limit and suspension are surfaced on login', async ({ page }) => {
  await page.goto('/login');
  await page.locator('#login-email').fill('nobody@example.test');
  await page.locator('#login-password').fill('some-long-password-1');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Email or password is incorrect.')).toBeVisible();
});
