import { describe, expect, it } from 'vitest'
import { splitBlocks } from './blocks'

describe('splitBlocks', () => {
  it('splits paragraphs at blank lines', () => {
    expect(splitBlocks('One\nstill one\n\nTwo\n\n\nThree')).toEqual(['One\nstill one', 'Two', 'Three'])
  })

  it('keeps a fenced code block whole, blank lines included', () => {
    const md = 'Intro\n\n```java\nclass A {\n\n  void b() {}\n}\n```\n\nAfter'
    expect(splitBlocks(md)).toEqual(['Intro', '```java\nclass A {\n\n  void b() {}\n}\n```', 'After'])
  })

  it('treats an unclosed fence (still streaming) as one block to the end', () => {
    expect(splitBlocks('Text\n\n```ts\nconst a = 1\n\nconst b')).toEqual(['Text', '```ts\nconst a = 1\n\nconst b'])
  })

  it('only closes a fence with a matching marker', () => {
    const md = '~~~\n```\nstill code\n\n~~~\n\nout'
    expect(splitBlocks(md)).toEqual(['~~~\n```\nstill code\n\n~~~', 'out'])
  })

  it('returns nothing for empty input', () => {
    expect(splitBlocks('')).toEqual([])
    expect(splitBlocks('\n\n')).toEqual([])
  })

  it('reassembles to the same content', () => {
    const md = 'A\n\n- one\n- two\n\n```\nx\n```'
    expect(splitBlocks(md).join('\n\n')).toBe(md)
  })
})
