import { describe, expect, it } from 'vitest'
import { advance, detectType, estimateChunks, progressAt, startProcessing, type StoredDocument } from './documents'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('detectType', () => {
  it('checks the content as well as the extension', () => {
    expect(detectType('a.PDF', bytes('%PDF-1.7'))).toBe('application/pdf')
    expect(detectType('a.pdf', bytes('hello'))).toBeNull()
    expect(detectType('a.md', bytes('%PDF-1.7'))).toBeNull()
    expect(detectType('a.txt', new Uint8Array([77, 90, 0]))).toBeNull()
    expect(detectType('a.markdown', bytes('# Hi'))).toBe('text/markdown')
    expect(detectType('noextension', bytes('hi'))).toBeNull()
  })
})

describe('progress', () => {
  it('only moves forward, through every stage, then ends', () => {
    const steps = Array.from({ length: 200 }, (_, i) => progressAt(i * 50, 100))
    const live = steps.filter((s) => s !== null)
    expect([...new Set(live.map((s) => s.stage))]).toEqual(['queued', 'extracting', 'chunking', 'embedding'])
    live.forEach((s, i) => expect(s.percent).toBeGreaterThanOrEqual(live[i - 1]?.percent ?? 0))
    expect(steps.at(-1)).toBeNull()
  })

  it('keeps chunk estimates in range', () => {
    expect(estimateChunks(1)).toBe(1)
    expect(estimateChunks(10_000)).toBe(5)
    expect(estimateChunks(25_000_000)).toBe(600)
  })

  it('a document nobody has read yet does not move until the first read', () => {
    const doc = { fileName: 'a.md', sizeBytes: 10, status: 'processing' } as StoredDocument
    startProcessing(doc, 0)
    doc.job!.tickedAt = null
    advance(doc, { now: 1_000_000, delayScale: 1, ollamaDown: false })
    expect(doc.status).toBe('processing')
    advance(doc, { now: 1_100_000, delayScale: 1, ollamaDown: false })
    expect(doc).toMatchObject({ status: 'ready', chunkCount: 1, progress: null })
  })
})
