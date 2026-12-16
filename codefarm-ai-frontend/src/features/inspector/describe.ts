/** Turns a generation's recorded metadata into the words and numbers the panel shows. */
import type { ContextLayer, ContextLayerKind, ContextManifest, Generation } from '@/api/types'

export const formatTokens = (n: number) => n.toLocaleString('en-US')
/** 6104 → 6.1K, 16384 → 16K. Context windows are counted in units of 1,024. */
export const compactTokens = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`)
export const compactWindow = (n: number) => `${Math.round(n / 1024)}K`

export const LAYERS: Record<ContextLayerKind, { name: string; swatch: string; unit?: [string, string] }> = {
  system_instructions: { name: 'System instructions', swatch: 'bg-layer-1' },
  custom_instructions: { name: 'Custom instructions', swatch: 'bg-layer-2', unit: ['block', 'blocks'] },
  project_instructions: { name: 'Project instructions', swatch: 'bg-layer-6', unit: ['block', 'blocks'] },
  current_request: { name: 'Your message and tools', swatch: 'bg-layer-7' },
  recent_messages: { name: 'Recent messages', swatch: 'bg-layer-3' },
  document_passages: { name: 'Document passages', swatch: 'bg-layer-4', unit: ['passage', 'passages'] },
  memories: { name: 'Memories', swatch: 'bg-layer-5', unit: ['relevant', 'relevant'] },
  summary: { name: 'Summary', swatch: 'bg-layer-empty' },
}

export function layerDetail(layer: ContextLayer, promptVersion?: string | null): string {
  if (layer.kind === 'system_instructions') return promptVersion?.replace(/^system\//, '') ?? ''
  if (layer.kind === 'summary') {
    if (layer.tokens === 0) return 'not needed yet'
    return layer.included ? `of ${layer.included} ${layer.included === 1 ? 'message' : 'messages'}` : ''
  }
  if (layer.included === undefined) return ''
  if (layer.available !== undefined) return layer.available === 0 ? 'none yet' : `${layer.included} of ${layer.available}`
  if (layer.included === 0) return 'none used'
  const unit = LAYERS[layer.kind].unit
  return unit ? `${layer.included} ${unit[layer.included === 1 ? 0 : 1]}` : String(layer.included)
}

/** Prompt tokens as counted by the runtime when known, otherwise the estimate. */
export const promptTokens = (g: Pick<Generation, 'usage' | 'contextManifest'>) =>
  g.usage?.promptTokens ?? g.contextManifest?.estimatedPromptTokens ?? null

/** Bar segments as a percentage of the window, clipped so they never overflow it. */
export function segments(manifest: ContextManifest): Array<{ key: string; percent: number; className: string }> {
  let left = 100
  const take = (tokens: number) => {
    const percent = Math.min(left, (tokens / manifest.contextWindow) * 100)
    left -= percent
    return percent
  }
  return [
    ...manifest.layers.map((l) => ({ key: l.kind, percent: take(l.tokens), className: LAYERS[l.kind].swatch })),
    { key: 'reserved', percent: take(manifest.reservedOutputTokens), className: 'hatch' },
  ].filter((s) => s.percent > 0)
}

export interface Phase {
  name: string
  ms: number
}

/** Where the time went. Null for phases the server hasn't recorded. */
export function phases(g: Generation): Phase[] {
  const list: Phase[] = []
  if (g.startedAt) list.push({ name: 'Waiting in the queue', ms: Math.max(0, Date.parse(g.startedAt) - Date.parse(g.queuedAt)) })
  const first = g.usage?.timeToFirstTokenMs
  if (first !== undefined) list.push({ name: 'Reading the prompt', ms: first })
  if (first !== undefined && g.usage?.totalDurationMs !== undefined) list.push({ name: 'Writing the answer', ms: Math.max(0, g.usage.totalDurationMs - first) })
  return list
}
