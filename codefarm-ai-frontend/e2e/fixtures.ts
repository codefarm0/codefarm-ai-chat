import { test as base, expect, type Page } from '@playwright/test'

type Settings = { scenario?: string; ollamaDown?: boolean; delayScale?: number }

/**
 * Presets the mock's toolbar settings before the app first boots. Runs once per test, so a
 * page reload keeps the settings and the saved mock data, like a real browser would.
 */
export async function mockSettings(page: Page, settings: Settings) {
  await page.addInitScript((s) => {
    if (sessionStorage.getItem('e2e.seeded')) return
    sessionStorage.setItem('e2e.seeded', '1')
    localStorage.setItem('codefarm.mock.settings', JSON.stringify({ scenario: 'normal', ollamaDown: false, delayScale: 0.25, ...s }))
  }, settings)
}

/** Opens the sidebar drawer on a phone; does nothing on desktop. */
export async function openMenuIfNeeded(page: Page) {
  if (base.info().project.name === 'phone') await page.getByRole('button', { name: 'Open menu' }).click()
}

export async function openConversation(page: Page, title: string) {
  await openMenuIfNeeded(page)
  await page.getByRole('navigation', { name: 'Conversations' }).getByRole('link', { name: title }).click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

export async function sendFromComposer(page: Page, text: string) {
  await page.getByTestId('composer-input').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
}

/** Changes a mock setting through the Mock toolbar, as a developer would. */
export async function useToolbar(page: Page, change: (panel: ReturnType<Page["getByRole"]>) => Promise<unknown>) {
  await page.getByTestId('dev-toolbar').getByRole('button').first().click()
  const panel = page.getByRole('region', { name: 'Mock API controls' })
  await change(panel)
  await panel.getByRole('button', { name: 'Close mock controls' }).click()
}

export type MockWindow = { __mock: { connections: Array<{ generationId: string; lastEventId: number | null }> } }

export const test = base
export { expect }
