// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createDb } from './db'
import { looksSecret, relevantMemories, rememberRequest, suggestionFrom } from './memory'

describe('memory rules', () => {
  it('reads "remember that..." requests', () => {
    expect(rememberRequest('Remember that I deploy on Fridays')).toBe('I deploy on Fridays.')
    expect(rememberRequest('please remember: my cluster runs k3s!')).toBe('My cluster runs k3s.')
    expect(rememberRequest('Do you remember that bug?')).toBeNull()
    expect(rememberRequest('remember')).toBeNull()
    expect(rememberRequest('Remember that time we talked about Kafka?')).toBeNull()
  })

  it('recognises secrets, which are never saved', () => {
    expect(looksSecret('my password is hunter2')).toBe(true)
    expect(looksSecret('card 4111 1111 1111 1111')).toBe(true)
    expect(looksSecret('I deploy on Fridays with Argo CD 2.13')).toBe(false)
  })

  it('suggests what the user says about themselves, not what they ask', () => {
    expect(suggestionFrom('Compare these. I prefer constructor injection. Why?')).toBe('Prefers constructor injection.')
    expect(suggestionFrom('I’m learning Kotlin')).toBe('Is learning Kotlin.')
    expect(suggestionFrom('How do I use virtual threads?')).toBeNull()
    expect(suggestionFrom('Should it be this? I use Maven, right?')).toBeNull()
  })

  it('picks only active memories that fit the request, and none when memory is off', () => {
    const db = createDb()
    const find = (text: string) => relevantMemories(db, text).map((m) => m.content)
    expect(find('How do I test Spring code?')).toContain('Works in Java and Spring Boot, learning Spring AI.')
    expect(find('What is a monad?')).toEqual([])
    expect(find('Gradle or Maven?')).toEqual([]) // paused
    expect(find('preparing for system-design interviews')).toEqual([]) // only a suggestion
    db.settings.memoryEnabled = false
    expect(find('How do I test Spring code?')).toEqual([])
  })
})
