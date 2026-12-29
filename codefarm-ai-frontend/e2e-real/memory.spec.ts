/** Milestone 10: memories saved in one chat and used in another, under the user's control. */
import { expect, test, type Page } from '@playwright/test'
import { MEMORY_SAVED_ANSWER, MEMORY_TEMPORARY_ANSWER } from '../src/mocks/fixtures'
import { answer, answerText, expectComplete, register } from './helpers'

const memory = (page: Page, text: string) => page.getByTestId('memory').filter({ hasText: text })
const plain = (markdown: string) => markdown.replaceAll('**', '')

async function ask(page: Page, text: string) {
  await page.getByTestId('composer-input').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
}

async function newChat(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('composer-input')).toBeVisible()
}

test('a memory from one chat is used in another when relevant, and left out when not', async ({ page }) => {
  await register(page)
  await ask(page, 'Remember that I deploy kubernetes releases on Fridays')
  await expect(answer(page).getByTestId('tool-card')).toContainText('Saved to memory')
  await expect(answerText(page)).toContainText(plain(MEMORY_SAVED_ANSWER))
  await expect(page).toHaveURL(/\/c\//)
  const source = new URL(page.url()).pathname

  await newChat(page)
  await ask(page, 'When should I deploy the kubernetes releases?')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('From memory: I deploy kubernetes releases on Fridays.')

  await newChat(page)
  await ask(page, 'Summarise the French revolution')
  await expectComplete(page)
  await expect(answerText(page)).not.toContainText('From memory')

  await page.goto('/settings/personalisation')
  const row = memory(page, 'I deploy kubernetes releases on Fridays.')
  await expect(row).toHaveAttribute('data-status', 'active')
  // Named after the chat it came from, whatever its title is by now.
  await expect(row.getByRole('link')).toHaveAttribute('href', source)
})

test('a paused, corrected or deleted memory is no longer used', async ({ page }) => {
  await register(page)
  await page.goto('/settings/personalisation')
  await page.getByRole('button', { name: 'Add memory' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('What should Codefarm AI remember?').fill('Deploys kubernetes releases on Fridays.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Pause: Deploys kubernetes releases on Fridays.' }).click()
  await expect(memory(page, 'Fridays')).toContainText('Paused')

  await newChat(page)
  await ask(page, 'When should I deploy the kubernetes releases?')
  await expectComplete(page)
  await expect(answerText(page)).not.toContainText('From memory')

  await page.goto('/settings/personalisation')
  await page.getByRole('button', { name: 'Resume: Deploys kubernetes releases on Fridays.' }).click()
  await page.getByRole('button', { name: 'Edit: Deploys kubernetes releases on Fridays.' }).click()
  await dialog.getByLabel('What should Codefarm AI remember?').fill('Deploys kubernetes releases on Thursdays.')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(memory(page, 'Thursdays')).toContainText('Active')

  await newChat(page)
  await ask(page, 'When should I deploy the kubernetes releases?')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('From memory: Deploys kubernetes releases on Thursdays.')

  await page.goto('/settings/personalisation')
  await page.getByRole('button', { name: 'Delete: Deploys kubernetes releases on Thursdays.' }).click()
  await page.getByRole('dialog', { name: 'Delete memory?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText(/^No memories yet/)).toBeVisible()
})

test('a suggestion appears after a chat, and is used only once accepted', async ({ page }) => {
  await register(page)
  await ask(page, 'I prefer kotlin examples. Show me a data class.')
  await expectComplete(page)

  // The suggestion is written in the background, after the title.
  await page.goto('/settings/personalisation')
  const accept = page.getByRole('button', { name: 'Save: Prefers kotlin examples.' })
  await expect(async () => {
    await page.reload()
    await expect(accept).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })

  await newChat(page)
  await ask(page, 'Write kotlin examples of a sealed class')
  await expectComplete(page)
  await expect(answerText(page)).not.toContainText('From memory')

  await page.goto('/settings/personalisation')
  await accept.click()
  await expect(memory(page, 'Prefers kotlin examples.')).toHaveAttribute('data-status', 'active')
  await newChat(page)
  await ask(page, 'Write kotlin examples of a sealed class')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('From memory: Prefers kotlin examples.')
})

test('temporary chats and the switch create no memories', async ({ page }) => {
  await register(page)
  await page.getByRole('button', { name: 'Temporary chat' }).click()
  await ask(page, 'Remember that I deploy on Fridays')
  await expect(page.getByTestId('temporary-notice')).toBeVisible()
  await expect(answerText(page)).toContainText(MEMORY_TEMPORARY_ANSWER)

  await page.goto('/settings/personalisation')
  const toggle = page.getByRole('switch', { name: 'Memory' })
  const saved = page.waitForResponse((r) => r.url().endsWith('/settings') && r.request().method() === 'PATCH')
  await toggle.click()
  await saved
  await newChat(page)
  await ask(page, 'Remember that I deploy on Fridays')
  await expect(answerText(page)).toContainText('memory is turned off')
  await page.goto('/settings/personalisation')
  await expect(page.getByText(/^No memories yet/)).toBeVisible()
})
