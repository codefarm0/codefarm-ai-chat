import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'

export const PASSWORD = 'correct horse battery'
export const LAST_WORDS = 'these are its last words.'

export const answer = (page: Page) => page.getByTestId('assistant-message').last()
export const answerText = (page: Page) => answer(page).getByTestId('answer-text')
export const welcome = (page: Page) => page.getByRole('heading', { name: 'What are you learning today?' })

export async function register(page: Page): Promise<string> {
  const email = `${randomUUID()}@example.com`
  await page.goto('/register')
  await page.getByLabel('Name').fill('Test User')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByLabel('Password').press('Enter')
  await expect(welcome(page)).toBeVisible()
  return email
}

export async function expectComplete(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', /complete/, { timeout: 30_000 })
  await expect(answerText(page)).toContainText(LAST_WORDS)
}
