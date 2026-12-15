import { randomUUID } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { openMenuIfNeeded, sendFromComposer } from '../e2e/fixtures'

const PASSWORD = 'correct horse battery'
const LAST_WORDS = 'these are its last words.'

const answer = (page: Page) => page.getByTestId('assistant-message').last()
const answerText = (page: Page) => answer(page).getByTestId('answer-text')
const welcome = (page: Page) => page.getByRole('heading', { name: 'What are you learning today?' })

async function register(page: Page): Promise<string> {
  const email = `${randomUUID()}@example.com`
  await page.goto('/register')
  await page.getByLabel('Name').fill('Test User')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByLabel('Password').press('Enter')
  await expect(welcome(page)).toBeVisible()
  return email
}

async function signOut(page: Page) {
  await openMenuIfNeeded(page)
  await page.getByRole('button', { name: /^Account:/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
}

async function expectComplete(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', /complete/, { timeout: 30_000 })
  await expect(answerText(page)).toContainText(LAST_WORDS)
}

async function anotherVisitor(browser: Browser, baseURL: string | undefined) {
  return (await browser.newContext({ baseURL })).newPage()
}

test('register, chat, sign out, and find the chat again after signing in', async ({ page }) => {
  const email = await register(page)
  await sendFromComposer(page, 'Does this reach Postgres?')
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Does this reach Postgres?')
  await expectComplete(page)
  const live = await answerText(page).innerText()

  await page.reload()
  await expect(page.getByTestId('user-message')).toHaveText('Does this reach Postgres?')
  expect(await answerText(page).innerText()).toBe(live)

  const chat = page.url()
  await signOut(page)
  await page.goto(chat)
  await expect(page).toHaveURL(/\/login\?next=/)
  await page.getByLabel('Email').fill(email.toUpperCase())
  await page.getByLabel('Password').fill('not the password')
  await page.getByLabel('Password').press('Enter')
  await expect(page.getByTestId('auth-error')).toHaveText('Email or password is incorrect.')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByLabel('Password').press('Enter')
  await expect(page).toHaveURL(chat)
  await expect(answerText(page)).toContainText(LAST_WORDS)
})

test('a refresh in the middle of an answer continues it, with nothing lost or repeated', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'Answer slowly')
  await expect(answerText(page)).toContainText('No model has read')
  await page.reload()
  await expect(answerText(page)).toContainText('This is a stubbed reply')
  await expect(answer(page)).not.toHaveAttribute('data-status', /complete/)
  await expectComplete(page)
  const live = await answerText(page).innerText()
  expect(live.split('stubbed reply')).toHaveLength(2)
  expect(live.split(LAST_WORDS)).toHaveLength(2)
  await page.reload()
  await expectComplete(page)
  expect(await answerText(page).innerText()).toBe(live)
})

test('a second message continues the same chat', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'One')
  await expectComplete(page)
  await sendFromComposer(page, 'Two')
  await expect(page.getByTestId('user-message')).toHaveCount(2)
  await expect(answerText(page)).toContainText('now has 2 of your messages')
  await expectComplete(page)
})

test('another account cannot open the chat or see it in the sidebar', async ({ page, browser, baseURL }) => {
  await register(page)
  await sendFromComposer(page, 'My private question')
  await expectComplete(page)

  const other = await anotherVisitor(browser, baseURL)
  await register(other)
  await other.goto(page.url())
  await expect(other.getByRole('heading', { name: 'This chat doesn’t exist' })).toBeVisible()
  await expect(other.getByText('My private question')).toHaveCount(0)
  await other.context().close()
})

test('an email can only be registered once', async ({ page, browser, baseURL }) => {
  const email = await register(page)
  const other = await anotherVisitor(browser, baseURL)
  await other.goto('/register')
  await other.getByLabel('Name').fill('Someone Else')
  await other.getByLabel('Email').fill(email)
  await other.getByLabel('Password').fill(PASSWORD)
  await other.getByLabel('Password').press('Enter')
  await expect(other.getByText('An account with this email already exists.')).toBeVisible()
  await other.context().close()
})

test('a model that thinks shows its reasoning apart from the answer', async ({ page }) => {
  await register(page)
  await page.getByRole('button', { name: /^Model:/ }).click()
  await page.getByRole('menuitemradio', { name: /DeepSeek R1/ }).click()
  await sendFromComposer(page, 'Think about it')
  await expectComplete(page)
  await expect(answerText(page)).not.toContainText('reasoning model thinks')
  await expect(answer(page).getByTestId('answer-meta')).toContainText('deepseek-r1')
})

test('stopping keeps the text so far, and the chat goes on', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'A long one, please')
  await expect(answerText(page)).toContainText('stubbed reply')
  await page.getByRole('button', { name: 'Stop generating' }).click()
  await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
  const kept = await answerText(page).innerText()
  await page.reload()
  await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
  expect(await answerText(page).innerText()).toBe(kept)
  await sendFromComposer(page, 'Next')
  await expect(page.getByTestId('user-message')).toHaveCount(2)
  await expectComplete(page)
})

test('an answer that breaks off can be retried, and both versions stay', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, `Please crash ${randomUUID()}`)
  await expect(answer(page)).toHaveAttribute('data-status', 'failed')
  await expect(answerText(page)).toContainText('It breaks off in the middle')
  await expect(page.getByText('The model stopped in the middle of its answer.')).toBeVisible()
  await page.getByRole('button', { name: /^(Retry|Try again)$/ }).click()
  await expectComplete(page)
  await expect(page.getByText(/2 ?(\/|of) ?2/).first()).toBeVisible()
})

test('a model that is not installed says how to install it', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'Use the missing model')
  await expect(page.getByText(/ollama pull qwen2\.5:7b/)).toBeVisible()
  await page.getByRole('button', { name: /^Model:/ }).click()
  await expect(page.getByRole('menuitemradio', { name: /Llama 3\.1 8B/ })).toContainText('Not installed')
})

test('a second chat waits for the first, and says so', async ({ page }) => {
  await register(page)
  await sendFromComposer(page, 'A long one, please')
  await expect(answerText(page)).toContainText('stubbed reply')
  const first = page.url()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(welcome(page)).toBeVisible()
  await sendFromComposer(page, 'Quick question')
  await expect(answer(page)).toHaveAttribute('data-status', 'queued')
  await page.getByRole('button', { name: 'Stop generating' }).or(page.getByRole('button', { name: /Cancel/ })).first().click()
  await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')

  // The first chat kept writing all along. Stop it, so that the next test doesn't wait for it.
  await page.goto(first)
  await page.getByRole('button', { name: 'Stop generating' }).click()
  await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
})
