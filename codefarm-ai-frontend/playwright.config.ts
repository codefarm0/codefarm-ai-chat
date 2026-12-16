import { defineConfig, devices } from '@playwright/test'

/** Its own port and server: a running `pnpm dev:hybrid` on 5173 would send these tests to the real backend. */
const WEB = 'http://localhost:5175'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: WEB,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'pnpm exec vite --port 5175 --strictPort',
    url: WEB,
    reuseExistingServer: false,
    env: { VITE_API_MOCK: 'true', VITE_API_REAL: '' },
  },
})
