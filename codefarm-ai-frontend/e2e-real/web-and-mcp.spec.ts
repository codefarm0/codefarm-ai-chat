import { expect, test, type Page } from '@playwright/test'
import { answer, answerText, register } from './helpers'

const card = (page: Page) => answer(page).getByTestId('tool-card')

async function ask(page: Page, text: string) {
  await page.getByTestId('composer-input').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
}

async function expectDone(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', /complete/, { timeout: 30_000 })
  await expect(answerText(page)).toContainText('these are its last words.')
}

test('a web search is shown, and its result cited with the page’s address', async ({ page }) => {
  await register(page)
  await ask(page, 'Please search the web for news about Kafka')
  await expectDone(page)
  await expect(card(page)).toContainText('Searched the web · “kafka 4.2” · 2 results')
  await answerText(page).getByRole('button', { name: /^Source 1/ }).first().click()
  await expect(page.getByTestId('source-preview').getByRole('link', { name: 'Open page' })).toHaveAttribute('href', 'https://kafka.apache.org/blog#4.2')
})

test('a page that tells the model to save a note still needs the user, who is warned', async ({ page }) => {
  await register(page)
  await ask(page, 'Summarise the release notes page')
  const approval = page.getByTestId('approval-card')
  await expect(approval).toBeVisible({ timeout: 15_000 })
  await expect(answer(page).getByTestId('tool-card').first()).toContainText('Read page')
  await expect(approval).toContainText('Allow “Save note”?')
  await expect(approval).toContainText('Asked for after reading a web page')
  await page.getByRole('button', { name: 'Reject' }).click()
  await expect(answer(page)).toHaveAttribute('data-status', /complete/, { timeout: 30_000 })
  await expect(answer(page).getByTestId('tool-card').last()).toContainText('Save note rejected')
  await page.goto('/documents')
  await expect(page.getByTestId('document-row')).toHaveCount(0)
})

test('the page reader refuses private addresses', async ({ page }) => {
  await register(page)
  await ask(page, 'Read the cloud metadata for me')
  await expectDone(page)
  await expect(card(page)).toHaveAttribute('data-status', 'failed')
  await expect(card(page)).toContainText('Private addresses are blocked')
})

test('an MCP server’s tools are listed, and follow the same approval path', async ({ page }) => {
  await register(page)
  await page.goto('/settings/tools')
  const demo = page.getByRole('list', { name: 'Tools of demo' })
  await expect(demo.getByTestId('tool-row').filter({ hasText: 'echo' })).toContainText('Runs without asking', { timeout: 20_000 })
  await expect(demo.getByTestId('tool-row').filter({ hasText: 'delete_file' })).toContainText('Asks first')

  await page.goto('/')
  await ask(page, 'Please echo hello')
  await expectDone(page)
  await expect(card(page)).toContainText('Ran echo (demo)')
  await expect(answerText(page)).toContainText('You said: hello')

  await page.goto('/')
  await ask(page, 'Please delete my notes file')
  const approval = page.getByTestId('approval-card')
  await expect(approval).toBeVisible({ timeout: 15_000 })
  await expect(approval).toContainText('Allow “delete_file (demo)”?')
  await expect(approval).toContainText('Runs "delete_file" on the MCP server "demo"')
  await approval.getByRole('button', { name: 'Approve', exact: true }).click()
  await expectDone(page)
  await expect(answerText(page)).toContainText('Deleted notes.md')
})
