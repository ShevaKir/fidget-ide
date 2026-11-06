import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  reporter: 'list',
  forbidOnly: !!process.env['CI'],
  // Shared CI machines sometimes fail to start Electron on the first try.
  retries: process.env['CI'] ? 1 : 0,
});
