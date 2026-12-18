import { defineConfig } from '@playwright/test';

/**
 * Browser end-to-end test. `globalSetup` boots a throwaway embedded PostgreSQL,
 * runs migrations + seed, and starts the API (port 4000) and web dev server
 * (port 3000) with the console email transport. No Docker, no external accounts.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
