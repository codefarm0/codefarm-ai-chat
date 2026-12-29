/**
 * Simulator settings, chosen in the dev toolbar and read by the mock handlers.
 * Persisted to localStorage (per-browser convenience only), so Playwright can preset them.
 */
export const SCENARIOS = {
  normal: 'Normal answer',
  reasoning: 'Reasoning, then answer',
  queued: 'Queued behind another answer',
  slow_first_token: 'Slow first token',
  tools: 'Web search tools + citations',
  documents: 'Answer from your files + citations',
  tool_failed: 'Tool fails, answer continues',
  approval: 'Tool needs approval',
  approval_expires: 'Tool approval expires (5 s)',
  drop_connection: 'Connection drops mid-answer',
  interrupted: 'Server restarts mid-answer',
  model_unavailable: 'Ollama not running',
  truncated: 'Prompt cut by Ollama (Under the hood)',
  length: 'Hits the output limit',
  diagram: 'Answer with a Mermaid diagram',
  diagram_invalid: 'Answer with a broken diagram',
  context_too_large: 'Message too large (413)',
  model_busy: 'Too many answers waiting (503)',
} as const

export type ScenarioId = keyof typeof SCENARIOS

export interface MockSettings {
  scenario: ScenarioId
  /** Health reports Ollama down and every generation fails with MODEL_UNAVAILABLE */
  ollamaDown: boolean
  /** Multiplies every simulated delay. 0 = instant (tests), 1 = realistic, 3 = slow */
  delayScale: number
}

const KEY = 'codefarm.mock.settings'
const defaults: MockSettings = { scenario: 'normal', ollamaDown: false, delayScale: 1 }

let current: MockSettings = load()
const listeners = new Set<() => void>()

function load(): MockSettings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    if (raw) {
      const parsed = { ...defaults, ...JSON.parse(raw) } as MockSettings
      if (parsed.scenario in SCENARIOS) return parsed
    }
  } catch {
    // storage unavailable: use defaults
  }
  return { ...defaults }
}

export function getMockSettings(): MockSettings {
  return current
}

export function setMockSettings(patch: Partial<MockSettings>) {
  current = { ...current, ...patch }
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(current))
  } catch {
    // ignore
  }
  listeners.forEach((l) => l())
}

export function subscribeMockSettings(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetMockSettings() {
  setMockSettings(defaults)
}
