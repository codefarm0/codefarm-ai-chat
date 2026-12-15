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
    // For every request the mock doesn't answer. Override with API_URL if 8090 is taken.
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:8090' } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
