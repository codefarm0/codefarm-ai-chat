import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { openMenuIfNeeded, sendFromComposer } from '../e2e/fixtures'
import { answer, expectComplete, register } from './helpers'

const TITLE = 'A title from the stub'
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Conversations' })
const link = (page: Page, name: string) => sidebar(page).getByRole('link', { name })

/** On a phone the sidebar is a drawer, which may be open already. */
async function openSidebar(page: Page) {
  if (!(await sidebar(page).isVisible())) await openMenuIfNeeded(page)
}

async function action(page: Page, title: string, item: string) {
  await openSidebar(page)
  await sidebar(page).getByRole('button', { name: `Actions for ${title}` }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function titledChat(page: Page, question: string) {
  await register(page)
  await sendFromComposer(page, question)
  await expectComplete(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE, { timeout: 15_000 })
}

test('a chat gets a title by itself, can be renamed, and keeps that name', async ({ page }) => {
  await titledChat(page, 'What is a consumer group?')
  await openSidebar(page)
  await expect(link(page, TITLE)).toBeVisible()
  await action(page, TITLE, 'Rename')
  await page.getByRole('dialog').getByRole('textbox').fill('Kafka notes')
  await page.getByRole('dialog').getByRole('textbox').press('Enter')
  await expect(link(page, 'Kafka notes')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kafka notes')
  await openSidebar(page)
  await expect(link(page, 'Kafka notes')).toBeVisible()
})

test('search finds text inside messages', async ({ page }) => {
  await titledChat(page, 'Tell me about group.instance.id')
  await openSidebar(page)
  const search = sidebar(page).getByRole('searchbox', { name: 'Search chats' })
  const results = sidebar(page).getByRole('region', { name: 'Search results' })
  await search.fill('instan')
  await expect(results.getByRole('link')).toHaveCount(1)
  await expect(results.getByRole('link')).toContainText('Tell me about group.instance.id')
  await search.fill('zookeeper')
  await expect(results.getByText('No chats match')).toBeVisible()
})

test('a chat is archived, restored, exported and deleted', async ({ page }) => {
  await titledChat(page, 'Keep this')
  await openSidebar(page)
  await sidebar(page).getByRole('button', { name: `Actions for ${TITLE}` }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /Markdown/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('a-title-from-the-stub.md')
  expect(await readFile(await file.path(), 'utf8')).toContain('## You\n\nKeep this\n')

  await action(page, TITLE, 'Archive')
  await expect(link(page, TITLE)).toHaveCount(0)
  await page.goto('/archived')
  await page.getByRole('button', { name: `Restore ${TITLE}` }).click()
  await expect(page.getByText('No archived chats')).toBeVisible()

  await action(page, TITLE, 'Delete')
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /^Delete/ }).last().click()
  await expect(sidebar(page).getByText('No chats yet.')).toBeVisible()
})

test('deleting a chat stops its answer, so the next one starts at once', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'A long one, please')
  await expect(answer(page)).toContainText('stubbed reply')
  await action(page, 'A long one, please', 'Delete')
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: /^Delete/ }).last().click()
  await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
  await sendFromComposer(page, 'Next')
  await expectComplete(page)
})

test('older chats are loaded on request', async ({ page }) => {
  await register(page)
  await page.evaluate(async () => {
    const token = /XSRF-TOKEN=([^;]+)/.exec(document.cookie)![1]!
    for (let i = 1; i <= 35; i++) {
      const response = await fetch('/api/v1/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': token },
        body: JSON.stringify({ title: `Chat number ${i}.` }),
      })
      if (!response.ok) throw new Error(`${response.status}`)
    }
  })
  await page.reload()
  await openSidebar(page)
  await expect(link(page, 'Chat number 35.')).toBeVisible()
  await expect(link(page, 'Chat number 5.')).toHaveCount(0)
  await sidebar(page).getByRole('button', { name: 'Show older chats' }).click()
  await expect(link(page, 'Chat number 1.')).toBeVisible()
  await expect(sidebar(page).getByRole('link', { name: /^Chat number/ })).toHaveCount(35)
  await expect(sidebar(page).getByRole('button', { name: 'Show older chats' })).toHaveCount(0)
})
