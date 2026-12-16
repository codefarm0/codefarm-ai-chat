import { expect, test, type Page } from '@playwright/test'
import { sendFromComposer } from '../e2e/fixtures'
import { answer, expectComplete, register } from './helpers'

/** The nth question of a chat. Waits for its own answer, because the one before is complete already. */
async function ask(page: Page, n: number, text: string) {
  await sendFromComposer(page, text)
  await expect(page.getByTestId('assistant-message')).toHaveCount(n)
  await expectComplete(page)
}

async function openPanel(page: Page) {
  await answer(page).getByRole('button', { name: 'Under the hood' }).click()
  return page.getByTestId('inspector')
}

test('Under the hood shows what the model was given', async ({ page }) => {
  await register(page)
  await ask(page, 1, 'One')
  await ask(page, 2, 'Two')

  const panel = await openPanel(page)
  const layers = panel.getByTestId('context-layers')
  await expect(layers).toContainText('System instructionsgeneral@v1')
  await expect(layers).toContainText('Recent messages2 of 2')
  await expect(layers).toContainText('Summarynot needed yet')
  await expect(panel.getByTestId('truncation')).toContainText('No truncation.')
  await expect(panel).toContainText('system/general@v1')
})

test('a chat that outgrows the window goes on with a summary', async ({ page }) => {
  await register(page)
  for (let i = 1; i <= 5; i++) {
    await ask(page, i, `Part ${i} ${'of my big notes '.repeat(900)}`)
  }
  const panel = await openPanel(page)
  await expect(panel.getByTestId('context-layers')).toContainText(/Summaryof \d+ messages/)
  await expect(panel.getByTestId('truncation')).toContainText('No truncation.')
})
