import createClient, { type Middleware } from 'openapi-fetch'
import type { paths } from './schema.gen'
import type { ProblemDetails } from './types'

export const API_BASE = '/api/v1'

/** Thrown for any non-2xx response, carrying the RFC 9457 body when present. */
export class ApiError extends Error {
  readonly status: number
  readonly problem: ProblemDetails | undefined

  constructor(status: number, problem: ProblemDetails | undefined) {
    super(problem?.detail ?? problem?.title ?? `Request failed with ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
  }

  get code() {
    return this.problem?.code
  }
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1] ?? '') : undefined
}

/** Spring Security's cookie-based CSRF: echo XSRF-TOKEN as a header on writes. */
const csrf: Middleware = {
  onRequest({ request }) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const token = readCookie('XSRF-TOKEN')
      if (token) request.headers.set('X-XSRF-TOKEN', token)
    }
    return request
  },
}

export const api = createClient<paths>({
  // Absolute so the same client works in jsdom tests, where relative URLs can't be fetched.
  baseUrl: `${globalThis.location?.origin ?? 'http://localhost'}${API_BASE}`,
  credentials: 'same-origin',
  // Resolve fetch per call: openapi-fetch otherwise captures it at import time,
  // before test interceptors (msw/node) are installed.
  fetch: (request) => globalThis.fetch(request),
})
api.use(csrf)

/**
 * Unwraps an openapi-fetch result: returns data or throws ApiError.
 * Usage: `const thread = await unwrap(api.GET('/conversations/{conversationId}/messages', {...}))`
 */
export async function unwrap<T>(
  promise: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await promise
  if (!response.ok) {
    throw new ApiError(response.status, (error as ProblemDetails | undefined) ?? undefined)
  }
  return data as T
}
