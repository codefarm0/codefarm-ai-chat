/**
 * Phase C replaces the mock one feature at a time. `VITE_API_REAL` lists the features served
 * by Spring Boot, for example "system,auth"; the mock answers everything else.
 */
import { http, passthrough } from 'msw'

interface Feature {
  /** First path segments under /api/v1 that belong to this feature. */
  paths: string[]
  /** Features whose data it refers to, so they must be real as well. */
  needs: string[]
}

export const FEATURES: Record<string, Feature> = {
  system: { paths: ['health'], needs: [] },
  auth: { paths: ['auth'], needs: [] },
  chat: { paths: ['conversations', 'messages', 'generations', 'models'], needs: ['auth'] },
  settings: { paths: ['settings'], needs: ['auth', 'chat'] },
  account: { paths: ['usage', 'account'], needs: ['auth', 'chat', 'settings'] },
  documents: { paths: ['documents'], needs: ['chat'] },
  projects: { paths: ['projects'], needs: ['chat', 'documents'] },
  tools: { paths: ['tools', 'tool-executions'], needs: ['chat'] },
  memories: { paths: ['memories'], needs: ['chat', 'settings'] },
  assistants: { paths: ['assistants'], needs: ['chat'] },
}

/** Reads the list, and refuses one that would mix real and mock ids. */
export function parseRealFeatures(value: string | undefined): string[] {
  const list = [...new Set((value ?? '').split(',').map((f) => f.trim()).filter(Boolean))]
  for (const name of list) {
    const feature = FEATURES[name]
    if (!feature) throw new Error(`VITE_API_REAL: unknown feature "${name}". Use: ${Object.keys(FEATURES).join(', ')}.`)
    const missing = feature.needs.filter((n) => !list.includes(n))
    if (missing.length > 0) throw new Error(`VITE_API_REAL: "${name}" also needs ${missing.join(', ')}.`)
  }
  return list
}

/** Must come before the mock's handlers: the first match wins. */
export const passthroughHandlers = (features: string[]) =>
  features.flatMap((f) => FEATURES[f]!.paths).map((path) => http.all(new RegExp(`/api/v1/${path}(/|$)`), () => passthrough()))
