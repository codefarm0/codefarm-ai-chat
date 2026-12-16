import { describe, expect, it } from 'vitest'
import type { ContextManifest, Generation } from '@/api/types'
import { compactTokens, compactWindow, layerDetail, phases, promptTokens, segments } from './describe'

const manifest: ContextManifest = {
  contextWindow: 1000,
  estimatedPromptTokens: 400,
  reservedOutputTokens: 250,
  layers: [
    { kind: 'system_instructions', tokens: 100 },
    { kind: 'recent_messages', tokens: 300, included: 4, available: 6 },
    { kind: 'summary', tokens: 0 },
  ],
}

describe('context', () => {
  it('turns layers into bar segments and skips empty ones', () => {
    expect(segments(manifest).map((s) => [s.key, s.percent])).toEqual([['system_instructions', 10], ['recent_messages', 30], ['reserved', 25]])
  })

  it('never draws past the end of the window', () => {
    const total = segments({ ...manifest, reservedOutputTokens: 5000 }).reduce((n, s) => n + s.percent, 0)
    expect(total).toBe(100)
  })

  it('describes each layer', () => {
    expect(layerDetail(manifest.layers[0]!, 'system/general@v3')).toBe('general@v3')
    expect(layerDetail(manifest.layers[1]!)).toBe('4 of 6')
    expect(layerDetail(manifest.layers[2]!)).toBe('not needed yet')
    expect(layerDetail({ kind: 'summary', tokens: 900, included: 24 })).toBe('of 24 messages')
    expect(layerDetail({ kind: 'document_passages', tokens: 0, included: 0 })).toBe('none used')
    expect(layerDetail({ kind: 'document_passages', tokens: 530, included: 1 })).toBe('1 passage')
  })

  it('prefers the counted tokens over the estimate', () => {
    expect(promptTokens({ contextManifest: manifest, usage: null })).toBe(400)
    expect(promptTokens({ contextManifest: manifest, usage: { promptTokens: 410, completionTokens: 1 } })).toBe(410)
    expect([compactTokens(6104), compactTokens(812), compactWindow(16384)]).toEqual(['6.1K', '812', '16K'])
  })
})

it('splits the total time into phases that add up', () => {
  const g = {
    queuedAt: '2026-12-15T10:00:00.000Z',
    startedAt: '2026-12-15T10:00:02.000Z',
    usage: { promptTokens: 1, completionTokens: 1, timeToFirstTokenMs: 1800, totalDurationMs: 24_100 },
  } as Generation
  expect(phases(g).map((p) => p.ms)).toEqual([2000, 1800, 22_300])
  expect(phases({ ...g, startedAt: null, usage: null })).toEqual([])
})
