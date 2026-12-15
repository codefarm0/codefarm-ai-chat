/**
 * Floating panel for steering the mock backend. Only rendered when VITE_API_MOCK=true,
 * and lazy-loaded so it never ships with the real backend.
 */
import { useQueryClient } from '@tanstack/react-query'
import { FlaskConical, X } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { queryKeys } from '@/api/queries'
import { cn } from '@/lib/utils'
import { parseRealFeatures } from './realFeatures'
import { getMockSettings, SCENARIOS, setMockSettings, subscribeMockSettings, type ScenarioId } from './settings'

const SPEEDS = [
  { value: 0.25, label: 'Fast (×4)' },
  { value: 1, label: 'Realistic' },
  { value: 3, label: 'Slow (÷3)' },
]

const REAL = parseRealFeatures(import.meta.env.VITE_API_REAL)

export function DevToolbar() {
  const settings = useSyncExternalStore(subscribeMockSettings, getMockSettings)
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()

  const label = 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'
  const field = 'h-9 w-full rounded-[var(--radius-control)] border border-border bg-surface px-2 text-sm'

  return (
    <div className="fixed top-[76px] right-3 z-30 font-sans md:top-auto md:bottom-3" data-testid="dev-toolbar">
      {open ? (
        <section
          aria-label="Mock API controls"
          className="w-72 space-y-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-lg"
        >
          <header className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <FlaskConical className="size-4 text-primary" aria-hidden /> Mock API
            </h2>
            <button
              type="button"
              aria-label="Close mock controls"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" aria-hidden />
            </button>
          </header>

          <label className="block space-y-1">
            <span className={label}>Next answer</span>
            <select
              className={field}
              value={settings.scenario}
              onChange={(e) => setMockSettings({ scenario: e.target.value as ScenarioId })}
            >
              {Object.entries(SCENARIOS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className={label}>Speed</span>
            <select
              className={field}
              value={settings.delayScale}
              onChange={(e) => setMockSettings({ delayScale: Number(e.target.value) })}
            >
              {SPEEDS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-[var(--primary)]"
              checked={settings.ollamaDown}
              disabled={REAL.includes('system')}
              onChange={(e) => {
                setMockSettings({ ollamaDown: e.target.checked })
                void queryClient.invalidateQueries({ queryKey: queryKeys.health })
              }}
            />
            Ollama not running
          </label>

          {REAL.length > 0 && <p className="text-xs text-muted-foreground">Served by Spring Boot: {REAL.join(', ')}</p>}

          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Data is saved in this browser.</p>
            <button
              type="button"
              onClick={() => void import('./browser').then((m) => m.resetMockData())}
              className="h-8 rounded-md border border-border px-2 text-xs font-medium hover:bg-muted"
            >
              Reset data
            </button>
          </div>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={`Mock: ${SCENARIOS[settings.scenario]}`}
          className={cn(
            'flex h-9 items-center gap-2 rounded-full border border-border bg-surface px-3 text-xs font-medium shadow-md hover:bg-muted',
          )}
        >
          <FlaskConical className="size-4 text-primary" aria-hidden />
          <span className="sr-only">Mock: {SCENARIOS[settings.scenario]}</span>
        </button>
      )}
    </div>
  )
}
