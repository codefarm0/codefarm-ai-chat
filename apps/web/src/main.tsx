import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { initTheme } from './stores/theme'
import './styles/index.css'

const MOCK_API = import.meta.env.VITE_API_MOCK === 'true'

async function bootstrap() {
  initTheme()
  if (MOCK_API) {
    // Dynamic import keeps MSW and the simulator out of the bundle when the mock is off.
    const { startMockApi } = await import('./mocks/browser')
    await startMockApi()
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App mock={MOCK_API} />
    </StrictMode>,
  )
}

void bootstrap()
