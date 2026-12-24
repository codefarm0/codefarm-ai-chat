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

test('a tool result feeds the answer', async ({ page }) => {
  await register(page)
  await ask(page, 'Please calculate six times seven')
  await expectDone(page)
  await expect(card(page)).toHaveAttribute('data-status', 'succeeded')
  await expect(card(page)).toContainText('Calculated · “6 * 7” · = 42')
  await expect(answerText(page)).toContainText('The tool said: 6 * 7 = 42')
  await page.reload()
  await expect(card(page)).toContainText('= 42')
})

test('a tool that changes something asks first; approving with changes runs what the user wrote', async ({ page }) => {
  await register(page)
  await ask(page, 'Please save a note about this')
  const approval = page.getByTestId('approval-card')
  await expect(approval).toBeVisible({ timeout: 15_000 })
  await expect(approval).toContainText('Allow “Save note”?')
  await expect(approval).toContainText('Adds a note to your files')
  await expect(answer(page)).toHaveAttribute('data-status', 'awaiting_approval')

  await approval.getByRole('button', { name: 'Edit first' }).click()
  await approval.getByLabel('title').fill('My checklist')
  await approval.getByRole('button', { name: 'Approve with changes' }).click()
  await expectDone(page)
  await expect(card(page)).toContainText('Saved note · “My checklist”')
  await expect(answerText(page)).toContainText('Saved as notes/My checklist.md')

  await page.goto('/documents')
  await expect(page.getByTestId('document-row').filter({ hasText: 'notes/My checklist.md' })).toBeVisible()
})

test('a rejected tool doesn’t run, and the model is told', async ({ page }) => {
  await register(page)
  await ask(page, 'Please save a note about this')
  await expect(page.getByTestId('approval-card')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Reject' }).click()
  await expectDone(page)
  await expect(card(page)).toContainText('Save note rejected')
  await expect(answerText(page)).toContainText('The user declined')
  await page.goto('/documents')
  await expect(page.getByTestId('document-row')).toHaveCount(0)
})
