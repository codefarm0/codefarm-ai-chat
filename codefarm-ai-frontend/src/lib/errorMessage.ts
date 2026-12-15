import { ApiError } from '@/api/client'

/** What to show when a request fails: the server's own words, or that it couldn't be reached. */
export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Couldn’t reach the server. Check your connection and try again.')
