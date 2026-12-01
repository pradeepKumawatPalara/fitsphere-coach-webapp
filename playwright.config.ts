import { defineConfig, devices } from '@playwright/test'

// End-to-end tests in a real browser (CLAUDE.md: "Playwright for E2E"). They run the real web app on its own
// dev server (port 5199, so it never clashes with `npm run dev`) against a STAND-IN for the API and for
// Supabase sign-in: e2e/support/fake-api.ts answers the requests the app makes, in the shape of the real API.
// So they prove the screens work in a browser (layout, scrolling, keyboard, dialogs, flows); they do not prove
// the API or the database, which have their own tests in api/test.
//
//   npm run test:e2e              run them (starts the dev server itself)
//   npx playwright show-report    open the last report; screenshots are in test-results/screenshots
const PORT = 5199

export default defineConfig({
  testDir: './e2e',
  // This machine is slow when it is busy: generous waits, one test at a time.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // the app is drawn for a wide screen; tests set their own sizes where it matters
    viewport: { width: 1440, height: 900 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // --bypass-lock: Vite refuses a second dev server for the same project, and a developer usually has
    // `npm run dev` open on port 5173. This one is separate (own port, own addresses) and leaves that alone.
    command: `npm run dev -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
    // public settings only; the addresses are never contacted (the tests answer for them)
    env: {
      VITE_APP_ENV: 'development',
      VITE_API_BASE_URL: 'http://api.e2e.test',
      VITE_SUPABASE_URL: 'https://project.supabase.test',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_e2e',
    },
  },
})
