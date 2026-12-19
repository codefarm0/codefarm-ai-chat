import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { answer, expectComplete, register } from './helpers'

const NOTES = `# Kafka

## Static membership

Set group.instance.id, and a member keeps its partitions after a restart.
`
const md = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
const row = (page: Page, name: string) => page.getByTestId('document-row').filter({ hasText: name })
const chip = (page: Page, name: string) => answer(page).getByTestId('answer-text').getByRole('button', { name })

async function ask(page: Page, text: string) {
  await page.getByTestId('composer-input').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
  await expectComplete(page)
}

test('a project chat follows its instructions, cites its file and drops a marker that cites nothing', async ({ page }) => {
  await register(page)
  if (test.info().project.name === 'phone') await page.getByRole('button', { name: 'Open menu' }).click()
  await page.getByRole('navigation', { name: 'Conversations' }).getByRole('button', { name: 'New project' }).click()
  const dialog = page.getByRole('dialog', { name: 'New project' })
  await dialog.getByLabel('Name').fill('Kafka notes')
  await dialog.getByLabel('Instructions (optional)').fill('Answer like a pirate.')
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Kafka notes' })).toBeVisible()

  await page.getByTestId('file-input').setInputFiles(md('kafka.md', NOTES))
  await expect(row(page, 'kafka.md')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })

  await page.getByRole('textbox', { name: 'New chat in this project' }).fill('How does group.instance.id keep partitions?')
  await page.getByRole('button', { name: 'Start chat' }).click()
  await expect(page).toHaveURL(/\/c\//)
  await expectComplete(page)
  await expect(answer(page)).toContainText('Arr!')
  await expect(chip(page, 'Source 1: kafka.md')).toBeVisible()
  await expect(answer(page)).toContainText('This cites nothing.')
  await expect(answer(page)).not.toContainText('[9]')

  await page.reload()
  await expect(answer(page)).toContainText('Your files say so')
  await chip(page, 'Source 1: kafka.md').click()
  await expect(page.getByTestId('source-preview')).toContainText('keeps its partitions')
})

test('a file attached to a message is used in that chat only', async ({ page }) => {
  await register(page)
  await page.getByTestId('composer-input').fill('What does group.instance.id do?')
  await page.getByTestId('attach-input').setInputFiles(md('mine.md', NOTES))
  await expect(page.getByTestId('attachment')).toHaveAttribute('data-state', 'ready', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Send message' }).click()
  await expectComplete(page)
  await expect(page.getByTestId('sent-attachment')).toContainText('mine.md')
  await expect(chip(page, 'Source 1: mine.md')).toBeVisible()

  await page.goto('/')
  await ask(page, 'What does group.instance.id do?')
  await expect(answer(page).getByTestId('answer-text').getByRole('button', { name: /^Source/ })).toHaveCount(0)
  await expect(answer(page)).not.toContainText('Your files say so')
})

test('a folder of Markdown is imported with the paths inside it', async ({ page }, info) => {
  const folder = info.outputPath('lessons')
  mkdirSync(join(folder, 'kafka'), { recursive: true })
  writeFileSync(join(folder, 'kafka', 'consumers.mdx'), `import X from './x'\n\n${NOTES}`)
  writeFileSync(join(folder, 'diagram.png'), 'not markdown')
  await register(page)
  await page.goto('/documents')
  await page.getByTestId('folder-input').setInputFiles(folder)
  await expect(row(page, 'kafka/consumers.mdx')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
  await expect(page.getByText('1 other file was left out.')).toBeVisible()
  await expect(row(page, 'diagram.png')).toHaveCount(0)
})
