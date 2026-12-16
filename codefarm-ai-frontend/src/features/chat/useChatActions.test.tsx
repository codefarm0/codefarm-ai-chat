import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useToastStore } from '@/stores/toast'
import { queryKeys } from '@/api/queries'
import { followTitle, useChatActions } from './useChatActions'

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
)
const problem = (status: number, code: string, detail: string) => () =>
  Promise.resolve(Response.json({ type: 'x', title: 'x', status, code, detail }, { status }))
const stop = () => renderHook(() => useChatActions(), { wrapper }).result.current.stop('g1')
const shown = () => useToastStore.getState().toasts.map((t) => t.message)

beforeEach(() => useToastStore.setState({ toasts: [] }))
afterEach(() => vi.unstubAllGlobals())

test('says so when an answer could not be stopped', async () => {
  vi.stubGlobal('fetch', problem(404, 'NOT_FOUND', 'This isn’t available yet.'))
  await stop()
  expect(shown()).toEqual(['Couldn’t stop this answer. This isn’t available yet.'])

  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
  await stop()
  expect(shown()[0]).toContain('Couldn’t reach the server')
})

test('stays quiet when the answer had already ended', async () => {
  vi.stubGlobal('fetch', problem(409, 'GENERATION_ENDED', 'Already ended'))
  await stop()
  expect(shown()).toEqual([])
})

describe('followTitle', () => {
  const chat = (titleSource: string, title = 'First words') => ({ id: 'c1', title, titleSource, isTemporary: false })
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  test('looks until the title is there, then refreshes the lists', async () => {
    const client = new QueryClient()
    client.setQueryData(queryKeys.conversation('c1'), chat('default'))
    client.setQueryData(queryKeys.conversations(), { pages: [], pageParams: [] })
    const answers = [chat('default'), chat('generated', 'Kafka')]
    const fetch = vi.fn(() => Promise.resolve(Response.json(answers.shift())))
    vi.stubGlobal('fetch', fetch)
    const done = followTitle(client, 'c1')
    await vi.advanceTimersByTimeAsync(10_000)
    await done
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(client.getQueryData(queryKeys.conversation('c1'))).toMatchObject({ title: 'Kafka' })
    expect(client.getQueryState(queryKeys.conversations())?.isInvalidated).toBe(true)
  })

  test('asks nothing when there is a title, and gives up in the end', async () => {
    const client = new QueryClient()
    const fetch = vi.fn(() => Promise.resolve(Response.json(chat('default'))))
    vi.stubGlobal('fetch', fetch)
    client.setQueryData(queryKeys.conversation('c1'), chat('user'))
    await followTitle(client, 'c1')
    expect(fetch).not.toHaveBeenCalled()

    client.setQueryData(queryKeys.conversation('c1'), chat('default'))
    const done = followTitle(client, 'c1')
    await vi.advanceTimersByTimeAsync(60_000)
    await done
    expect(fetch).toHaveBeenCalledTimes(20)
  })
})
