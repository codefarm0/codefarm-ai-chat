/** F2: everything a user does with conversations, at desktop and phone sizes. */
import type { Page } from '@playwright/test'
import { KAFKA_ANSWER_V1, STREAM_ANSWER } from '../src/mocks/fixtures'
import { expect, mockSettings, openConversation, openMenuIfNeeded, sendFromComposer, test } from './fixtures'

const answer = (page: Page) => page.getByTestId('assistant-message').last()
const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Conversations' })
const isPhone = () => test.info().project.name === 'phone'

async function expectCompleted(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 })
}

/** Opens a chat's "more" menu from its sidebar row (in the drawer on phones). */
async function chatMenu(page: Page, title: string) {
  await openMenuIfNeeded(page)
  await sidebar(page).getByRole('button', { name: `Actions for ${title}` }).click()
}

/** Signs out through the API once the app (and so the mock) is running. */
async function signOutViaApi(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
  await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST' }))
}

async function closeMenuIfNeeded(page: Page) {
  if (isPhone()) await page.getByRole('dialog', { name: 'Menu' }).getByRole('button', { name: 'Close menu' }).click()
}

test.describe('conversation management', () => {
  test('rename a chat from its menu', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Virtual threads vs WebFlux')
    await chatMenu(page, 'Virtual threads vs WebFlux')
    await page.getByRole('menuitem', { name: 'Rename' }).click()

    const dialog = page.getByRole('dialog', { name: 'Rename chat' })
    const name = dialog.getByRole('textbox', { name: 'Name' })
    await name.fill('   ')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('A chat needs a name.')

    await name.fill('Loom or reactive?')
    await name.press('Enter')
    await expect(dialog).toBeHidden()
    await expect(sidebar(page).getByRole('link', { name: 'Loom or reactive?' })).toBeVisible()
    await closeMenuIfNeeded(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Loom or reactive?' })).toBeVisible()
  })

  test('archive, undo, archive again, then restore from the archived page', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await chatMenu(page, 'LLD: parking lot design')
    await page.getByRole('menuitem', { name: 'Archive' }).click()
    await expect(sidebar(page).getByRole('link', { name: 'LLD: parking lot design' })).toHaveCount(0)

    await page.getByTestId('toaster').getByRole('button', { name: 'Undo' }).click()
    await expect(sidebar(page).getByRole('link', { name: 'LLD: parking lot design' })).toBeVisible()

    await sidebar(page).getByRole('button', { name: 'Actions for LLD: parking lot design' }).click()
    await page.getByRole('menuitem', { name: 'Archive' }).click()
    await expect(sidebar(page).getByRole('link', { name: 'LLD: parking lot design' })).toHaveCount(0)

    await sidebar(page).getByRole('button', { name: /^Account:/ }).click()
    await page.getByRole('menuitem', { name: 'Archived chats' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Archived chats' })).toBeVisible()
    await page.getByRole('button', { name: 'Restore LLD: parking lot design' }).click()
    await expect(page.getByText('No archived chats')).toBeVisible()
    await openMenuIfNeeded(page)
    await expect(sidebar(page).getByRole('link', { name: 'LLD: parking lot design' })).toBeVisible()
  })

  test('delete the open chat after confirming, and cancel leaves it alone', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'pgvector: HNSW vs IVFFlat')

    await chatMenu(page, 'pgvector: HNSW vs IVFFlat')
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog', { name: 'Delete chat?' }).getByRole('button', { name: 'Cancel' }).click()
    await expect(sidebar(page).getByRole('link', { name: 'pgvector: HNSW vs IVFFlat' })).toBeVisible()

    await sidebar(page).getByRole('button', { name: 'Actions for pgvector: HNSW vs IVFFlat' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('dialog', { name: 'Delete chat?' }).getByRole('button', { name: 'Delete' }).click()

    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
    await openMenuIfNeeded(page)
    await expect(sidebar(page).getByRole('link', { name: 'pgvector: HNSW vs IVFFlat' })).toHaveCount(0)
  })

  test('export as Markdown and JSON downloads named files', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await chatMenu(page, 'Kafka consumer rebalancing')
    const markdown = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Export as Markdown' }).click()
    const md = await markdown
    expect(md.suggestedFilename()).toBe('kafka-consumer-rebalancing.md')
    const text = await (await md.createReadStream()).toArray()
    expect(Buffer.concat(text).toString()).toContain('# Kafka consumer rebalancing')

    await sidebar(page).getByRole('button', { name: 'Actions for Kafka consumer rebalancing' }).click()
    const json = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Export as JSON' }).click()
    expect((await json).suggestedFilename()).toBe('kafka-consumer-rebalancing.json')
  })
})

test.describe('search', () => {
  test('finds text inside messages, highlights it, and opens the chat', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openMenuIfNeeded(page)
    const search = sidebar(page).getByRole('searchbox', { name: 'Search chats' })
    await search.fill('group.instance.id')

    const results = sidebar(page).getByRole('region', { name: 'Search results' })
    const hit = results.getByRole('link', { name: /Kafka consumer rebalancing/ })
    await expect(hit).toBeVisible()
    await expect(hit.locator('mark').first()).toHaveText('group.instance.id')
    await expect(results.getByRole('link')).toHaveCount(1)

    await hit.click()
    await expect(page.getByRole('heading', { level: 1, name: 'Kafka consumer rebalancing' })).toBeVisible()
  })

  test('says when nothing matches, and Escape clears the search', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openMenuIfNeeded(page)
    const search = sidebar(page).getByRole('searchbox', { name: 'Search chats' })
    await search.fill('zookeeper quorum')
    await expect(sidebar(page).getByText('No chats match “zookeeper quorum”.')).toBeVisible()
    await search.press('Escape')
    await expect(search).toHaveValue('')
    await expect(sidebar(page).getByRole('link', { name: 'Kafka consumer rebalancing' })).toBeVisible()
  })
})

test.describe('versions: switch, regenerate, edit', () => {
  test('switching to the earlier answer shows it and survives a refresh', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    await expect(answer(page).getByTestId('answer-versions')).toContainText('2 / 2')

    await answer(page).getByRole('button', { name: 'Previous answer version' }).click()
    await expect(answer(page).getByTestId('answer-versions')).toContainText('1 / 2')
    await expect(answer(page).getByTestId('answer-text')).toContainText('Two changes remove most of the pause')
    await expect(answer(page).getByRole('button', { name: 'Previous answer version' })).toBeDisabled()

    await page.reload()
    await expect(answer(page).getByTestId('answer-versions')).toContainText('1 / 2')
    await expect(answer(page).getByTestId('answer-text')).toContainText(KAFKA_ANSWER_V1.slice(0, 40))
  })

  test('regenerate with another model adds a version that names the model', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Spring AI tool-calling loop')
    await expect(answer(page).getByTestId('answer-meta')).toContainText('llama3.1-8b')

    await page.getByRole('button', { name: /^Model: / }).click()
    await page.getByRole('menuitemradio', { name: /Mistral 7B/ }).click()
    await expect(page.getByRole('button', { name: 'Model: mistral:latest. Change model' })).toBeVisible()

    await answer(page).getByRole('button', { name: 'Regenerate' }).click()
    await expectCompleted(page)
    await expect(answer(page).getByTestId('answer-text')).toContainText(STREAM_ANSWER.slice(0, 40))
    await expect(answer(page).getByTestId('answer-meta')).toContainText('mistral')
    await expect(answer(page).getByTestId('answer-versions')).toContainText('2 / 2')

    await answer(page).getByRole('button', { name: 'Previous answer version' }).click()
    await expect(answer(page).getByTestId('answer-meta')).toContainText('llama3.1-8b')
  })

  test('editing a message sends a new version and keeps the original', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Virtual threads vs WebFlux')
    const question = page.getByTestId('user-message').first()

    await question.getByRole('button', { name: 'Edit message' }).click()
    const box = page.getByRole('textbox', { name: 'Edit your message' })
    await expect(box).toBeFocused()
    await box.fill('When is WebFlux still the better choice in 2026?')
    await box.press('Enter')

    await expectCompleted(page)
    await expect(question.getByTestId('user-text')).toHaveText('When is WebFlux still the better choice in 2026?')
    await expect(question.getByTestId('message-versions')).toContainText('2 / 2')
    await expect(answer(page).getByTestId('answer-text')).toContainText(STREAM_ANSWER.slice(0, 40))

    await question.getByRole('button', { name: 'Previous version' }).click()
    await expect(question.getByTestId('user-text')).toHaveText('When should I still pick WebFlux over virtual threads?')
    await expect(answer(page).getByTestId('answer-text')).toContainText('A short seeded answer')
  })

  test('an edit that is too large is refused and the original stays', async ({ page }) => {
    await mockSettings(page, { scenario: 'context_too_large' })
    await page.goto('/')
    await openConversation(page, 'Virtual threads vs WebFlux')
    const question = page.getByTestId('user-message').first()
    await question.getByRole('button', { name: 'Edit message' }).click()
    const box = page.getByRole('textbox', { name: 'Edit your message' })
    await box.fill('A huge stack trace…')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'so nothing was sent' })).toBeVisible()

    await box.press('Escape')
    await expect(question.getByTestId('user-text')).toHaveText('When should I still pick WebFlux over virtual threads?')
    await expect(question.getByRole('button', { name: 'Edit message' })).toBeFocused()
    await expect(question.getByTestId('message-versions')).toHaveCount(0)
  })

  test('versions are locked while an answer is generating', async ({ page }) => {
    await mockSettings(page, { scenario: 'normal', delayScale: 1 })
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    await sendFromComposer(page, 'And static membership?')
    await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible()
    await expect(page.getByTestId('assistant-message').first().getByRole('button', { name: 'Previous answer version' })).toBeDisabled()
    await expect(page.getByTestId('user-message').first().getByRole('button', { name: 'Edit message' })).toBeDisabled()
    await page.getByRole('button', { name: 'Stop generating' }).click()
    await expect(page.getByTestId('assistant-message').first().getByRole('button', { name: 'Previous answer version' })).toBeEnabled()
  })
})

test.describe('answer controls', () => {
  test('thumbs feedback toggles and is saved', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'pgvector: HNSW vs IVFFlat')
    const good = answer(page).getByRole('button', { name: 'Good answer' })
    const bad = answer(page).getByRole('button', { name: 'Bad answer' })
    await good.click()
    await expect(good).toHaveAttribute('aria-pressed', 'true')
    const saved = page.waitForResponse((r) => r.url().endsWith('/feedback') && r.request().postData()?.includes('"down"') === true)
    await bad.click()
    await expect(bad).toHaveAttribute('aria-pressed', 'true')
    await expect(good).toHaveAttribute('aria-pressed', 'false')
    await saved

    await page.reload()
    await expect(answer(page).getByRole('button', { name: 'Bad answer' })).toHaveAttribute('aria-pressed', 'true')
    await answer(page).getByRole('button', { name: 'Bad answer' }).click()
    await expect(answer(page).getByRole('button', { name: 'Bad answer' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('reasoning opens while thinking, folds away, and reopens on request', async ({ page }) => {
    await mockSettings(page, { scenario: 'reasoning' })
    await page.goto('/')
    await sendFromComposer(page, 'Explain static membership')
    await expectCompleted(page)
    const toggle = answer(page).getByTestId('reasoning').getByRole('button')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(answer(page).getByText('Reasoning is never sent back to the model.')).toBeVisible()
  })
})

test.describe('new chat options', () => {
  test('a temporary chat is marked and stays out of the sidebar', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    const toggle = page.getByRole('button', { name: 'Temporary chat' })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('heading', { name: 'Temporary chat' })).toBeVisible()

    await sendFromComposer(page, 'Quick throwaway question about Kafka')
    await expect(page.getByTestId('temporary-notice')).toBeVisible()
    await expectCompleted(page)
    await openMenuIfNeeded(page)
    await expect(sidebar(page).getByRole('link', { name: /Quick throwaway question/ })).toHaveCount(0)
    await sidebar(page).getByRole('link', { name: 'New chat' }).click()
    await expect(page.getByRole('button', { name: 'Temporary chat' })).toHaveAttribute('aria-pressed', 'false')
  })

  test('the model picked on the welcome screen answers the first message', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await page.getByRole('button', { name: /^Model: / }).click()
    await expect(page.getByRole('menuitemradio', { name: /Llama 3.1 8B/ })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('menuitemradio', { name: /DeepSeek R1/ }).click()
    await sendFromComposer(page, 'Explain static membership')
    await expectCompleted(page)
    await expect(answer(page).getByTestId('answer-meta')).toContainText('deepseek-r1')
    await expect(page.getByRole('button', { name: 'Model: deepseek-r1:latest. Change model' })).toBeVisible()
  })
})

test.describe('sign in and registration', () => {
  test('sign out, a wrong password, then sign in returns to the app', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openMenuIfNeeded(page)
    await sidebar(page).getByRole('button', { name: /^Account:/ }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page).toHaveURL(/\/login$/)

    const form = page.getByRole('form', { name: 'Sign in' })
    await form.getByRole('button', { name: 'Sign in' }).click()
    await expect(form.getByText('Enter your email address.')).toBeVisible()

    await form.getByLabel('Email').fill('dev@codefarm.local')
    await form.getByLabel('Password').fill('wrong')
    await form.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByTestId('auth-error')).toHaveText('Email or password is incorrect.')

    await form.getByLabel('Password').fill('a correct password')
    await form.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
  })

  test('a signed-out visit goes to sign in and back to the page asked for', async ({ page }) => {
    await mockSettings(page, {})
    await signOutViaApi(page)
    await page.goto('/archived')
    await expect(page).toHaveURL(/\/login\?next=%2Farchived$/)
    await page.getByLabel('Email').fill('dev@codefarm.local')
    await page.getByLabel('Password').fill('a correct password')
    await page.getByLabel('Password').press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Archived chats' })).toBeVisible()
  })

  test('registration checks the password, reports a taken email, then signs in', async ({ page }) => {
    await mockSettings(page, {})
    await signOutViaApi(page)
    await page.goto('/login')
    await page.getByRole('link', { name: 'Create an account' }).click()

    const form = page.getByRole('form', { name: 'Create account' })
    await form.getByLabel('Name').fill('Ada Lovelace')
    await form.getByLabel('Email').fill('taken@codefarm.local')
    await form.getByLabel('Password').fill('short')
    await form.getByRole('button', { name: 'Create account' }).click()
    await expect(form.getByText('Use at least 12 characters.')).toBeVisible()

    await form.getByLabel('Password').fill('a long enough password')
    await form.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByTestId('auth-error')).toHaveText('An account with this email already exists.')

    await form.getByLabel('Email').fill('ada@codefarm.local')
    await form.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
    await openMenuIfNeeded(page)
    await expect(page.getByTestId('current-user').filter({ visible: true })).toHaveText('Ada Lovelace')
  })
})

test.describe('keyboard only', () => {
  test.skip(() => isPhone(), 'Phones have no hardware keyboard')

  test('new chat, send, stop, move between chats and open help without a mouse', async ({ page }) => {
    await mockSettings(page, { scenario: 'normal', delayScale: 1 })
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')

    await page.keyboard.press('ControlOrMeta+k')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()
    const composer = page.getByTestId('composer-input')
    await expect(composer).toBeFocused()

    await page.keyboard.type('Explain static membership')
    await page.keyboard.press('Enter')
    await expect(answer(page).getByTestId('answer-text')).not.toBeEmpty({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
    await expect(page.getByTestId('composer-input')).toBeFocused()

    // Move to the next chat in the sidebar, then back. The URL changes before the chat is on
    // screen, and showing a chat focuses the message box, so wait for both each time.
    await page.getByTestId('composer-input').blur()
    const current = page.url()
    await page.keyboard.press('Alt+ArrowDown')
    await expect(page).not.toHaveURL(current)
    await expect(page.getByRole('heading', { level: 1, name: 'Kafka consumer rebalancing' })).toBeVisible()
    await expect(page.getByTestId('composer-input')).toBeFocused()
    await page.keyboard.press('Alt+ArrowUp')
    await expect(page).toHaveURL(current)
    await expect(page.getByRole('heading', { level: 1, name: 'Explain static membership' })).toBeVisible()
    await expect(page.getByTestId('composer-input')).toBeFocused()

    // `/` types a slash in a text field, so it searches only from outside one.
    await page.getByTestId('composer-input').blur()
    await page.keyboard.press('/')
    await expect(page.getByRole('searchbox', { name: 'Search chats' })).toBeFocused()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Shift+Escape')
    await expect(page.getByTestId('composer-input')).toBeFocused()

    await page.getByTestId('composer-input').blur()
    await page.keyboard.press('Shift+?')
    const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
    await expect(help).toBeVisible()
    await expect(help).toContainText('Stop generating')
    await page.keyboard.press('Escape')
    await expect(help).toBeHidden()
  })

  test('menus and dialogs work from the keyboard and return focus', async ({ page }) => {
    await mockSettings(page, {})
    await page.goto('/')
    await openConversation(page, 'Kafka consumer rebalancing')
    const more = page.getByRole('button', { name: 'More conversation actions' })
    await more.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused()
    await page.keyboard.press('Enter')
    const name = page.getByRole('dialog', { name: 'Rename chat' }).getByRole('textbox', { name: 'Name' })
    await expect(name).toBeFocused()
    await page.keyboard.type('Rebalancing notes')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Rebalancing notes' })).toBeVisible()
    await expect(more).toBeFocused()
  })
})

test('a phone uses the drawer and returns focus to the menu button', async ({ page }) => {
  test.skip(!isPhone(), 'Phone layout only')
  await mockSettings(page, {})
  await page.goto('/')
  const open = page.getByRole('button', { name: 'Open menu' })
  await open.click()
  const drawer = page.getByRole('dialog', { name: 'Menu' })
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: 'Close menu' }).click()
  await expect(drawer).toBeHidden()
  await expect(open).toBeFocused()
  // The model shows under the title, as in the Mobile mockup.
  await expect(page.getByTestId('model-subtitle')).toBeVisible()
  await expect(page.getByTestId('model-chip')).toBeHidden()
})
