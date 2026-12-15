import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, unwrap } from './client'

export const queryKeys = {
  health: ['health'] as const,
  me: ['auth', 'me'] as const,
  models: ['models'] as const,
  conversations: (status: 'active' | 'archived' = 'active') => ['conversations', status] as const,
  /** Prefix of every list and search, for invalidating them together. */
  allConversations: ['conversations'] as const,
  search: (q: string) => ['conversations', 'search', q] as const,
  conversation: (id: string) => ['conversation', id] as const,
  thread: (id: string) => ['conversation', id, 'thread'] as const,
  generation: (id: string) => ['generation', id] as const,
}

export const useHealth = () =>
  useQuery({
    queryKey: queryKeys.health,
    queryFn: () => unwrap(api.GET('/health')),
    refetchInterval: 10_000,
  })

/** 401 means signed out, so it is never retried. Network and server errors use the app default. */
export const useCurrentUser = () =>
  useQuery({ queryKey: queryKeys.me, queryFn: () => unwrap(api.GET('/auth/me')), staleTime: 5 * 60_000 })

export const useModels = () =>
  useQuery({ queryKey: queryKeys.models, queryFn: () => unwrap(api.GET('/models')), staleTime: 60_000 })

export const useConversations = (status: 'active' | 'archived' = 'active') =>
  useQuery({
    queryKey: queryKeys.conversations(status),
    queryFn: () => unwrap(api.GET('/conversations', { params: { query: { status } } })),
  })

export const useConversation = (id: string | undefined) =>
  useQuery({
    queryKey: queryKeys.conversation(id ?? ''),
    queryFn: () => unwrap(api.GET('/conversations/{conversationId}', { params: { path: { conversationId: id! } } })),
    enabled: !!id,
  })

export const threadQuery = (id: string) => ({
  queryKey: queryKeys.thread(id),
  queryFn: () => unwrap(api.GET('/conversations/{conversationId}/messages', { params: { path: { conversationId: id } } })),
})

export const useThread = (id: string | undefined) => useQuery({ ...threadQuery(id ?? ''), enabled: !!id })

/** Error details for an answer that ended badly, when there is no live stream to read them from. */
export const useGeneration = (id: string | null | undefined, enabled: boolean) =>
  useQuery({
    queryKey: queryKeys.generation(id ?? ''),
    queryFn: () => unwrap(api.GET('/generations/{generationId}', { params: { path: { generationId: id! } } })),
    enabled: enabled && !!id,
    staleTime: Infinity,
  })

/** Search starts at 2 characters, as the contract requires. Keeps old results while typing. */
export const SEARCH_MIN_CHARS = 2

export const useConversationSearch = (q: string) =>
  useQuery({
    queryKey: queryKeys.search(q),
    queryFn: () => unwrap(api.GET('/conversations/search', { params: { query: { q } } })),
    enabled: q.length >= SEARCH_MIN_CHARS,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  })
