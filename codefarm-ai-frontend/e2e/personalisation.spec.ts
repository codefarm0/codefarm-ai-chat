/** F4: settings, memory and assistants, at desktop and phone sizes. */
import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { COACH_ANSWER, MEMORY_OFF_ANSWER } from '../src/mocks/fixtures'
import { expect, mockSettings, openMenuIfNeeded, sendFromComposer, test } from './fixtures'

const isPhone = () => test.info().project.name === 'phone'
const answer = (page: Page) => page.getByTestId('assistant-message').last()
const memory = (page: Page, text: string) => page.getByTestId('memory').filter({ hasText: text })
const header = (page: Page, what: 'assistant' | 'model') => page.getByTestId(`${what}-${isPhone() ? 'subtitle' : 'chip'}`)

async function open(page: Page, path: string, heading: string) {
  await mockSettings(page, {})
  await page.goto(path)
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
}

async function expectCompleted(page: Page) {
  await expect(answer(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 })
}

/** The Memories row of Under the hood for the latest answer. */
async function memoriesUsed(page: Page) {
  await answer(page).locator('[data-inspect]').click()
  const row = page.getByTestId('context-layers').getByRole('listitem').filter({ hasText: 'Memories' })
  await expect(row).toBeVisible()
  const text = await row.innerText()
  await page.getByRole('button', { name: 'Close panel' }).click()
  return text
}

test.describe('settings', () => {
  test('opens from the account menu, and each section has its own address', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    await openMenuIfNeeded(page)
    await page.getByRole('button', { name: /^Account:/ }).click()
    await page.getByRole('menuitem', { name: 'Settings and memory' }).click()
    await expect(page).toHaveURL(/\/settings\/profile$/)
    const sections = page.getByRole('navigation', { name: 'Settings sections' })
    for (const [name, url] of [['Personalisation', 'personalisation'], ['Models', 'models'], ['Tools', 'tools'], ['Usage', 'usage'], ['Data and export', 'data']] as const) {
      await sections.getByRole('link', { name }).click()
      await expect(page).toHaveURL(new RegExp(`/settings/${url}$`))
      await expect(sections.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    }
  })

  test('tools: built-in ones and MCP servers, and which ask first', async ({ page }) => {
    await open(page, '/settings/tools', 'Built-in tools')
    const builtIn = page.getByRole('list', { name: 'Built-in tools' })
    await expect(builtIn.getByTestId('tool-row')).toHaveCount(7)
    await expect(builtIn.getByTestId('tool-row').filter({ hasText: 'Save note' })).toContainText('Asks first')
    await expect(builtIn.getByTestId('tool-row').filter({ hasText: 'Web search' })).toContainText('Runs without asking')
    const time = page.getByRole('list', { name: 'Tools of time' })
    await expect(time.getByTestId('tool-row').filter({ hasText: 'convert_time' })).toContainText('Asks first')
  })

  test('saves the name, and explains an empty one', async ({ page }) => {
    await open(page, '/settings/profile', 'Profile')
    const name = page.getByLabel('Name', { exact: true })
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled()
    await name.fill('  ')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Enter your name.')).toBeVisible()
    await expect(name).toBeFocused()
    await name.fill('Sam Lee')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText('Profile saved')).toBeVisible()
    await openMenuIfNeeded(page)
    await expect(page.getByRole('button', { name: 'Account: Sam Lee' })).toBeVisible()
  })

  test('custom instructions are kept, and leaving with changes asks first', async ({ page }) => {
    await open(page, '/settings/personalisation', 'Custom instructions')
    const box = page.getByLabel('What should Codefarm AI know about how you work?')
    const sections = page.getByRole('navigation', { name: 'Settings sections' })
    await box.fill('Always show the trade-offs.')
    await sections.getByRole('link', { name: 'Models' }).click()
    const ask = page.getByRole('dialog', { name: 'Discard changes?' })
    await ask.getByRole('button', { name: 'Cancel' }).click()
    await expect(box).toHaveValue('Always show the trade-offs.')
    await page.getByRole('button', { name: 'Save instructions' }).click()
    await expect(page.getByText('Instructions saved')).toBeVisible()
    await sections.getByRole('link', { name: 'Models' }).click()
    await sections.getByRole('link', { name: 'Personalisation' }).click()
    await expect(box).toHaveValue('Always show the trade-offs.')

    await box.fill('Something else')
    await sections.getByRole('link', { name: 'Models' }).click()
    await ask.getByRole('button', { name: 'Discard changes' }).click()
    await expect(page).toHaveURL(/models$/)
  })

  test('the default model is used for new chats', async ({ page }) => {
    await open(page, '/settings/models', 'Default model')
    await page.getByLabel('Model for new chats').selectOption('deepseek-r1')
    await expect(page.getByText('Default model saved')).toBeVisible()
    await page.goto('/')
    await expect(header(page, 'model')).toContainText('deepseek-r1')
  })

  test('shows usage, exports the data, and deletes the account only with the password', async ({ page }) => {
    await open(page, '/settings/usage', 'Usage')
    await expect(page.getByTestId('usage-table').getByRole('row', { name: /Total/ })).toBeVisible()

    await page.getByRole('link', { name: 'Data and export' }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export data' }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^codefarm-ai-export-.*\.json$/)
    expect(JSON.parse(await readFile(await file.path(), 'utf8')).memories).toHaveLength(5)

    await page.getByRole('button', { name: 'Delete account' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete your account?' })
    await dialog.getByLabel('Your password').fill('wrong')
    await dialog.getByRole('button', { name: 'Delete account' }).click()
    await expect(dialog.getByText('That password is incorrect.')).toBeVisible()
    await dialog.getByLabel('Your password').fill('a long password')
    await dialog.getByRole('button', { name: 'Delete account' }).click()
    await expect(page).toHaveURL(/\/login$/)
  })
})

test.describe('memory', () => {
  test('accept and dismiss suggestions', async ({ page }) => {
    await open(page, '/settings/personalisation', 'Memory')
    const text = 'Is preparing for system-design interviews.'
    await page.getByRole('button', { name: `Save: ${text}` }).click()
    await expect(memory(page, text)).toHaveAttribute('data-status', 'active')
    await expect(page.getByTestId('memory-suggestions')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Add memory' })).toBeFocused()

    await page.goto('/')
    await sendFromComposer(page, 'I prefer constructor injection. Show me an example.')
    await expectCompleted(page)
    await page.goto('/settings/personalisation')
    await page.getByRole('button', { name: 'Dismiss: Prefers constructor injection.' }).click()
    await expect(page.getByTestId('memory-suggestions')).toHaveCount(0)
    await expect(memory(page, 'constructor injection')).toHaveCount(0)
  })

  test('add, search, edit, pause, resume and delete', async ({ page }) => {
    await open(page, '/settings/personalisation', 'Memory')
    const add = page.getByRole('button', { name: 'Add memory' })
    await add.click()
    const dialog = page.getByRole('dialog')
    const box = dialog.getByLabel('What should Codefarm AI remember?')
    await expect(box).toBeFocused()
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByText('Write something to remember.')).toBeVisible()
    await box.fill('uses gradle rather than maven.')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('You already have this memory.')
    await box.fill('Likes diagrams.')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(memory(page, 'Likes diagrams.')).toContainText('You added this')
    await expect(add).toBeFocused()

    await page.getByLabel('Search memories').fill('diagram')
    await expect(page.getByTestId('memory')).toHaveCount(1)
    await page.getByRole('button', { name: 'Edit: Likes diagrams.' }).click()
    await box.fill('Likes sequence diagrams.')
    await dialog.getByRole('button', { name: 'Save' }).click()
    const row = memory(page, 'Likes sequence diagrams.')
    await page.getByRole('button', { name: 'Pause: Likes sequence diagrams.' }).click()
    await expect(row).toContainText('Paused')
    await page.getByRole('button', { name: 'Resume: Likes sequence diagrams.' }).click()
    await expect(row).toContainText('Active')
    await page.getByRole('button', { name: 'Delete: Likes sequence diagrams.' }).click()
    await page.getByRole('dialog', { name: 'Delete memory?' }).getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('No memories match “diagram”.')).toBeVisible()
    await expect(add).toBeFocused()

    await page.getByRole('button', { name: 'Delete all memories' }).click()
    await page.getByRole('dialog', { name: 'Delete all memories?' }).getByRole('button', { name: 'Delete all' }).click()
    await page.getByLabel('Search memories').fill('')
    await expect(page.getByText(/^No memories yet/)).toBeVisible()
  })

  test('the global switch stops memories from being used or saved', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    await sendFromComposer(page, 'How should I structure a Spring service?')
    await expectCompleted(page)
    expect(await memoriesUsed(page)).toContain('1 relevant')

    await page.goto('/settings/personalisation')
    const toggle = page.getByRole('switch', { name: 'Memory' })
    await expect(toggle).toBeChecked()
    const saved = page.waitForResponse((r) => r.url().endsWith('/settings') && r.request().method() === 'PATCH')
    await toggle.click()
    await saved
    await expect(page.getByTestId('memory-off')).toBeVisible()
    await page.reload()
    await expect(toggle).not.toBeChecked()

    await page.goto('/')
    await sendFromComposer(page, 'How should I structure a Spring service?')
    await expectCompleted(page)
    expect(await memoriesUsed(page)).toContain('none used')
    await sendFromComposer(page, 'Remember that I deploy on Fridays')
    await expect(answer(page)).toContainText(MEMORY_OFF_ANSWER.split(',')[0]!)
  })

  test('"remember that…" saves a memory and shows it', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    await sendFromComposer(page, 'Remember that I deploy on Fridays')
    await expectCompleted(page)
    await expect(answer(page).getByTestId('tool-card')).toContainText('Saved to memory')
    await page.goto('/settings/personalisation')
    await expect(memory(page, 'I deploy on Fridays.')).toHaveAttribute('data-status', 'active')
  })

  test('puts the switch back when the server refuses', async ({ page }) => {
    await open(page, '/settings/personalisation', 'Memory')
    const toggle = page.getByRole('switch', { name: 'Memory' })
    await expect(toggle).toBeChecked()
    await page.evaluate(() => {
      const real = window.fetch
      window.fetch = async (input, init) => {
        const request = new Request(input, init)
        if (request.method === 'PATCH') throw new TypeError('offline')
        return real(request)
      }
    })
    await toggle.click()
    await expect(page.getByText(/Couldn’t reach the server/)).toBeVisible()
    await expect(toggle).toBeChecked()
  })
})

test.describe('assistants', () => {
  test('pick one for a new chat, with the keyboard too, and change it later', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    const group = page.getByRole('radiogroup', { name: 'Assistant' })
    await expect(group.getByRole('radio', { name: 'Tutor' })).toBeVisible()
    await group.getByRole('radio', { name: 'General' }).focus()
    await page.keyboard.press('ArrowRight', { delay: 80 })
    await expect(group.getByRole('radio', { name: 'Tutor' })).toBeChecked()
    await page.keyboard.press('ArrowRight', { delay: 80 })
    await expect(group.getByRole('radio', { name: 'Interview Coach' })).toBeChecked()
    await sendFromComposer(page, 'Design a URL shortener')
    await expectCompleted(page)
    await expect(answer(page)).toContainText(COACH_ANSWER.split('.')[0]!)
    await expect(header(page, 'assistant')).toHaveAccessibleName(/Interview Coach/)

    await header(page, 'assistant').click()
    await page.getByRole('menuitemradio', { name: /^General/ }).click()
    await expect(page.getByText('Next answers come from General')).toBeVisible()
    await page.reload()
    await expect(header(page, 'assistant')).toHaveAccessibleName(/General/)
    await page.goto('/')
    await expect(group.getByRole('radio', { name: 'General' })).toBeChecked()
  })

  test('the mock interview starter picks the coach', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    await page.getByRole('button', { name: /^Mock interview/ }).click()
    await expect(page.getByRole('radio', { name: 'Interview Coach' })).toBeChecked()
    await expect(page.getByTestId('composer-input')).toHaveValue(/URL shortener/)
  })

  test('create, use, edit and delete your own', async ({ page }) => {
    await open(page, '/assistants', 'Assistants')
    await page.getByRole('link', { name: 'New assistant' }).click()
    const form = page.getByRole('form', { name: 'New assistant' })
    await form.getByRole('button', { name: 'Create assistant' }).click()
    await expect(form.getByText('Give the assistant a name.')).toBeVisible()
    await expect(form.getByText('Say how the assistant should behave.')).toBeVisible()
    await form.getByLabel('Name').fill('SQL helper')
    await form.getByLabel('Instructions').fill('Explain query plans.')
    await form.getByLabel('Model', { exact: true }).selectOption('deepseek-r1')
    await form.getByRole('checkbox', { name: /Web search/ }).check()
    await form.getByRole('button', { name: 'Create assistant' }).click()

    const card = page.getByTestId('assistant-card').filter({ hasText: 'SQL helper' })
    await expect(card).toContainText('Web search')
    await card.getByRole('button', { name: 'Start a chat with SQL helper' }).click()
    await expect(page.getByRole('radio', { name: 'SQL helper' })).toBeChecked()
    await expect(header(page, 'model')).toContainText('deepseek-r1')
    await sendFromComposer(page, 'Explain this plan')
    await expectCompleted(page)
    await expect(header(page, 'assistant')).toHaveAccessibleName(/SQL helper/)
    const chat = page.url()

    await page.goto('/assistants')
    await page.getByRole('link', { name: 'Edit SQL helper' }).click()
    await expect(page.getByLabel('Model', { exact: true })).toHaveValue('deepseek-r1')
    await page.getByLabel('Name').fill('Query helper')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await page.getByRole('button', { name: 'Delete Query helper' }).click()
    await page.getByRole('dialog', { name: 'Delete Query helper?' }).getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText('Assistant deleted')).toBeVisible()
    await page.goto(chat)
    await expect(header(page, 'assistant')).toHaveAccessibleName(/General/)
  })

  test('duplicate a built-in one, which can’t be edited itself', async ({ page }) => {
    await open(page, '/assistants', 'Assistants')
    await expect(page.getByRole('link', { name: 'Edit Tutor' })).toHaveCount(0)
    await page.getByRole('link', { name: 'Duplicate Tutor' }).click()
    await expect(page.getByLabel('Name')).toHaveValue('Tutor copy')
    await expect(page.getByLabel('Instructions')).toHaveValue(/^You are the Tutor\./)
    await page.getByRole('button', { name: 'Create assistant' }).click()
    await expect(page.getByRole('link', { name: 'Edit Tutor copy' })).toBeVisible()
  })

  test('no page is wider than the screen', async ({ page }) => {
    await open(page, '/assistants', 'Assistants')
    for (const path of ['/', '/assistants', '/assistants/new', '/settings/profile', '/settings/personalisation', '/settings/models', '/settings/usage', '/settings/data']) {
      await page.goto(path)
      await expect(page.getByRole('heading').first()).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0)
    }
  })

  test('the coach gives feedback with a diagram, drawn safely', async ({ page }) => {
    await open(page, '/', 'What are you learning today?')
    await page.getByRole('radiogroup', { name: 'Assistant' }).getByRole('radio', { name: 'Interview Coach' }).click()
    await sendFromComposer(page, 'Design a URL shortener')
    await expectCompleted(page)
    await sendFromComposer(page, "I'm done, give me feedback")
    await expectCompleted(page)
    await expect(answer(page).getByRole('heading', { name: 'Next steps' })).toBeVisible()
    const diagram = answer(page).getByRole('img', { name: 'Diagram' })
    await expect(diagram.locator('svg')).toBeVisible()
    await expect(diagram).toContainText('Shortener service')
    await expect(diagram.locator('script, foreignObject')).toHaveCount(0)
  })
})

test.describe('diagrams', () => {
  test('a broken diagram shows as code, and the answer goes on', async ({ page }) => {
    await mockSettings(page, { scenario: 'diagram_invalid' })
    await page.goto('/')
    await sendFromComposer(page, 'Show me the flow')
    await expectCompleted(page)
    await expect(answer(page).getByRole('status').filter({ hasText: 'Couldn’t draw this diagram.' })).toBeVisible()
    await expect(answer(page).getByTestId('code-block')).toContainText('B[[API')
    await expect(answer(page)).toContainText('The rest of the answer still shows.')
    await expect(answer(page).getByRole('img', { name: 'Diagram' })).toHaveCount(0)
    // Mermaid must not leave its own error picture in the page.
    await expect(page.locator('body > [id^="dmermaid"]')).toHaveCount(0)
  })

  test('a diagram is drawn once the answer is finished, and its code can be copied', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
    await mockSettings(page, { scenario: 'diagram' })
    await page.goto('/')
    await sendFromComposer(page, 'Draw a URL shortener')
    await expectCompleted(page)
    await expect(answer(page).getByRole('img', { name: 'Diagram' }).locator('svg')).toBeVisible()
    await answer(page).getByRole('button', { name: 'Copy diagram code' }).click()
    await expect(answer(page).getByRole('button', { name: 'Diagram code copied' })).toBeVisible()
  })
})
