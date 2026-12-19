import { describe, expect, it } from 'vitest'
import type { Document } from '@/api/types'
import { checkFile, describeDocument, folderFiles, MAX_FOLDER_FILES, finishedSince, formatBytes, summarize, describeRanks, formatSimilarity, isMeaningOnly, locatePassage } from './describe'

const doc = (patch: Partial<Document>): Document => ({
  id: 'd1',
  scope: 'library',
  projectId: null,
  conversationId: null,
  fileName: 'a.pdf',
  mimeType: 'application/pdf',
  sizeBytes: 2048,
  status: 'ready',
  createdAt: '',
  updatedAt: '',
  ...patch,
})

describe('describeDocument', () => {
  it('covers every status', () => {
    expect(describeDocument(doc({ pageCount: 214, chunkCount: 388 }))).toBe('214 pages · 388 chunks')
    expect(describeDocument(doc({ chunkCount: 1 }))).toBe('1 chunk')
    expect(describeDocument(doc({}))).toBe('2 KB')
    expect(describeDocument(doc({ status: 'processing', stage: 'embedding', progress: { percent: 62, chunksDone: 140, chunksTotal: 226 } }))).toBe('Embedding chunks · 140 of 226')
    expect(describeDocument(doc({ status: 'processing', stage: 'extracting', progress: { percent: 10 } }))).toBe('Reading the text')
    expect(describeDocument(doc({ status: 'failed', errorDetail: 'No text found.' }))).toBe('No text found.')
  })
})

it('summarizes files and chunks', () => {
  expect(summarize([doc({ chunkCount: 1000 }), doc({ chunkCount: 12 })])).toBe('2 files · 1,012 chunks')
  expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB')
})

it('checks type and size before uploading', () => {
  expect(checkFile({ name: 'notes.MD', size: 10 })).toBeNull()
  expect(checkFile({ name: 'notes.docx', size: 10 })).toContain('PDF')
  expect(checkFile({ name: 'diagram.PNG', size: 10 })).toContain('Images aren’t supported yet')
  expect(checkFile({ name: 'notes.md', size: 0 })).toContain('empty')
  expect(checkFile({ name: 'notes.md', size: 26 * 1024 * 1024 })).toContain('25 MB')
})

it('announces only files that just finished', () => {
  const before = [doc({ id: '1', status: 'processing' }), doc({ id: '2', status: 'processing' }), doc({ id: '3' })]
  const after = [doc({ id: '1' }), doc({ id: '2', status: 'failed', errorDetail: 'No text found.' }), doc({ id: '3' }), doc({ id: '4' })]
  expect(finishedSince(before, after)).toEqual(['a.pdf is ready.', 'a.pdf failed. No text found.'])
})

it('says where a passage is, and why it was found', () => {
  expect(locatePassage({ page: 3, heading: null })).toBe('Page 3')
  expect(locatePassage({ page: null, heading: 'Setup > Ports' })).toBe('Setup > Ports')
  expect(locatePassage({ page: null, heading: null })).toBe('')
  expect(describeRanks({ meaningRank: 1, wordRank: 3 })).toBe('Meaning #1 · Words #3')
  expect(describeRanks({ meaningRank: null, wordRank: 2 })).toBe('Words #2')
})

it('marks passages that share no word with the question', () => {
  expect(isMeaningOnly({ meaningRank: 1, wordRank: null })).toBe(true)
  expect(isMeaningOnly({ meaningRank: 1, wordRank: 4 })).toBe(false)
  expect(isMeaningOnly({ meaningRank: null, wordRank: 2 })).toBe(false)
  expect(formatSimilarity(0.5449)).toBe('Similarity 0.54')
})

describe('folderFiles', () => {
  const file = (webkitRelativePath: string) => ({ name: webkitRelativePath.split('/').pop()!, webkitRelativePath })

  it('keeps Markdown with its path inside the folder, sorted', () => {
    const { picked, skipped } = folderFiles([
      file('content/spring-ai/rag.mdx'),
      file('content/README.md'),
      file('content/notes.markdown'),
      file('content/images/diagram.png'),
      file('content/.git/HEAD.md'),
      file('content/app/node_modules/pkg/readme.md'),
      file('content/book.pdf'),
    ])
    expect(picked.map((f) => f.path)).toEqual(['notes.markdown', 'README.md', 'spring-ai/rag.mdx'])
    expect(skipped).toBe(4)
  })

  it('imports up to the limit', () => {
    const many = Array.from({ length: MAX_FOLDER_FILES + 5 }, (_, i) => file(`c/${String(i).padStart(3, '0')}.md`))
    const { picked, skipped } = folderFiles(many)
    expect(picked).toHaveLength(MAX_FOLDER_FILES)
    expect(skipped).toBe(5)
  })

  it('accepts MDX as a single file too', () => {
    expect(checkFile({ name: 'lesson.mdx', size: 10 })).toBeNull()
  })
})
