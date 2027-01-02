import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const local = '/opt/pw-browsers/chromium';
// The full browser, not Playwright's smaller headless one, which has no microphone or camera.
export default defineConfig({
  testDir: 'e2e', timeout: 240_000, workers: 1, retries: 0, reporter: [['list']],
  use: { baseURL: 'http://localhost:8788', locale: 'en-IN', timezoneId: 'Asia/Kolkata', actionTimeout: 10_000, ...(existsSync(local) ? {} : { channel: 'chromium' }), launchOptions: { args: ['--use-fake-device-for-media-stream'], ...(existsSync(local) ? { executablePath: local } : {}) } },
  // The real Workers runtime with a throwaway database, all switches on, and codes that exist only for tests.
  webServer: { command: 'rm -rf .wrangler/e2e && npx vite build && npx wrangler dev --port 8788 --persist-to .wrangler/e2e --var APP_KEY:' + 'ab'.repeat(32) + ' --var SIGNUP_CODE:TEST-CODE --var ADMIN_CODE:test-admin --var LIVE_LOCATION:on --var EVIDENCE_UPLOADS:on --var VISION_EVENTS:on --var PHONE_ALERTS:on --var PLACE_SEARCH:on --var ROOM_MONITOR:on', url: 'http://localhost:8788/api/health', timeout: 90_000, reuseExistingServer: false },
});
