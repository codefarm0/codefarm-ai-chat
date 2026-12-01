import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { msw } from 'msw/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // worker-only: the plugin serves mockServiceWorker.js; we start the worker ourselves
  // with setupWorker so the mock can be switched off with VITE_API_MOCK=false.
  plugins: [react(), tailwindcss(), msw({ mode: 'worker-only' })],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Used when the mock is off. Spring Boot runs on 8080 from Milestone 0.
    proxy: { '/api': { target: 'http://localhost:8080' } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
