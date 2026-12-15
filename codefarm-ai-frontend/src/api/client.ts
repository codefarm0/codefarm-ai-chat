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

const CSRF_HEADER = 'X-XSRF-TOKEN'

/** Spring Security's cookie-based CSRF: echo XSRF-TOKEN as a header on writes. */
const csrf: Middleware = {
  onRequest({ request }) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const token = readCookie('XSRF-TOKEN')
      if (token) request.headers.set(CSRF_HEADER, token)
    }
    return request
  },
}

/**
 * A write sent before the server has set the token cookie is refused, but the refusal sets it.
 * Happens when the cookie was cleared, or when the first request of a visit is a write.
 */
async function fetchWithCsrfRetry(request: Request): Promise<Response> {
  const isRead = request.method === 'GET' || request.method === 'HEAD'
  if (isRead || request.headers.has(CSRF_HEADER)) return globalThis.fetch(request)

  // Read the body once and send it twice. Cloning would turn it into a stream.
  const body = await request.arrayBuffer()
  const send = (headers: Headers) =>
    globalThis.fetch(new Request(request, { headers, ...(body.byteLength > 0 ? { body } : {}) }))

  const response = await send(request.headers)
  const token = readCookie('XSRF-TOKEN')
  if (response.status !== 403 || !token) return response
  const headers = new Headers(request.headers)
  headers.set(CSRF_HEADER, token)
  return send(headers)
}

export const api = createClient<paths>({
  // Absolute so the same client works in jsdom tests, where relative URLs can't be fetched.
  baseUrl: `${globalThis.location?.origin ?? 'http://localhost'}${API_BASE}`,
  credentials: 'same-origin',
  // Resolve fetch per call: openapi-fetch otherwise captures it at import time,
  // before test interceptors (msw/node) are installed.
  fetch: fetchWithCsrfRetry,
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
