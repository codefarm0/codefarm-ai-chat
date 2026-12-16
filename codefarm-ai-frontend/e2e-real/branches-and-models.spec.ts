import { expect, test, type Page } from '@playwright/test'
import { openMenuIfNeeded, sendFromComposer } from '../e2e/fixtures'
import { answer, answerText, expectComplete, register, welcome } from './helpers'

const question = (page: Page) => page.getByTestId('user-message').first()

async function pickModel(page: Page, name: RegExp) {
  await page.getByRole('button', { name: /^Model:/ }).click()
  await page.getByRole('menuitemradio', { name }).click()
}

test('editing the first question starts a branch, and the old one keeps its follow-ups', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'One')
  await expectComplete(page)
  await sendFromComposer(page, 'Two')
  await expect(page.getByTestId('user-message')).toHaveCount(2)
  await expectComplete(page)

  await question(page).getByRole('button', { name: 'Edit message' }).click()
  const box = page.getByRole('textbox', { name: 'Edit your message' })
  await box.fill('One, but better')
  await box.press('Enter')
  await expect(page.getByTestId('user-message')).toHaveCount(1)
  await expectComplete(page)
  await expect(answerText(page)).toContainText('now has 1 of your messages')
  await expect(question(page).getByTestId('message-versions')).toContainText('2 / 2')

  await question(page).getByRole('button', { name: 'Previous version' }).click()
  await expect(page.getByTestId('user-message')).toHaveCount(2)
  await page.reload()
  await expect(question(page).getByTestId('user-text')).toHaveText('One')
  await expect(question(page).getByTestId('message-versions')).toContainText('1 / 2')
  await expect(answerText(page)).toContainText('now has 2 of your messages')
})

test('a chat changes its model, and each version names the one that wrote it', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'Hello')
  await expectComplete(page)
  await expect(answer(page).getByTestId('answer-meta')).toContainText('qwen2.5-7b')
  await pickModel(page, /Mistral 7B/)
  await expect(page.getByText('Next answers use mistral')).toBeVisible()
  await answer(page).getByRole('button', { name: 'Regenerate' }).click()
  await expect(answer(page).getByTestId('answer-versions')).toContainText('2 / 2')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('came from mistral:latest')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Model: mistral:latest. Change model' })).toBeVisible()
  await answer(page).getByRole('button', { name: 'Previous answer version' }).click()
  await expect(answer(page).getByTestId('answer-meta')).toContainText('qwen2.5-7b')
})

test('a rating is saved and can be taken back', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'Hello')
  await expectComplete(page)
  const good = answer(page).getByRole('button', { name: 'Good answer' })
  const saved = () => page.waitForResponse((r) => r.url().endsWith('/feedback') && r.ok())
  await Promise.all([saved(), good.click()])
  await page.reload()
  await expect(good).toHaveAttribute('aria-pressed', 'true')
  await Promise.all([saved(), good.click()])
  await page.reload()
  await expect(good).toHaveAttribute('aria-pressed', 'false')
})

test('custom instructions and the default model apply to new chats', async ({ page }) => {
  await register(page)
  await page.goto('/settings/personalisation')
  await page.getByLabel('What should Codefarm AI know about how you work?').fill('Talk like a pirate')
  await page.getByRole('button', { name: 'Save instructions' }).click()
  await expect(page.getByText('Instructions saved')).toBeVisible()
  await page.goto('/settings/models')
  await page.getByLabel('Model for new chats').selectOption('mistral')
  await expect(page.getByText('Default model saved')).toBeVisible()

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Model: mistral:latest. Change model' })).toBeVisible()
  await sendFromComposer(page, 'Hello')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('Arr!')
  await expect(answer(page).getByTestId('answer-meta')).toContainText('mistral')
})

test('a temporary chat works but is never listed', async ({ page }) => {
  await register(page)
  await page.getByRole('button', { name: 'Temporary chat' }).click()
  await sendFromComposer(page, 'Just once')
  await expect(page.getByTestId('temporary-notice')).toBeVisible()
  await expectComplete(page)
  await page.reload()
  await expectComplete(page)
  await openMenuIfNeeded(page)
  await expect(page.getByRole('navigation', { name: 'Conversations' }).getByText('No chats yet.')).toBeVisible()
})

test('the display name is changed in the profile', async ({ page }) => {
  await register(page)
  await expect(welcome(page)).toBeVisible()
  await page.goto('/settings/profile')
  await page.getByLabel('Name').fill('Someone New')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Name')).toHaveValue('Someone New')
})
