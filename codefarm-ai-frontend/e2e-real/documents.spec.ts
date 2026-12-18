import { expect, test, type Page } from '@playwright/test'
import { register } from './helpers'

const row = (page: Page, name: string) => page.getByTestId('document-row').filter({ hasText: name })
const file = (name: string, text: string) => ({ name, mimeType: 'text/markdown', buffer: Buffer.from(text) })
const upload = (page: Page, f: ReturnType<typeof file>) => page.getByTestId('file-input').setInputFiles(f)

const NOTES = `# Kafka

## Static membership

Set group.instance.id, and a member keeps its partitions after a restart.
`

test('a file is uploaded, processed, found and deleted', async ({ page }) => {
  await register(page)
  await page.goto('/documents')
  await upload(page, file('kafka.md', NOTES))
  await expect(row(page, 'kafka.md')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
  await expect(row(page, 'kafka.md')).toContainText('1 chunk')

  await page.getByRole('searchbox', { name: 'Search your files' }).fill('What does group.instance.id do?')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const passage = page.getByTestId('passage')
  await expect(passage).toHaveCount(1)
  await expect(passage).toContainText('keeps its partitions')
  await expect(passage.getByTestId('passage-ranks')).toHaveText('Meaning #1 · Words #1')
  await expect(page.getByTestId('meaning-only-note')).toHaveCount(0)

  await page.getByRole('searchbox', { name: 'Search your files' }).fill('parrot')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(passage.getByTestId('passage-meaning-only')).toBeVisible()
  await expect(page.getByTestId('meaning-only-note')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Delete kafka.md' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row(page, 'kafka.md')).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search your files' }).fill('partitions')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('Nothing found.')).toBeVisible()
})

test('a file that can’t be read says why, and can be tried again', async ({ page }) => {
  await register(page)
  await page.goto('/documents')
  await upload(page, file('broken.pdf', '%PDF-1.7 nothing else'))
  await expect(row(page, 'broken.pdf')).toContainText('It may be damaged', { timeout: 20_000 })
  await page.getByRole('button', { name: 'Retry broken.pdf' }).click()
  await expect(row(page, 'broken.pdf')).toContainText('It may be damaged', { timeout: 20_000 })
})

test('refused files stay visible with the reason', async ({ page }) => {
  await register(page)
  await page.goto('/documents')
  await upload(page, file('renamed.pdf', 'This is no PDF'))
  const uploads = page.getByRole('list', { name: 'Uploads' })
  await expect(uploads).toContainText('Use a PDF, Markdown or text file.')
  await upload(page, file('twice.md', 'One'))
  await expect(row(page, 'twice.md')).toBeVisible()
  await upload(page, file('twice.md', 'Two'))
  await expect(uploads).toContainText('already here')
})
