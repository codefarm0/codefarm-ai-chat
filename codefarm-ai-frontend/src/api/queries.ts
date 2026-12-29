import { infiniteQueryOptions, keepPreviousData, queryOptions, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { api, unwrap } from './client'

export const queryKeys = {
  health: ['health'] as const,
  me: ['auth', 'me'] as const,
  models: ['models'] as const,
  tools: ['tools'] as const,
  conversations: (status: 'active' | 'archived' = 'active') => ['conversations', status] as const,
  /** Prefix of every list and search, for invalidating them together. */
  allConversations: ['conversations'] as const,
  search: (q: string) => ['conversations', 'search', q] as const,
  projectConversations: (projectId: string) => ['conversations', 'project', projectId] as const,
  conversation: (id: string) => ['conversation', id] as const,
  thread: (id: string) => ['conversation', id, 'thread'] as const,
  generation: (id: string) => ['generation', id] as const,
  projects: ['projects'] as const,
  /** Prefix of every document list. */
  allDocuments: ['documents'] as const,
  documents: (projectId?: string) => ['documents', projectId ?? 'all'] as const,
  settings: ['settings'] as const,
  memories: ['memories'] as const,
  assistants: ['assistants'] as const,
  usage: (days: number) => ['usage', days] as const,
  document: (id: string) => ['document', id] as const,
  passages: (q: string) => ['passages', q] as const,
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

/** What the server can offer; MCP servers connect in the background, so it may grow. */
export const useTools = () => useQuery({ queryKey: queryKeys.tools, queryFn: () => unwrap(api.GET('/tools')), staleTime: 30_000 })

/** The cache holds pages. Components get one flat list of the pages loaded so far. */
export const conversationsQuery = (status: 'active' | 'archived' = 'active') =>
  infiniteQueryOptions({
    queryKey: queryKeys.conversations(status),
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/conversations', { params: { query: { status, ...(pageParam ? { cursor: pageParam } : {}) } } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.items),
  })

export const useConversations = (status: 'active' | 'archived' = 'active') => useInfiniteQuery(conversationsQuery(status))

export const conversationQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.conversation(id),
    queryFn: () => unwrap(api.GET('/conversations/{conversationId}', { params: { path: { conversationId: id } } })),
  })

export const useConversation = (id: string | undefined) => useQuery({ ...conversationQuery(id ?? ''), enabled: !!id })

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

const ACTIVE = new Set(['queued', 'running', 'awaiting_approval'])

/** Everything recorded about a generation, kept fresh while it is still running. */
export const useGenerationDetails = (id: string | null | undefined) =>
  useQuery({
    queryKey: queryKeys.generation(id ?? ''),
    queryFn: () => unwrap(api.GET('/generations/{generationId}', { params: { path: { generationId: id! } } })),
    enabled: !!id,
    staleTime: Infinity,
    refetchInterval: (query) => (query.state.data && ACTIVE.has(query.state.data.status) ? 1000 : false),
  })

export const useProjects = () =>
  useQuery({ queryKey: queryKeys.projects, queryFn: () => unwrap(api.GET('/projects')), staleTime: 60_000 })

export const useProjectConversations = (projectId: string) =>
  useQuery({
    queryKey: queryKeys.projectConversations(projectId),
    queryFn: () => unwrap(api.GET('/conversations', { params: { query: { projectId, limit: 100 } } })),
  })

export const useSettings = () => useQuery({ queryKey: queryKeys.settings, queryFn: () => unwrap(api.GET('/settings')) })

export const useMemories = () => useQuery({ queryKey: queryKeys.memories, queryFn: () => unwrap(api.GET('/memories')) })

export const assistantsQuery = queryOptions({ queryKey: queryKeys.assistants, queryFn: () => unwrap(api.GET('/assistants')), staleTime: 60_000 })

export const useAssistants = () => useQuery(assistantsQuery)

export const useUsage = (days: number) =>
  useQuery({
    queryKey: queryKeys.usage(days),
    queryFn: () => unwrap(api.GET('/usage', { params: { query: { days } } })),
    placeholderData: keepPreviousData,
  })

const DOCUMENT_POLL_MS = 1000

/** Polls only while something is being processed, as the contract describes. */
export const useDocuments = (projectId?: string) =>
  useQuery({
    queryKey: queryKeys.documents(projectId),
    queryFn: () => unwrap(api.GET('/documents', { params: { query: projectId ? { projectId } : {} } })),
    refetchInterval: (query) => (query.state.data?.some((d) => d.status === 'processing') ? DOCUMENT_POLL_MS : false),
  })

export const documentQuery = (id: string) =>
  queryOptions({
    queryKey: queryKeys.document(id),
    queryFn: () => unwrap(api.GET('/documents/{documentId}', { params: { path: { documentId: id } } })),
    refetchInterval: (query) => (query.state.data?.status === 'processing' ? DOCUMENT_POLL_MS : false),
  })

export const useDocument = (id: string, enabled: boolean) => useQuery({ ...documentQuery(id), enabled })

/** Never cached: the files may have changed since the last search. */
export const usePassageSearch = (q: string) =>
  useQuery({
    queryKey: queryKeys.passages(q),
    queryFn: () => unwrap(api.GET('/documents/search', { params: { query: { q } } })),
    enabled: q.length >= SEARCH_MIN_CHARS,
    placeholderData: keepPreviousData,
    gcTime: 0,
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
