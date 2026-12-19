/**
 * Simulated document pipeline (plan section 12): extract, chunk, embed, index.
 *
 * Progress is a function of elapsed time, worked out whenever a document is read. There are
 * no timers, so it survives a page refresh the way the server's background job would.
 */
import type { Document, DocumentErrorCode, DocumentPassage, DocumentSearchResult, DocumentStage } from '@/api/types'
import { ATTACHMENT_SNIPPET, DOCUMENT_CITATIONS } from './fixtures'

export const MAX_FILE_BYTES = 25 * 1024 * 1024

export interface StoredDocument extends Document {
  /** Set while processing. `tickedAt` is null until the first read (used by the seed data). */
  job: { elapsedMs: number; tickedAt: number | null; chunksTotal: number } | null
}

const QUEUED_MS = 600
const EXTRACT_MS = 1500
const CHUNK_MS = 800
const embedMs = (chunks: number) => Math.min(8000, Math.max(1500, chunks * 25))

export const embeddingStartsAt = QUEUED_MS + EXTRACT_MS + CHUNK_MS

export const estimateChunks = (sizeBytes: number) => Math.min(600, Math.max(1, Math.ceil(sizeBytes / 2000)))

/** Stage and percentage after `elapsedMs` of work. Null once everything is done. */
export function progressAt(elapsedMs: number, chunksTotal: number): { stage: DocumentStage; percent: number; chunksDone?: number } | null {
  const total = embeddingStartsAt + embedMs(chunksTotal)
  if (elapsedMs >= total) return null
  const percent = Math.min(99, Math.floor((elapsedMs / total) * 100))
  if (elapsedMs < QUEUED_MS) return { stage: 'queued', percent }
  if (elapsedMs < QUEUED_MS + EXTRACT_MS) return { stage: 'extracting', percent }
  if (elapsedMs < embeddingStartsAt) return { stage: 'chunking', percent }
  return { stage: 'embedding', percent, chunksDone: Math.floor(((elapsedMs - embeddingStartsAt) / embedMs(chunksTotal)) * chunksTotal) }
}

const FAILURES: Record<DocumentErrorCode, string> = {
  NO_TEXT_FOUND: 'No text found. It may be a scanned image.',
  EXTRACTION_FAILED: 'This file couldn’t be read. It may be damaged.',
  EMBEDDING_UNAVAILABLE: 'Couldn’t reach the embedding model. Start Ollama, then retry.',
}

export function fail(doc: StoredDocument, code: DocumentErrorCode, now = Date.now()) {
  Object.assign(doc, {
    status: 'failed',
    stage: null,
    progress: null,
    job: null,
    errorCode: code,
    errorDetail: FAILURES[code],
    updatedAt: new Date(now).toISOString(),
  } satisfies Partial<StoredDocument>)
}

export function startProcessing(doc: StoredDocument, now = Date.now()) {
  Object.assign(doc, {
    status: 'processing',
    stage: 'queued',
    progress: { percent: 0 },
    chunkCount: null,
    errorCode: null,
    errorDetail: null,
    job: { elapsedMs: 0, tickedAt: now, chunksTotal: estimateChunks(doc.sizeBytes) },
    updatedAt: new Date(now).toISOString(),
  } satisfies Partial<StoredDocument>)
}

/** Brings a processing document up to date. Files with "scan" in the name have no text. */
export function advance(doc: StoredDocument, opts: { now?: number; delayScale: number; ollamaDown: boolean }) {
  const job = doc.job
  if (doc.status !== 'processing' || !job) return
  const now = opts.now ?? Date.now()
  const passed = now - (job.tickedAt ?? now)
  job.elapsedMs += opts.delayScale > 0 ? passed / opts.delayScale : Infinity
  job.tickedAt = now

  if (job.elapsedMs >= QUEUED_MS + EXTRACT_MS && /scan/i.test(doc.fileName)) return fail(doc, 'NO_TEXT_FOUND', now)
  if (job.elapsedMs >= embeddingStartsAt && opts.ollamaDown) return fail(doc, 'EMBEDDING_UNAVAILABLE', now)

  const at = progressAt(job.elapsedMs, job.chunksTotal)
  if (at) {
    doc.stage = at.stage
    doc.progress = { percent: at.percent, ...(at.chunksDone !== undefined ? { chunksDone: at.chunksDone, chunksTotal: job.chunksTotal } : {}) }
    return
  }
  Object.assign(doc, {
    status: 'ready',
    stage: null,
    progress: null,
    chunkCount: job.chunksTotal,
    job: null,
    updatedAt: new Date(now).toISOString(),
  } satisfies Partial<StoredDocument>)
}

/** The wire shape: everything except the mock's own bookkeeping. */
export function toDocument({ job: _job, ...doc }: StoredDocument): Document {
  return doc
}

const TYPES: Record<string, string> = { pdf: 'application/pdf', md: 'text/markdown', mdx: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain' }

/** The type from the extension, checked against the content. Null when it isn't supported. */
export function detectType(fileName: string, head: Uint8Array): string | null {
  const mime = TYPES[/\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '']
  if (!mime) return null
  const isPdf = new TextDecoder('latin1').decode(head.slice(0, 5)) === '%PDF-'
  if (mime === 'application/pdf') return isPdf ? mime : null
  // A renamed binary: text files never contain NUL bytes.
  return isPdf || head.includes(0) ? null : mime
}

/**
 * The mock doesn't read files, so each has one fixed passage. "Meaning" finds all of them, as a
 * real vector search does, and "words" those that share a word with the question.
 */
export function searchPassages(library: Document[], q: string, limit: number, byMeaning: boolean): DocumentSearchResult {
  const words = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
  const passages = library.map((d) => {
    const known = DOCUMENT_CITATIONS.find((c) => c.sourceId === d.id)
    const page = /^p\. (\d+)$/.exec(known?.locator ?? '')?.[1]
    const text = known?.snippet ?? ATTACHMENT_SNIPPET
    const inText = `${d.fileName} ${text}`.toLowerCase()
    return { d, text, page: page ? Number(page) : null, heading: known && !page ? known.locator : null, hits: words.filter((w) => inText.includes(w)).length }
  })
  const ranked = passages.toSorted((a, b) => b.hits - a.hits)
  const items = ranked.flatMap((p, i): DocumentPassage[] => {
    const wordRank = p.hits > 0 ? i + 1 : null
    const meaningRank = byMeaning ? i + 1 : null
    if (wordRank === null && meaningRank === null) return []
    // Like the real model: close together, whether the passage fits or not.
    const similarity = meaningRank ? Math.round((0.58 - 0.03 * i + (p.hits > 0 ? 0.05 : 0)) * 100) / 100 : null
    const score = [meaningRank, wordRank].reduce<number>((sum, rank) => sum + (rank ? 1 / (60 + rank) : 0), 0)
    return [{ documentId: p.d.id, fileName: p.d.fileName, chunkIndex: 0, page: p.page, heading: p.heading, text: p.text, score, similarity, meaningRank, wordRank }]
  })
  return { items: items.slice(0, limit), byMeaning }
}
