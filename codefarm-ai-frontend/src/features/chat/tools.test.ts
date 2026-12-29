import { describe, expect, it } from 'vitest'
import type { ToolCallPart } from '@/api/types'
import { formatRemaining, shortUrl, toolSummary, toolTitle } from './tools'

const call = (patch: Partial<ToolCallPart>): ToolCallPart => ({ type: 'tool_call', executionId: 'x', name: 'web_search', arguments: {}, status: 'succeeded', ...patch })

describe('tool wording', () => {
  it('summarizes the subject, the result and the time', () => {
    expect(toolSummary(call({ arguments: { query: 'kafka' }, summary: '3 results', durationMs: 1180 }))).toBe('“kafka” · 3 results · 1.2 s')
    expect(toolSummary(call({ name: 'read_page', status: 'running', arguments: { url: 'https://www.spring.io/docs/' }, durationMs: 5 }))).toBe('spring.io/docs/')
  })

  it('words the built-in tools of Milestone 8', () => {
    expect(toolSummary(call({ name: 'calculator', arguments: { expression: '6 * 7' }, summary: '= 42', durationMs: 3 }))).toBe('“6 * 7” · = 42 · 3 ms')
    expect(toolTitle(call({ name: 'calculator', status: 'running' }))).toBe('Calculating')
    expect(toolTitle(call({ name: 'current_time' }))).toBe('Checked the time')
    expect(toolTitle(call({ name: 'model_info', status: 'failed' }))).toBe('Model info failed')
  })

  it('has a title for every status, and for tools it does not know', () => {
    for (const status of ['requested', 'awaiting_approval', 'running', 'succeeded', 'failed', 'rejected', 'expired'] as const) {
      expect(toolTitle(call({ status }))).not.toBe('')
      expect(toolTitle(call({ name: 'mcp_thing', status }))).toContain('mcp_thing')
    }
    expect(toolTitle(call({ name: 'time__get_current_time', status: 'succeeded' }))).toBe('Ran get_current_time (time)')
  })

  it('never treats a non-http address as a link', () => {
    expect(shortUrl('javascript:alert(1)')).toBeNull()
    expect(shortUrl('not a url')).toBeNull()
  })

  it('formats the time left', () => {
    expect(formatRemaining(292_000)).toBe('4:52')
    expect(formatRemaining(4_100)).toBe('0:05')
    expect(formatRemaining(-5)).toBe('0:00')
  })
})
