import { STREAM_ANSWER } from '../src/mocks/fixtures'
import { expect, mockSettings, openConversation, sendFromComposer, test, useToolbar, type MockWindow } from './fixtures'

const FIRST_SENTENCE = 'Static membership gives each consumer a stable identity'
const LAST_WORDS = 'down instead.'

const answer = (page: import('@playwright/test').Page) => page.getByTestId('assistant-message').last()

/** The live answer holds exactly the scripted text: nothing lost, nothing repeated. */
async function expectFullAnswer(page: import('@playwright/test').Page) {
  await expect(answer(page)).toHaveAttribute('data-status', 'completed', { timeout: 30_000 })
  await expect(answer(page)).toHaveAttribute('data-chars', String(STREAM_ANSWER.length))
  const text = (await answer(page).getByTestId('answer-text').textContent()) ?? ''
  expect(text.split(FIRST_SENTENCE)).toHaveLength(2)
  expect(text).toContain(LAST_WORDS)
}

test('boots on mock data and renders a stored answer safely', async ({ page }) => {
  const remote: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('example.com')) remote.push(r.url())
  })
  await mockSettings(page, {})
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'What are you learning today?' })).toBeVisible()

  await openConversation(page, 'pgvector: HNSW vs IVFFlat')
  await expect(page.getByRole('heading', { level: 1, name: 'pgvector: HNSW vs IVFFlat' })).toBeVisible()
  await expect(answer(page).getByRole('table')).toBeVisible()
  await expect(answer(page).getByTestId('code-block')).toContainText('CREATE INDEX')
  await expect(answer(page).getByTestId('blocked-image')).toContainText('Image not loaded: HNSW layers diagram')
  await expect(answer(page).locator('img')).toHaveCount(0)
  expect(remote).toEqual([])

  await openConversation(page, 'Kafka consumer rebalancing')
  await expect(page.getByRole('button', { name: /Thought for 6 seconds/ }).or(page.getByText('Thought for 6 seconds'))).toBeVisible()
})

test('new chat: send, stream, and the chat appears in the sidebar', async ({ page }) => {
  await mockSettings(page, { scenario: 'normal' })
  await page.goto('/')
  await sendFromComposer(page, 'How does static membership help with rebalancing?')

  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/)
  await expect(page.getByTestId('user-message').last()).toHaveText('How does static membership help with rebalancing?')
  await expect(page.getByRole('button', { name: 'Stop generating' })).toBeVisible()
  await expectFullAnswer(page)
  await expect(answer(page).getByTestId('code-block')).toContainText('@KafkaListener')
  await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How does static membership help with')
})

test('stop keeps the partial answer and offers Regenerate', async ({ page }) => {
  await mockSettings(page, { scenario: 'normal', delayScale: 1 })
  await page.goto('/')
  await sendFromComposer(page, 'Explain static membership')
  await expect(answer(page).getByTestId('answer-text')).not.toBeEmpty({ timeout: 10_000 })
  await page.getByRole('button', { name: 'Stop generating' }).click()

  await expect(answer(page)).toHaveAttribute('data-status', 'cancelled')
  await expect(answer(page).getByTestId('stopped-badge')).toBeVisible()
  const chars = Number(await answer(page).getAttribute('data-chars'))
  expect(chars).toBeGreaterThan(0)
  expect(chars).toBeLessThan(STREAM_ANSWER.length)

  await useToolbar(page, (panel) => panel.getByLabel('Speed').selectOption('0.25'))
  await answer(page).getByRole('button', { name: 'Regenerate' }).click()
  await expectFullAnswer(page)
})

test('Ollama down: clear error, then Retry once it is back', async ({ page }) => {
  await mockSettings(page, { ollamaDown: true })
  await page.goto('/')
  await expect(page.getByTestId('runtime-status').first()).toHaveText('Ollama not running')
  await sendFromComposer(page, 'Explain static membership')

  const alert = answer(page).getByRole('alert')
  await expect(alert).toContainText('Can’t reach the model')
  await expect(alert).toContainText('ollama serve')
  await expect(page.getByTestId('user-message').last()).toHaveText('Explain static membership')

  await useToolbar(page, (panel) => panel.getByRole('checkbox', { name: 'Ollama not running' }).uncheck())
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expectFullAnswer(page)
  // Retry answers the same message: still one question in the thread.
  await expect(page.getByTestId('user-message')).toHaveCount(1)
})

test('interrupted answer keeps its text and can be retried', async ({ page }) => {
  await mockSettings(page, { scenario: 'interrupted' })
  await page.goto('/')
  await sendFromComposer(page, 'Explain static membership')
  await expect(answer(page)).toHaveAttribute('data-status', 'interrupted', { timeout: 20_000 })
  await expect(answer(page).getByTestId('interrupted-notice')).toContainText('server restarted')
  await expect(answer(page).getByTestId('answer-text')).toContainText(FIRST_SENTENCE)

  await useToolbar(page, (panel) => panel.getByLabel('Next answer').selectOption('normal'))
  await answer(page).getByRole('button', { name: 'Retry' }).click()
  await expectFullAnswer(page)
})

test('reconnects after a dropped connection and resumes from the last event', async ({ page }) => {
  await mockSettings(page, { scenario: 'drop_connection' })
  await page.goto('/')
  await sendFromComposer(page, 'Explain static membership')
  await expectFullAnswer(page)

  const connections = await page.evaluate(() => (window as unknown as MockWindow).__mock.connections)
  expect(connections.length).toBeGreaterThanOrEqual(2)
  expect(connections[0]!.lastEventId).toBeNull()
  expect(connections[1]!.lastEventId).toBeGreaterThan(0)
})

test('a page refresh mid-answer resumes with no lost or repeated text', async ({ page }) => {
  await mockSettings(page, { scenario: 'normal', delayScale: 1 })
  await page.goto('/')
  await sendFromComposer(page, 'Explain static membership')
  await expect(answer(page)).toHaveAttribute('data-chars', /^[1-9]\d{2,}$/, { timeout: 15_000 })
  await expect(answer(page)).toHaveAttribute('data-status', 'running')

  await page.reload()
  await expectFullAnswer(page)

  // After the reload, the stream resumed from the saved snapshot, not from the start.
  const connections = await page.evaluate(() => (window as unknown as MockWindow).__mock.connections)
  expect(connections[0]!.lastEventId).toBeGreaterThan(0)
})

test('queued answer shows its place in line, then streams', async ({ page }) => {
  await mockSettings(page, { scenario: 'queued' })
  await page.goto('/')
  await sendFromComposer(page, 'Explain static membership')
  await expect(answer(page).getByTestId('queued-notice')).toContainText('1 answer ahead')
  await expectFullAnswer(page)
})

test('a message that is too large is not sent and stays in the composer', async ({ page }) => {
  await mockSettings(page, { scenario: 'context_too_large' })
  await page.goto('/')
  await openConversation(page, 'Spring AI tool-calling loop')
  await sendFromComposer(page, 'A very long stack trace…')

  await expect(page.getByTestId('send-error')).toContainText('so nothing was sent')
  await expect(page.getByTestId('composer-input')).toHaveValue('A very long stack trace…')
  await expect(page.getByTestId('user-message')).toHaveCount(1)
})

test('a busy model refuses the send, and the text stays', async ({ page }) => {
  await mockSettings(page, { scenario: 'model_busy' })
  await page.goto('/')
  await openConversation(page, 'Spring AI tool-calling loop')
  await sendFromComposer(page, 'One more question')

  await expect(page.getByTestId('send-error')).toContainText('The model is busy')
  await expect(page.getByTestId('composer-input')).toHaveValue('One more question')
})

test('a tool that needs approval waits for the user, then the answer continues', async ({ page }) => {
  await mockSettings(page, { scenario: 'approval' })
  await page.goto('/')
  await sendFromComposer(page, 'Save a checklist for this')
  await expect(answer(page)).toHaveAttribute('data-status', 'awaiting_approval', { timeout: 10_000 })
  await answer(page).getByRole('button', { name: 'Approve' }).click()
  await expect(answer(page)).toHaveAttribute('data-status', 'completed', { timeout: 20_000 })
  await expect(answer(page).getByTestId('answer-text')).toContainText('Kafka rebalancing checklist')
  await expect(answer(page).getByTestId('tool-card')).toContainText('Saved note')
})
