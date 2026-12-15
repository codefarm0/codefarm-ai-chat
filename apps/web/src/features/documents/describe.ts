import type { Document, DocumentStage } from '@/api/types'

export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const ACCEPT = '.pdf,.md,.markdown,.txt'

const STAGES: Record<DocumentStage, string> = {
  queued: 'Waiting to start',
  extracting: 'Reading the text',
  chunking: 'Splitting into chunks',
  embedding: 'Embedding chunks',
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

/** The line under the file name. */
export function describeDocument(d: Document): string {
  if (d.status === 'failed') return d.errorDetail ?? 'This file couldn’t be processed.'
  if (d.status === 'processing') {
    const stage = STAGES[d.stage ?? 'queued']
    const p = d.progress
    return p?.chunksTotal ? `${stage} · ${p.chunksDone ?? 0} of ${p.chunksTotal}` : stage
  }
  return [d.pageCount ? plural(d.pageCount, 'page') : null, d.chunkCount != null ? plural(d.chunkCount, 'chunk') : null].filter(Boolean).join(' · ') || formatBytes(d.sizeBytes)
}

export function summarize(documents: Document[]): string {
  const chunks = documents.reduce((sum, d) => sum + (d.chunkCount ?? 0), 0)
  return `${plural(documents.length, 'file')} · ${plural(chunks, 'chunk')}`
}

/** Quick checks before uploading. The server checks again, including the content. */
export function checkFile(file: Pick<File, 'name' | 'size'>): string | null {
  if (/\.(png|jpe?g|gif|webp|heic|svg)$/i.test(file.name)) return 'Images aren’t supported yet. Use a PDF, Markdown or text file.'
  if (!/\.(pdf|md|markdown|txt)$/i.test(file.name)) return 'Use a PDF, Markdown or text file.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_FILE_BYTES) return 'Files can be up to 25 MB.'
  return null
}

/** What changed between two polls, for screen readers. Only files that just finished. */
export function finishedSince(before: Document[], after: Document[]): string[] {
  const was = new Map(before.map((d) => [d.id, d.status]))
  return after
    .filter((d) => was.get(d.id) === 'processing' && d.status !== 'processing')
    .map((d) => (d.status === 'ready' ? `${d.fileName} is ready.` : `${d.fileName} failed. ${d.errorDetail ?? ''}`.trim()))
}
