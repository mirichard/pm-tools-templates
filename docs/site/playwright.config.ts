import { defineConfig, devices } from '@playwright/test';

const port = 4329;

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${port}`, headless: true },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Chromium-based mobile emulation (viewport, touch, DPR, UA); not a physical device.
    { name: 'mobile', use: { ...devices['Pixel 7'] } }
  ],
  webServer: {
    // Deployment-equivalent artifact: Astro site plus the guided editor under customize/, as in build-deploy-site.yml.
    command: `astro build --outDir .test-dist && (cd ../.. && CHANGELOG_OUTPUT_DIR=docs/site/.test-dist/changelog node scripts/generate-changelogs.mjs) && npm --prefix ../../demos/288-template-customization run build:pages -- "$PWD/.test-dist/customize" && node tests/serve-static.mjs .test-dist ${port}`,
    port,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI
  }
});
