import { defineConfig } from '@playwright/test';

const PORT = 5399;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 15_000,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // CI installs Playwright's own Chromium. Here the installed Chrome saves
    // downloading another browser.
    channel: process.env.CI ? undefined : 'chrome',
    contextOptions: { reducedMotion: 'reduce' },
  },
  webServer: {
    command: 'node --import tsx e2e/server.ts',
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}`,
  },
});
