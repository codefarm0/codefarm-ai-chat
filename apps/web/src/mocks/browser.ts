import { setupWorker } from 'msw/browser'
import { createMockBackend, type MockBackend } from './handlers'
import { clearSnapshot, loadSnapshot, saveSnapshot, snapshot } from './persist'

declare global {
  interface Window {
    /** The running mock backend, for debugging in devtools and for Playwright. */
    __mock?: MockBackend
  }
}

const SAVE_INTERVAL_MS = 500
let saving = true

export async function startMockApi() {
  const backend = createMockBackend({ restore: loadSnapshot() })
  const worker = setupWorker(...backend.handlers)
  await worker.start({
    quiet: true,
    serviceWorker: { url: '/mockServiceWorker.js' },
    onUnhandledFrame({ frame, defaults }) {
      // Only API calls must be mocked; assets and HMR pass through silently.
      if (frame.protocol !== 'http') return
      const { request } = frame.data as { request: Request }
      if (new URL(request.url).pathname.startsWith('/api/')) defaults.warn()
    },
  })

  // Save regularly, and once more as the page goes away, so a refresh never loses an event
  // the client has already seen.
  const save = () => {
    if (saving) saveSnapshot(snapshot(backend.db, backend.engine))
  }
  setInterval(save, SAVE_INTERVAL_MS)
  window.addEventListener('pagehide', save)

  window.__mock = backend
  console.info('[mock] MSW mock API running. Set VITE_API_MOCK=false to use the real backend.')
}

/** Forgets the saved mock data and reloads with the seed data. */
export function resetMockData() {
  saving = false
  clearSnapshot()
  window.location.reload()
}
