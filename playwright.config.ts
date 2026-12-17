import { defineConfig } from '@playwright/test';

const port = Number(process.env.PORT ?? 4173);

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  reporter: 'list',
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build:pages && npm run preview:pages',
    url: `http://127.0.0.1:${port}/ff-land-plan/`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
