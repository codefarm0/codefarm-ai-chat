/** F3: projects, documents, citations, tools and Under the hood, at desktop and phone sizes. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { DOC_NOTES_ID, STREAM_ANSWER } from '../src/mocks/fixtures'
import { expect, mockSettings, openConversation, openMenuIfNeeded, sendFromComposer, test, useToolbar } from './fixtures'

const answer = (page: Page) => page.getByTestId('assistant-message').last()
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Conversations' })
const isPhone = () => test.info().project.name === 'phone'
const row = (page: Page, name: string) => page.getByTestId('document-row').filter({ hasText: name })
const textFile = (name: string, text = '# Notes\n\nSome text.') => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })

async function expectCompleted(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 })
}

async function openProject(page: Page, name = 'Spring AI deep dive') {
  await openMenuIfNeeded(page)
  await sidebar(page).getByRole('link', { name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test.describe('projects', () => {
  test('create a project, start a chat in it, and find the chat on its page', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openMenuIfNeeded(page)
    await sidebar(page).getByRole('button', { name: 'New project' }).click()
    const dialog = page.getByRole('dialog', { name: 'New project' })
    await expect(dialog.getByLabel('Name')).toBeFocused()
    await dialog.getByRole('button', { name: 'Create project' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('A project needs a name.')
    await dialog.getByLabel('Name').fill('Kafka migration')
    await dialog.getByLabel('Instructions (optional)').fill('Assume Kafka 4.')
    await dialog.getByRole('button', { name: 'Create project' }).click()

    await expect(page.getByRole('heading', { level: 1, name: 'Kafka migration' })).toBeVisible()
    await expect(page.getByText('Assume Kafka 4.')).toBeVisible()
    await expect(page.getByText('No files yet.')).toBeVisible()

    await page.getByRole('textbox', { name: 'New chat in this project' }).fill('Plan the migration')
    await page.getByRole('button', { name: 'Start chat' }).click()
    await expect(page).toHaveURL(/\/c\//)
    await expectCompleted(page)
    await openProject(page, 'Kafka migration')
    await expect(page.getByTestId('project-chats').getByRole('link', { name: /Plan the migration/ })).toContainText('Static membership')
  })

  test('edit instructions, then delete the project and keep its chats', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openProject(page)
    await page.getByRole('button', { name: 'Edit instructions' }).click()
    const edit = page.getByRole('dialog', { name: 'Edit project' })
    await expect(edit.getByLabel('Instructions (optional)')).toBeFocused()
    await edit.getByLabel('Instructions (optional)').fill('Answer in two sentences.')
    await edit.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Answer in two sentences.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Edit instructions' })).toBeFocused()

    await page.getByRole('button', { name: 'Project settings' }).click()
    await page.getByRole('menuitem', { name: 'Delete project' }).click()
    await page.getByRole('dialog', { name: 'Delete project?' }).getByRole('button', { name: 'Delete project' }).click()
    await expect(page).toHaveURL(/\/$/)
    await openMenuIfNeeded(page)
    await expect(sidebar(page).getByRole('link', { name: 'Spring AI deep dive' })).toHaveCount(0)
    await expect(sidebar(page).getByRole('link', { name: 'Owning the tool-calling loop' })).toBeVisible()
    await sidebar(page).getByRole('link', { name: 'Documents' }).click()
    await expect(row(page, 'spring-ai-reference.pdf')).toContainText('Every chat')
  })

  test('move a chat into a project from its menu', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openMenuIfNeeded(page)
    await sidebar(page).getByRole('button', { name: 'Actions for LLD: parking lot design' }).click()
    await page.getByRole('menuitem', { name: 'Move to project' }).click()
    await page.getByRole('menuitem', { name: 'Interview prep' }).click()
    await expect(page.getByTestId('toaster')).toContainText('Moved to Interview prep')
    await sidebar(page).getByRole('link', { name: 'Interview prep' }).click()
    await expect(page.getByTestId('project-chats').getByRole('link', { name: /LLD: parking lot design/ })).toBeVisible()
  })

  test('a project that does not exist says so', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/projects/00000000-0000-4000-8000-0000000000ff')
    await expect(page.getByRole('heading', { name: 'This project doesn’t exist' })).toBeVisible()
  })
})

test.describe('documents', () => {
  test('shows every status, and processing finishes on its own', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openProject(page)
    await expect(row(page, 'spring-ai-reference.pdf')).toContainText('214 pages · 388 chunks')
    await expect(row(page, 'scanned-slides.pdf')).toContainText('No text found. It may be a scanned image.')
    const processing = row(page, 'mcp-specification.pdf')
    // Together, because the file may be ready before a second check starts.
    await Promise.all([
      expect(processing).toContainText(/Embedding chunks · \d+ of 226/),
      expect(processing.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^[6-9]\d$/),
    ])
    await expect(processing).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })
    await expect(page.getByTestId('files-announcer')).toContainText('mcp-specification.pdf is ready.')
  })

  test('upload a file and delete it again', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openProject(page)
    await page.getByTestId('file-input').setInputFiles(textFile('my-notes.md'))
    await expect(row(page, 'my-notes.md')).toHaveAttribute('data-status', 'processing')
    await expect(row(page, 'my-notes.md')).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })

    await page.getByRole('button', { name: 'Delete my-notes.md' }).click()
    await page.getByRole('dialog', { name: 'Delete file?' }).getByRole('button', { name: 'Delete' }).click()
    await expect(row(page, 'my-notes.md')).toHaveCount(0)
  })

  test('import a folder: Markdown and MDX keep their paths, the rest is left out', async ({ page }, info) => {
    const folder = info.outputPath('lessons')
    mkdirSync(join(folder, 'kafka'), { recursive: true })
    mkdirSync(join(folder, '.git'), { recursive: true })
    writeFileSync(join(folder, 'kafka', 'consumers.mdx'), '# Consumers\n\nText.')
    writeFileSync(join(folder, 'intro.md'), '# Intro\n\nText.')
    writeFileSync(join(folder, '.git', 'HEAD.md'), 'ref')
    writeFileSync(join(folder, 'logo.png'), 'png')
    const empty = info.outputPath('pictures')
    mkdirSync(empty, { recursive: true })
    writeFileSync(join(empty, 'logo.png'), 'png')

    await mockSettings(page, {})
    await page.goto('/')
    await openProject(page)
    await page.getByTestId('folder-input').setInputFiles(folder)
    await expect(page.getByText('Importing 2 Markdown files. 2 other files were left out.')).toBeVisible()
    await expect(row(page, 'kafka/consumers.mdx')).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })
    await expect(row(page, 'intro.md')).toBeVisible()
    await expect(row(page, 'HEAD.md')).toHaveCount(0)

    await page.getByTestId('folder-input').setInputFiles(empty)
    await expect(page.getByText('This folder has no Markdown files.')).toBeVisible()
  })

  test('refused files say why, next to the ones that work', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openProject(page)
    await page.getByTestId('file-input').setInputFiles([
      { name: 'slides.pptx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') },
      { name: 'renamed.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') },
      textFile('tool-calling-notes.md'),
      textFile('good.md'),
    ])
    const uploads = page.getByRole('list', { name: 'Uploads' })
    await expect(uploads.getByRole('listitem').filter({ hasText: 'slides.pptx' })).toContainText('Use a PDF, Markdown or text file.')
    await expect(uploads.getByRole('listitem').filter({ hasText: 'renamed.pdf' })).toContainText('Use a PDF, Markdown or text file.')
    await expect(uploads.getByRole('listitem').filter({ hasText: 'tool-calling-notes.md' })).toContainText('already here')
    await expect(row(page, 'good.md')).toBeVisible()
    await uploads.getByRole('button', { name: 'Dismiss slides.pptx' }).click()
    await expect(uploads.getByRole('listitem')).toHaveCount(2)
  })

  test('fails while Ollama is down, and Retry works once it is back', async ({ page }) => {
    await mockSettings(page, { ollamaDown: true })
    await page.goto('/documents')
    await page.getByTestId('file-input').setInputFiles(textFile('late.md'))
    await expect(row(page, 'late.md')).toContainText('Couldn’t reach the embedding model', { timeout: 15_000 })
    await useToolbar(page, (panel) => panel.getByRole('checkbox', { name: 'Ollama not running' }).uncheck())
    await page.getByRole('button', { name: 'Retry late.md' }).click()
    await expect(row(page, 'late.md')).toHaveAttribute('data-status', 'processing')
    await expect(row(page, 'late.md')).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })
  })

  test('processing continues across a refresh', async ({ page }) => {
    await mockSettings(page, { delayScale: 1 })
    await page.goto('/documents')
    await page.getByTestId('file-input').setInputFiles(textFile('long.md', 'word '.repeat(20_000)))
    await expect(row(page, 'long.md').getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^[1-9]\d$/, { timeout: 10_000 })
    const before = Number(await row(page, 'long.md').getByRole('progressbar').getAttribute('aria-valuenow'))
    await page.reload()
    await expect(row(page, 'long.md')).toBeVisible()
    const bar = row(page, 'long.md').getByRole('progressbar')
    if (await bar.count()) expect(Number(await bar.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(before)
    await expect(row(page, 'long.md')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
  })
})

test.describe('passage search', () => {
  test('shows where a passage is and why it was found', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/documents')
    await page.getByTestId('file-input').setInputFiles(textFile('zebra.md'))
    await expect(row(page, 'zebra.md')).toHaveAttribute('data-status', 'ready', { timeout: 15_000 })
    await page.getByRole('searchbox', { name: 'Search your files' }).fill('zebra')
    await page.getByRole('searchbox', { name: 'Search your files' }).press('Enter')
    const passage = page.getByTestId('passage').filter({ hasText: 'zebra.md' })
    await expect(passage.getByTestId('passage-ranks')).toHaveText('Meaning #1 · Words #1')
    await expect(passage.getByTestId('passage-similarity')).toHaveText(/^Similarity 0\.\d\d$/)
    await expect(passage.getByTestId('passage-meaning-only')).toHaveCount(0)

    const search = page.getByRole('searchbox', { name: 'Search your files' })
    await search.fill('parrot')
    await search.press('Enter')
    await expect(page.getByTestId('meaning-only-note')).toContainText('None of these passages share a word with your question')
    await expect(passage.getByTestId('passage-meaning-only')).toHaveText('Similar in meaning only · no matching words')

    await search.fill('zebra')
    await search.press('Enter')
    await expect(page.getByTestId('meaning-only-note')).toHaveCount(0)
    await useToolbar(page, (panel) => panel.getByRole('checkbox', { name: 'Ollama not running' }).check())
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('note')).toContainText('only exact words were searched')
    await expect(passage.getByTestId('passage-ranks')).toHaveText('Words #1')
    await expect(passage.getByTestId('passage-similarity')).toHaveCount(0)
  })
})

test.describe('attachments', () => {
  const tray = (page: Page) => page.getByTestId('attachment')
  const sendButton = (page: Page) => page.getByRole('button', { name: 'Send message' })

  test('attach to a new chat: Send waits, then the answer cites the file', async ({ page }) => {
    await mockSettings(page, { delayScale: 0.5 })
    await page.goto('/')
    await page.getByTestId('composer-input').fill('Summarise this file')
    await page.getByTestId('attach-input').setInputFiles(textFile('design.md'))
    await expect(tray(page)).toHaveAttribute('data-state', 'working')
    await expect(page.getByTestId('attachment-status')).toHaveText('You can send once your files are ready.')
    await expect(sendButton(page)).toBeDisabled()
    await page.getByTestId('composer-input').press('Enter')
    await expect(page).toHaveURL(/\/$/)

    await expect(tray(page)).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await sendButton(page).click()
    await expectCompleted(page)
    await expect(page.getByTestId('sent-attachment')).toContainText('design.md')
    await expect(tray(page)).toHaveCount(0)
    await answer(page).getByTestId('answer-text').getByRole('button', { name: 'Source 1: design.md' }).click()
    await expect(page.getByTestId('source-preview')).toContainText('Attached in this chat.')
    await page.keyboard.press('Escape')

    await page.reload()
    await expect(page.getByTestId('sent-attachment')).toContainText('design.md')
    await openMenuIfNeeded(page)
    await sidebar(page).getByRole('link', { name: 'Documents' }).click()
    await row(page, 'design.md').getByRole('link', { name: 'Chat: Summarise this file' }).click()
    await expect(page.getByTestId('sent-attachment')).toBeVisible()
  })

  test('a failed file blocks Send until it is removed or retried', async ({ page }) => {
    await mockSettings(page, { ollamaDown: true })
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    await page.getByTestId('composer-input').fill('And these?')
    await page.getByTestId('attach-input').setInputFiles([
      { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') },
      textFile('late.md'),
    ])
    const photo = tray(page).filter({ hasText: 'photo.png' })
    const late = tray(page).filter({ hasText: 'late.md' })
    await expect(photo).toContainText('Images aren’t supported yet')
    await expect(late).toContainText('Couldn’t reach the embedding model', { timeout: 15_000 })
    await expect(sendButton(page)).toBeDisabled()

    await page.getByRole('button', { name: 'Remove photo.png' }).click()
    await expect(page.getByTestId('composer-input')).toBeFocused()
    await useToolbar(page, (panel) => panel.getByRole('checkbox', { name: 'Ollama not running' }).uncheck())
    await page.getByRole('button', { name: 'Retry late.md' }).click()
    await expect(late).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await expect(sendButton(page)).toBeEnabled()
  })

  test('a refused send puts the text and the files back', async ({ page }) => {
    await mockSettings(page, { scenario: 'context_too_large' })
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    await page.getByTestId('composer-input').fill('Too long')
    await page.getByTestId('attach-input').setInputFiles(textFile('keep.md'))
    await expect(tray(page)).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await sendButton(page).click()
    await expect(page.getByTestId('send-error')).toBeVisible()
    await expect(page.getByTestId('composer-input')).toHaveValue('Too long')
    await expect(tray(page)).toContainText('keep.md')
    await expect(tray(page)).toHaveAttribute('data-state', 'ready')
  })

  test('drop a file anywhere on the chat', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    const data = await page.evaluateHandle(() => {
      const transfer = new DataTransfer()
      transfer.items.add(new File(['# Dropped'], 'dropped.md', { type: 'text/markdown' }))
      return transfer
    })
    await page.getByTestId('message-list').dispatchEvent('drop', { dataTransfer: data })
    await expect(tray(page)).toContainText('dropped.md')
  })

  test('editing a message keeps its files', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await page.getByTestId('attach-input').setInputFiles(textFile('kept.md'))
    await expect(tray(page)).toHaveAttribute('data-state', 'ready', { timeout: 15_000 })
    await sendFromComposer(page, 'First wording')
    await expectCompleted(page)
    await page.getByRole('button', { name: 'Edit message' }).click()
    await page.getByTestId('edit-input').fill('Second wording')
    await page.getByTestId('edit-input').press('Enter')
    await expect(page.getByTestId('user-text')).toHaveText('Second wording')
    await expectCompleted(page)
    await expect(page.getByTestId('sent-attachment')).toContainText('kept.md')
  })
})

test.describe('citations', () => {
  test('a chip opens the source, and a deleted file says so', async ({ page }) => {
    await mockSettings(page, { scenario: 'documents' })
    await page.goto('/')
    await sendFromComposer(page, 'How do I own the tool loop?')
    await expectCompleted(page)
    await answer(page).getByTestId('answer-text').getByRole('button', { name: 'Source 1: spring-ai-reference.pdf' }).click()
    const preview = page.getByRole('dialog', { name: 'Source 1' })
    await expect(preview).toContainText('p. 112')
    await expect(preview).toContainText('tool calls are returned to the caller')
    await expect(preview.getByRole('link', { name: 'Open the project’s files' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(preview).toBeHidden()

    await page.evaluate((id) => fetch(`/api/v1/documents/${id}`, { method: 'DELETE' }), DOC_NOTES_ID)
    await answer(page).getByRole('list', { name: 'Sources' }).getByRole('button', { name: /tool-calling-notes/ }).click()
    await expect(page.getByRole('dialog', { name: 'Source 2' })).toContainText('This file has been deleted.')
  })
})

test.describe('tools', () => {
  test('web search shows its results and cites them', async ({ page }) => {
    await mockSettings(page, { scenario: 'tools' })
    await page.goto('/')
    await sendFromComposer(page, 'What changed in Kafka assignors?')
    await expectCompleted(page)
    const search = answer(page).locator('[data-tool="web_search"]')
    await expect(search).toContainText('Searched the web · “kafka cooperative sticky assignor” · 3 results · 1.2 s')
    await search.getByRole('button').click()
    const link = search.getByRole('link', { name: /KIP-429/ })
    await expect(link).toHaveAttribute('rel', /noopener noreferrer/)
    await expect(search).toContainText('cwiki.apache.org')

    await answer(page).getByTestId('answer-text').getByRole('button', { name: /^Source 2/ }).first().click()
    await expect(page.getByTestId('source-preview').getByRole('link', { name: 'Open page' })).toHaveAttribute('href', /KIP-429/)
  })

  test('a failed tool is shown and the answer still finishes', async ({ page }) => {
    await mockSettings(page, { scenario: 'tool_failed' })
    await page.goto('/')
    await sendFromComposer(page, 'Read this wiki page')
    await expectCompleted(page)
    await expect(answer(page).getByTestId('tool-card')).toHaveAttribute('data-status', 'failed')
    await expect(answer(page).getByTestId('tool-card')).toContainText('Private addresses are blocked')
    await expect(answer(page).getByTestId('answer-text')).toContainText('couldn’t open that page'.replace('’', "'"))
  })

  async function waitForApproval(page: Page, scenario: string) {
    await mockSettings(page, { scenario })
    await page.goto('/')
    await sendFromComposer(page, 'Save a checklist for this')
    await expect(page.getByTestId('approval-card')).toBeVisible({ timeout: 10_000 })
  }

  test('edit the arguments, then approve', async ({ page }) => {
    await waitForApproval(page, 'approval')
    const card = page.getByTestId('approval-card')
    await expect(card).toContainText('Allow “Save note”?')
    await expect(page.getByTestId('approval-expiry')).toContainText(/Expires in 4:5\d|Expires in 5:00/)
    await expect(page.getByTestId('waiting-bar')).toContainText('Waiting for your decision')
    await expect(page.getByTestId('composer-input')).toHaveCount(0)

    await card.getByRole('button', { name: 'Edit first' }).click()
    await expect(card.getByLabel('title')).toBeFocused()
    await card.getByLabel('title').fill('')
    await card.getByRole('button', { name: 'Approve with changes' }).click()
    await expect(card.getByRole('alert')).toHaveText('Fill in every field.')
    // Escape leaves the form; it must not cancel the whole answer.
    await card.getByLabel('title').press('Escape')
    await expect(card.getByRole('button', { name: 'Edit first' })).toBeFocused()
    await expect(answer(page)).toHaveAttribute('data-status', 'awaiting_approval')

    await card.getByRole('button', { name: 'Edit first' }).click()
    await card.getByLabel('title').fill('My checklist')
    await card.getByRole('button', { name: 'Approve with changes' }).click()
    await expectCompleted(page)
    await expect(answer(page).getByTestId('answer-text')).toContainText('My checklist')
    await expect(answer(page).getByTestId('tool-card')).toContainText('Saved note · “My checklist”')
    await expect(page.getByTestId('composer-input')).toBeVisible()
  })

  test('reject: nothing is saved and the answer continues', async ({ page }) => {
    await waitForApproval(page, 'approval')
    await page.getByRole('button', { name: 'Reject' }).click()
    await expectCompleted(page)
    await expect(answer(page).getByTestId('tool-card')).toContainText('Save note rejected')
    await expect(answer(page).getByTestId('answer-text')).toContainText("didn't save anything")
  })

  test('an approval nobody answers expires', async ({ page }) => {
    await waitForApproval(page, 'approval_expires')
    await expectCompleted(page)
    await expect(answer(page).getByTestId('tool-card')).toContainText('Save note expired')
    await expect(answer(page).getByTestId('answer-text')).toContainText('expired, so nothing was saved')
  })

  test('cancel the answer instead of deciding', async ({ page }) => {
    await waitForApproval(page, 'approval')
    await page.getByRole('button', { name: 'Cancel answer' }).click()
    await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
    await expect(page.getByTestId('approval-card')).toHaveCount(0)
    await expect(page.getByTestId('composer-input')).toBeVisible()
  })

  test('an approval survives a refresh', async ({ page }) => {
    await waitForApproval(page, 'approval')
    await page.reload()
    await page.getByTestId('approval-card').getByRole('button', { name: 'Approve' }).click()
    await expectCompleted(page)
    await expect(answer(page).getByTestId('tool-card')).toHaveAttribute('data-status', 'succeeded')
  })
})

test.describe('under the hood', () => {
  test('matches the generation the API returns', async ({ page }) => {
    await mockSettings(page, { scenario: 'documents' })
    await page.goto('/')
    const response = page.waitForResponse((r) => /\/api\/v1\/generations\/[^/]+$/.test(r.url()) && r.request().method() === 'GET')
    await openConversation(page, 'Kafka consumer rebalancing')
    const generation = (await (await response).json()) as { id: string; contextManifest: { layers: Array<{ tokens: number }>; reservedOutputTokens: number } }

    await answer(page).getByRole('button', { name: 'Under the hood' }).click()
    const panel = page.getByTestId('inspector')
    await expect(panel.getByTestId('context-total')).toHaveText('6,104 of 16,384 tokens')
    const shown = await panel.getByTestId('context-layers').getByRole('listitem').locator('span:last-child').allTextContents()
    expect(shown.map((t) => Number(t.replace(',', '')))).toEqual([...generation.contextManifest.layers.map((l) => l.tokens), generation.contextManifest.reservedOutputTokens])
    await expect(panel.getByTestId('truncation')).toContainText('No truncation.')
    await expect(panel).toContainText(generation.id)
    await expect(panel).toContainText('deepseek-r1:latest')

    await panel.getByRole('tab', { name: 'Context' }).press('ArrowRight')
    await expect(panel.getByTestId('timing-phases')).toContainText('Reading the prompt1.8 s')
    await panel.getByRole('tab', { name: 'Sources' }).click()
    await expect(panel).toContainText('This answer cites no sources.')

    await panel.getByRole('button', { name: 'Close panel' }).click()
    await expect(panel).toHaveCount(0)
    await expect(answer(page).getByRole('button', { name: 'Under the hood' })).toBeFocused()
  })

  test('warns when Ollama cut the prompt', async ({ page }) => {
    await mockSettings(page, { scenario: 'truncated' })
    await page.goto('/')
    await sendFromComposer(page, 'Explain static membership')
    await expect(answer(page)).toHaveAttribute('data-chars', String(STREAM_ANSWER.length), { timeout: 30_000 })
    await answer(page).getByRole('button', { name: 'Under the hood' }).click()
    await expect(page.getByTestId('truncation')).toContainText('probably cut. Ollama counted 8,192 tokens')
  })

  test('the header shows the window and toggles the panel', async ({ page }) => {
    test.skip(isPhone(), 'Phones open the panel from the answer')
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    const button = page.getByTestId('context-button')
    await expect(button).toHaveText('6.1K / 16K')
    await button.click()
    await expect(page.getByTestId('inspector')).toBeVisible()
    await openConversation(page, 'Spring AI tool-calling loop')
    await expect(page.getByTestId('inspector')).toHaveCount(0)
  })
})
