import { defineConfig, devices } from '@playwright/test'

/**
 * Journeys against the real Spring Boot API. It runs on its own port with its own empty
 * Postgres in Docker and a stand-in for Ollama, so neither your data nor a running `pnpm api:dev` is touched.
 */
const API = 'http://localhost:8091'
const WEB = 'http://localhost:5174'

export default defineConfig({
  testDir: './e2e-real',
  // All answers share one model and wait for each other, so tests in parallel would hold each other up.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: WEB, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: './gradlew bootTestRun --console=plain',
      cwd: '../codefarm-ai-backend',
      url: `${API}/api/v1/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      env: { API_PORT: '8091' },
    },
    {
      command: 'pnpm exec vite --port 5174',
      url: WEB,
      reuseExistingServer: false,
      env: { API_URL: API, VITE_API_MOCK: 'true', VITE_API_REAL: 'system,auth,chat,settings,documents,projects,tools,memories,assistants' },
    },
  ],
})
