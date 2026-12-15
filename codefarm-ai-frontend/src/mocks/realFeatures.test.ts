// @vitest-environment node
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { spec } from '@/test/contract'
import { createMockBackend } from './handlers'
import { FEATURES, parseRealFeatures, passthroughHandlers } from './realFeatures'

describe('VITE_API_REAL', () => {
  it('is empty by default, and ignores spaces and repeats', () => {
    expect(parseRealFeatures(undefined)).toEqual([])
    expect(parseRealFeatures(' system, auth ,system')).toEqual(['system', 'auth'])
  })

  it('refuses unknown features and missing dependencies', () => {
    expect(() => parseRealFeatures('chats')).toThrow(/unknown feature "chats"/)
    expect(() => parseRealFeatures('chat')).toThrow(/"chat" also needs auth/)
  })

  it('can turn everything on, and every contract path belongs to exactly one feature', () => {
    expect(parseRealFeatures(Object.keys(FEATURES).join(','))).toHaveLength(Object.keys(FEATURES).length)
    const owned = Object.values(FEATURES).flatMap((f) => f.paths)
    const contract = [...new Set(Object.keys((spec as unknown as { paths: object }).paths).map((p) => p.split('/')[1]!))]
    expect(owned.toSorted()).toEqual(contract.toSorted())
  })
})

describe('mixed mode', () => {
  let real: Server
  let origin: string
  const mock = setupServer()
  beforeEach(async () => {
    real = createServer((_req, res) => res.end('"real"')).listen(0)
    await new Promise((r) => real.once('listening', r))
    origin = `http://localhost:${(real.address() as AddressInfo).port}`
    mock.listen({ onUnhandledFrame: 'error' })
  })
  afterEach(() => {
    mock.close()
    real.close()
  })

  it('sends a real feature to the server and answers the rest', async () => {
    mock.use(...passthroughHandlers(['system']), ...createMockBackend().handlers)
    expect(await (await fetch(`${origin}/api/v1/health`)).json()).toBe('real')
    expect((await (await fetch(`${origin}/api/v1/auth/me`)).json()).email).toBeDefined()
  })

  it('does not confuse paths that start the same', async () => {
    mock.use(...passthroughHandlers(['system']), http.get('*/api/v1/healthy', () => HttpResponse.json('mock')))
    expect(await (await fetch(`${origin}/api/v1/healthy`)).json()).toBe('mock')
  })
})
