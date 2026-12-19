import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Message } from '@/api/types'
import { initialAnswer } from '@/api/accumulate'
import { useStreamStore } from '@/stores/streams'
import { useAnswer } from './useAnswer'

const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>

const message = (status: Message['status'], text: string) =>
  ({ id: 'm1', role: 'assistant', status, generationId: 'g1', content: [{ type: 'text', text }] }) as unknown as Message

function streamed(status: 'running' | 'completed', text: string) {
  useStreamStore.setState({ streams: { g1: { connection: 'open', answer: { ...initialAnswer(), status, content: [{ type: 'text', text }] } } } } as never)
}

afterEach(() => {
  useStreamStore.setState({ streams: {} })
  vi.unstubAllGlobals()
})

test('the stream is shown until the saved answer has ended, and then the saved one', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  streamed('running', 'So [1]. Not [9]')
  expect(renderHook(() => useAnswer(message('streaming', 'So')), { wrapper }).result.current.text).toBe('So [1]. Not [9]')

  streamed('completed', 'So [1]. Not [9].')
  expect(renderHook(() => useAnswer(message('streaming', 'So')), { wrapper }).result.current.text).toBe('So [1]. Not [9].')
  // The server removed the marker that cited nothing when it saved the answer.
  expect(renderHook(() => useAnswer(message('complete', 'So [1]. Not.')), { wrapper }).result.current.text).toBe('So [1]. Not.')
})
