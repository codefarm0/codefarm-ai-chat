import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useToastStore } from '@/stores/toast'
import { useChatActions } from './useChatActions'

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
