import type { Document, DocumentPassage, DocumentStage } from '@/api/types'

export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const ACCEPT = '.pdf,.md,.mdx,.markdown,.txt'
/** The most files one folder import uploads. */
export const MAX_FOLDER_FILES = 200
const MARKDOWN = /\.(md|mdx|markdown)$/i
/** Folders that hold tools, not notes. */
const SKIPPED_FOLDER = /^(\..*|node_modules)$/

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
  if (!/\.(pdf|md|mdx|markdown|txt)$/i.test(file.name)) return 'Use a PDF, Markdown or text file.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > MAX_FILE_BYTES) return 'Files can be up to 25 MB.'
  return null
}

export interface FolderFile {
  file: File
  /** Where it is inside the chosen folder, for example `kafka/consumers.md`. Becomes its name. */
  path: string
}

/**
 * The Markdown files of a chosen folder, with their paths inside it. Hidden folders and
 * node_modules are left out, and so is everything past the limit.
 */
export function folderFiles(files: Pick<File, 'name' | 'webkitRelativePath'>[]): { picked: FolderFile[]; skipped: number } {
  const markdown = files
    .map((file) => {
      const parts = (file.webkitRelativePath || file.name).split('/')
      // The first part is the chosen folder itself.
      const inside = parts.length > 1 ? parts.slice(1) : parts
      return { file: file as File, path: inside.join('/'), folders: inside.slice(0, -1) }
    })
    .filter((f) => MARKDOWN.test(f.path) && !f.folders.some((folder) => SKIPPED_FOLDER.test(folder)) && f.path.length <= 255)
    .sort((a, b) => a.path.localeCompare(b.path))
  const picked = markdown.slice(0, MAX_FOLDER_FILES).map(({ file, path }) => ({ file, path }))
  return { picked, skipped: files.length - picked.length }
}

/** What changed between two polls, for screen readers. Only files that just finished. */
export function finishedSince(before: Document[], after: Document[]): string[] {
  const was = new Map(before.map((d) => [d.id, d.status]))
  return after
    .filter((d) => was.get(d.id) === 'processing' && d.status !== 'processing')
    .map((d) => (d.status === 'ready' ? `${d.fileName} is ready.` : `${d.fileName} failed. ${d.errorDetail ?? ''}`.trim()))
}

/** Where in its file a passage is. Empty if the format has neither pages nor headings. */
export const locatePassage = (p: Pick<DocumentPassage, 'page' | 'heading'>): string =>
  [p.page ? `Page ${p.page}` : null, p.heading].filter(Boolean).join(' · ')

/** Found by meaning alone: near the question, but sharing none of its words. */
export const isMeaningOnly = (p: Pick<DocumentPassage, 'meaningRank' | 'wordRank'>): boolean => p.meaningRank !== null && p.wordRank === null

/** Two decimals: the model puts most texts between 0.4 and 0.7, so more would suggest a precision it hasn't. */
export const formatSimilarity = (similarity: number): string => `Similarity ${similarity.toFixed(2)}`

/** Why a passage was found, for example "Meaning #1 · Words #3". */
export const describeRanks = (p: Pick<DocumentPassage, 'meaningRank' | 'wordRank'>): string =>
  [p.meaningRank ? `Meaning #${p.meaningRank}` : null, p.wordRank ? `Words #${p.wordRank}` : null].filter(Boolean).join(' · ')
