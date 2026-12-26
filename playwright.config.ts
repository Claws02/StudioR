import { defineConfig, devices } from 'playwright/test';

const pad = { ...devices['iPad Pro 11 landscape'], viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 };
const chromium = process.env.CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } : { launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } };
/** Runs the built site as an iPad would see it. WebKit is Safari's engine but not Safari on an iPad: see docs/testing/README.md. */
export default defineConfig({
  testDir: 'tests/browser', timeout: 60_000, expect: { timeout: 15_000 }, workers: process.env.CI ? 2 : 3, retries: 0, reporter: [['list']],
  use: { baseURL: 'http://localhost:4174', screenshot: 'only-on-failure' },
  webServer: { command: 'npx vite preview --port 4174 --strictPort', url: 'http://localhost:4174', reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'chromium', use: { ...pad, defaultBrowserType: 'chromium', ...chromium } },
    { name: 'webkit', use: pad },
    { name: 'phone', grep: /@small/, use: { ...devices['iPhone 15'], defaultBrowserType: 'chromium', ...chromium } },
  ],
});
