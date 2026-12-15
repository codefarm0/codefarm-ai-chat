import { describe, expect, it } from 'vitest'
import { highlight } from './highlight'

describe('highlight', () => {
  it('marks every query word, ignoring case', () => {
    expect(highlight('Static membership keeps STATIC ids', 'static ids')).toEqual([
      { text: 'Static', match: true },
      { text: ' membership keeps ', match: false },
      { text: 'STATIC', match: true },
      { text: ' ', match: false },
      { text: 'ids', match: true },
    ])
  })
  it('treats regex characters literally', () => {
    expect(highlight('use group.instance.id here', 'group.instance.id')).toEqual([
      { text: 'use ', match: false },
      { text: 'group.instance.id', match: true },
      { text: ' here', match: false },
    ])
    expect(highlight('a+b', '(')).toEqual([{ text: 'a+b', match: false }])
  })
  it('returns the text unchanged for an empty query', () => {
    expect(highlight('text', '  ')).toEqual([{ text: 'text', match: false }])
  })
})
