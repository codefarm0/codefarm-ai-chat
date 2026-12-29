/** Milestone 11: assistants answer with their own instructions and tools, and diagrams are drawn. */
import { expect, test, type Page } from '@playwright/test'
import { answer, answerText, expectComplete, register } from './helpers'

/** Who answers, in the chat's header: a chip on wide screens, the subtitle on phones. */
const assistantInHeader = (page: Page) =>
  page.getByTestId(test.info().project.name === 'phone' ? 'assistant-subtitle' : 'assistant-chip')

async function ask(page: Page, text: string) {
  await page.getByTestId('composer-input').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
}

test('a built-in assistant answers, and the general one again after switching back', async ({ page }) => {
  await register(page)
  await page.getByRole('radiogroup', { name: 'Assistant' }).getByRole('radio', { name: 'Tutor' }).click()
  await ask(page, 'What is a consumer group?')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('As Tutor:')

  await assistantInHeader(page).click()
  await page.getByRole('menuitemradio', { name: /^General/ }).click()
  await expect(page.getByText('Next answers come from General')).toBeVisible()
  await ask(page, 'And a partition?')
  await expectComplete(page)
  await expect(answerText(page)).not.toContainText('As Tutor:')
})

test('your own assistant without tools gets none, and draws its diagram', async ({ page }) => {
  await register(page)
  await page.goto('/assistants/new')
  const form = page.getByRole('form', { name: 'New assistant' })
  await form.getByLabel('Name').fill('Sketcher')
  await form.getByLabel('Instructions').fill('Answer with a diagram.')
  await form.getByRole('button', { name: 'Create assistant' }).click()

  const card = page.getByTestId('assistant-card').filter({ hasText: 'Sketcher' })
  await card.getByRole('button', { name: 'Start a chat with Sketcher' }).click()
  // The stand-in model calls the calculator when asked to calculate, but it isn't offered here.
  await ask(page, 'Please calculate six times seven, as a diagram')
  await expectComplete(page)
  await expect(answerText(page)).toContainText('As Sketcher:')
  await expect(answer(page).getByTestId('tool-card')).toHaveCount(0)
  await expect(answer(page).getByRole('img', { name: 'Diagram' })).toContainText('Stand-in API')
  const chat = page.url()

  await page.goto('/assistants')
  await page.getByRole('button', { name: 'Delete Sketcher' }).click()
  await page.getByRole('dialog', { name: 'Delete Sketcher?' }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Assistant deleted')).toBeVisible()
  await page.goto(chat)
  await expect(assistantInHeader(page)).toHaveAccessibleName(/General/)
})
