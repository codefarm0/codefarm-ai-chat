import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { api, unwrap } from './client'

const clearCookie = () => {
  document.cookie = 'XSRF-TOKEN=; Max-Age=0'
}
const ok = () => Response.json({ id: 'c1' }, { status: 201 })
const refused = () => Response.json({ code: 'FORBIDDEN', title: 'Not allowed', status: 403, type: 'x' }, { status: 403 })

let sent: Request[]
let answers: (() => Response)[]

beforeEach(() => {
  clearCookie()
  sent = []
  vi.stubGlobal('fetch', async (request: Request) => {
    sent.push(request.clone())
    return answers.shift()!()
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  clearCookie()
})

const create = () => unwrap(api.POST('/conversations', { body: { title: 'Kafka' } }))

test('a write carries the CSRF cookie as a header', async () => {
  document.cookie = 'XSRF-TOKEN=abc'
  answers = [ok]
  await create()
  expect(sent[0]!.headers.get('X-XSRF-TOKEN')).toBe('abc')
})

test('a write refused for a missing token is sent once more, with the cookie the refusal brought', async () => {
  answers = [
    () => {
      document.cookie = 'XSRF-TOKEN=fresh'
      return refused()
    },
    ok,
  ]
  await create()
  expect(sent).toHaveLength(2)
  expect(sent[1]!.headers.get('X-XSRF-TOKEN')).toBe('fresh')
  expect(await sent[1]!.json()).toEqual({ title: 'Kafka' })
})

test('a refusal with a token is final', async () => {
  document.cookie = 'XSRF-TOKEN=abc'
  answers = [refused, ok]
  await expect(create()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' })
  expect(sent).toHaveLength(1)
})

test('without a cookie there is nothing to retry with', async () => {
  answers = [refused, ok]
  await expect(create()).rejects.toMatchObject({ status: 403 })
  expect(sent).toHaveLength(1)
})
