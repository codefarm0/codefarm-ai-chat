/**
 * Saves the mock backend to localStorage so it survives a page refresh, the way the real
 * server outlives a browser tab. Saved: the whole in-memory db, plus the event log and
 * scenario of every generation still running. On load, those generations resume where they
 * stopped (see SimulatorEngine.start), so refresh-resume can be tested against the mock.
 */
import type { GenerationEvent } from '@/api/types'
import type { Db } from './db'
import type { SimulatorEngine } from './simulator/engine'

export const MOCK_DB_KEY = 'codefarm.mock.db'
/** Bump when the saved shape changes: older snapshots are dropped and the seed data returns. */
const VERSION = 4

export interface SavedRun {
  generationId: string
  key: string
  events: GenerationEvent[]
}

export interface MockSnapshot {
  v: typeof VERSION
  user: Db['user']
  signedIn: boolean
  models: Db['models']
  conversations: Array<[string, ReturnType<Db['conversations']['get']> & object]>
  messages: Array<[string, ReturnType<Db['messages']['get']> & object]>
  generations: Array<[string, ReturnType<Db['generations']['get']> & object]>
  projects: Array<[string, ReturnType<Db['projects']['get']> & object]>
  documents: Array<[string, ReturnType<Db['documents']['get']> & object]>
  settings: Db['settings']
  memories: Array<[string, ReturnType<Db['memories']['get']> & object]>
  assistants: Array<[string, ReturnType<Db['assistants']['get']> & object]>
  sends: Array<[string, ReturnType<Db['sends']['get']> & object]>
  runs: SavedRun[]
}

export function snapshot(db: Db, engine: SimulatorEngine): MockSnapshot {
  return {
    v: VERSION,
    user: db.user,
    signedIn: db.signedIn,
    models: db.models,
    conversations: [...db.conversations],
    messages: [...db.messages],
    generations: [...db.generations],
    projects: [...db.projects],
    documents: [...db.documents],
    settings: db.settings,
    memories: [...db.memories],
    assistants: [...db.assistants],
    sends: [...db.sends],
    runs: [...engine.runs.values()]
      .filter((run) => !run.done)
      .map((run) => ({ generationId: run.id, key: run.key, events: run.events })),
  }
}

export function toDb(s: MockSnapshot): Db {
  return {
    user: s.user,
    signedIn: s.signedIn,
    models: s.models,
    conversations: new Map(s.conversations),
    messages: new Map(s.messages),
    generations: new Map(s.generations),
    projects: new Map(s.projects),
    documents: new Map(s.documents),
    settings: s.settings,
    memories: new Map(s.memories),
    assistants: new Map(s.assistants),
    sends: new Map(s.sends),
  }
}

export function loadSnapshot(storage: Storage | undefined = globalThis.localStorage): MockSnapshot | undefined {
  try {
    const raw = storage?.getItem(MOCK_DB_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as MockSnapshot
    return parsed.v === VERSION ? parsed : undefined
  } catch {
    return undefined
  }
}

export function saveSnapshot(s: MockSnapshot, storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(MOCK_DB_KEY, JSON.stringify(s))
  } catch {
    // Storage full or unavailable: the mock keeps working in memory.
  }
}

export function clearSnapshot(storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.removeItem(MOCK_DB_KEY)
  } catch {
    // ignore
  }
}
