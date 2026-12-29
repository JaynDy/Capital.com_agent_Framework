// Playwright config for the capital.com retests.
// workers <= 2 and no retries: a retry can hide a real bug.
//
// Browser: Playwright 1.66 has no bundled Chromium for macOS 13, so by default
// we use the installed Google Chrome (channel "chrome").
// Set PW_CHANNEL=chromium to use the bundled Chromium where it is supported.

import { defineConfig, devices } from '@playwright/test';

const channel = process.env.PW_CHANNEL || 'chrome';
const channelOption = channel === 'chromium' ? {} : { channel };

export default defineConfig({
  testDir: './tests',
  globalSetup: './src/global-setup.js',
  outputDir: './results/test-output',
  workers: 2,
  retries: 0,
  fullyParallel: false,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: './results/html-report' }],
    ['allure-playwright', { resultsDir: './allure-results' }],
  ],
  use: {
    baseURL: 'https://capital.com',
    // Traces make the Allure report hundreds of MB, so they are kept only locally.
    trace: process.env.CI ? 'off' : 'retain-on-failure',
    screenshot: 'off', // the harness takes its own full-page screenshot
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
  },
  projects: [
    {
      name: 'desktop-chromium',
      testIgnore: /mob-[^/]*\.spec\.js$/,
      // No device preset: its user agent says Windows. The real Chrome user agent is used.
      use: { browserName: 'chromium', ...channelOption, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    },
    {
      // Mobile emulation, landscape, width 767 px (precondition of Mob bugs:
      // "Landscape device mode, maximum screen resolution is 767 pixels").
      // This is emulation in Chrome, not a real device.
      name: 'mobile-landscape',
      testMatch: /mob-[^/]*\.spec\.js$/,
      use: {
        ...channelOption,
        browserName: 'chromium',
        viewport: { width: 767, height: 360 },
        isMobile: true,
        hasTouch: true,
        userAgent: devices['Pixel 7'].userAgent,
        deviceScaleFactor: 2,
      },
    },
  ],
});
