/**
 * In-memory store for the mock backend. It mirrors the server's data model (plan section 7)
 * closely enough that the UI can't tell the difference: messages form a tree, the active
 * thread is read from the active leaf, and generations are separate records.
 */
import type {
  ContentPart,
  Conversation,
  Generation,
  Message,
  MessageStatus,
  Model,
  User,
} from '@/api/types'
import { KAFKA_ANSWER_V1, KAFKA_ANSWER_V2, KAFKA_QUESTION, KAFKA_REASONING, PGVECTOR_ANSWER } from './fixtures'

type StoredMessage = Omit<Message, 'siblings'>

export interface Db {
  user: User
  signedIn: boolean
  models: Model[]
  conversations: Map<string, Conversation>
  messages: Map<string, StoredMessage>
  generations: Map<string, Generation>
  /** clientMessageId → send result, for idempotent sends */
  sends: Map<string, { userMessageId: string; assistantMessageId: string; generationId: string }>
}

export const uuid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

export const MODELS: Model[] = [
  {
    id: 'llama3.1-8b',
    displayName: 'Llama 3.1 8B',
    runtimeModel: 'llama3.1:8b',
    capabilities: ['completion', 'tools'],
    contextWindow: 16384,
    maxOutputTokens: 2048,
    isDefault: true,
    available: true,
  },
  {
    id: 'deepseek-r1',
    displayName: 'DeepSeek R1',
    runtimeModel: 'deepseek-r1:latest',
    capabilities: ['completion', 'tools', 'thinking'],
    contextWindow: 16384,
    maxOutputTokens: 4096,
    isDefault: false,
    available: true,
  },
  {
    id: 'mistral',
    displayName: 'Mistral 7B',
    runtimeModel: 'mistral:latest',
    capabilities: ['completion', 'tools'],
    contextWindow: 16384,
    maxOutputTokens: 2048,
    isDefault: false,
    available: true,
  },
  {
    id: 'qwen',
    displayName: 'Qwen',
    runtimeModel: 'qwen:latest',
    capabilities: ['completion'],
    contextWindow: 8192,
    maxOutputTokens: 2048,
    isDefault: false,
    available: true,
  },
]

export function createDb(): Db {
  const db: Db = {
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'dev@codefarm.local',
      displayName: 'Dev User',
      role: 'user',
    },
    signedIn: true,
    models: structuredClone(MODELS),
    conversations: new Map(),
    messages: new Map(),
    generations: new Map(),
    sends: new Map(),
  }
  seed(db)
  return db
}

// ---------- Queries ----------

export function listSiblings(db: Db, message: StoredMessage): string[] {
  return [...db.messages.values()]
    .filter(
      (m) => m.conversationId === message.conversationId && m.parentMessageId === message.parentMessageId,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => m.id)
}

export function withSiblings(db: Db, message: StoredMessage): Message {
  const ids = listSiblings(db, message)
  return { ...message, siblings: { ids, index: ids.indexOf(message.id) } }
}

/** Root first, leaf last. Same walk as the server's recursive query. */
export function activeThread(db: Db, conversationId: string): Message[] {
  const conversation = db.conversations.get(conversationId)
  const thread: Message[] = []
  let cursor = conversation?.activeLeafMessageId ?? null
  while (cursor) {
    const message = db.messages.get(cursor)
    if (!message) break
    thread.unshift(withSiblings(db, message))
    cursor = message.parentMessageId
  }
  return thread
}

/** Deepest descendant, following the newest child: where a branch switch lands. */
export function deepestLeaf(db: Db, messageId: string): string {
  let current = messageId
  for (;;) {
    const children = [...db.messages.values()]
      .filter((m) => m.parentMessageId === current)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (children.length === 0) return current
    current = children[0]!.id
  }
}

// ---------- Mutations ----------

export function insertMessage(
  db: Db,
  input: {
    conversationId: string
    parentMessageId: string | null
    role: 'user' | 'assistant'
    content: ContentPart[]
    status: MessageStatus
    modelId?: string | null
    generationId?: string | null
    createdAt?: string
  },
): StoredMessage {
  const message: StoredMessage = {
    id: uuid(),
    conversationId: input.conversationId,
    parentMessageId: input.parentMessageId,
    role: input.role,
    content: input.content,
    status: input.status,
    modelId: input.modelId ?? null,
    generationId: input.generationId ?? null,
    feedback: null,
    createdAt: input.createdAt ?? now(),
  }
  db.messages.set(message.id, message)
  return message
}

export function createConversation(
  db: Db,
  input: Partial<Pick<Conversation, 'title' | 'defaultModelId' | 'isTemporary' | 'assistantId' | 'projectId'>> & {
    updatedAt?: string
  } = {},
): Conversation {
  const createdAt = input.updatedAt ?? now()
  const conversation: Conversation = {
    id: uuid(),
    title: input.title ?? 'New chat',
    titleSource: input.title ? 'user' : 'default',
    status: 'active',
    isTemporary: input.isTemporary ?? false,
    projectId: input.projectId ?? null,
    assistantId: input.assistantId ?? null,
    defaultModelId: input.defaultModelId ?? db.models.find((m) => m.isDefault)!.id,
    activeLeafMessageId: null,
    activeGenerationId: null,
    createdAt,
    updatedAt: createdAt,
  }
  db.conversations.set(conversation.id, conversation)
  return conversation
}

/** Removes a conversation with its messages and generations. */
export function deleteConversation(db: Db, conversationId: string) {
  db.conversations.delete(conversationId)
  for (const [id, m] of db.messages) if (m.conversationId === conversationId) db.messages.delete(id)
  for (const [id, g] of db.generations) if (g.conversationId === conversationId) db.generations.delete(id)
}

/** Temporary chats are deleted this long after their last activity (contract: Conversation). */
export const TEMPORARY_TTL_MS = 24 * 60 * 60 * 1000

/** The server runs this as a scheduled job. Returns the ids it removed. */
export function purgeExpiredTemporary(db: Db, now = Date.now()): string[] {
  const expired = [...db.conversations.values()].filter(
    (c) => c.isTemporary && !c.activeGenerationId && now - Date.parse(c.updatedAt) >= TEMPORARY_TTL_MS,
  )
  for (const c of expired) deleteConversation(db, c.id)
  return expired.map((c) => c.id)
}

export function touch(db: Db, conversationId: string) {
  const c = db.conversations.get(conversationId)
  if (c) c.updatedAt = now()
}

// ---------- Seed ----------

function seed(db: Db) {
  const kafka = createConversation(db, {
    title: 'Kafka consumer rebalancing',
    defaultModelId: 'deepseek-r1',
    updatedAt: minutesAgo(12),
  })
  kafka.titleSource = 'generated'
  const question = insertMessage(db, {
    conversationId: kafka.id,
    parentMessageId: null,
    role: 'user',
    content: [{ type: 'text', text: KAFKA_QUESTION }],
    status: 'complete',
    createdAt: minutesAgo(14),
  })
  for (const [i, answer] of [KAFKA_ANSWER_V1, KAFKA_ANSWER_V2].entries()) {
    const generationId = uuid()
    const message = insertMessage(db, {
      conversationId: kafka.id,
      parentMessageId: question.id,
      role: 'assistant',
      content: [
        { type: 'reasoning', text: KAFKA_REASONING, durationMs: 6200 },
        { type: 'text', text: answer },
      ],
      status: 'complete',
      modelId: 'deepseek-r1',
      generationId,
      createdAt: minutesAgo(13 - i),
    })
    db.generations.set(generationId, {
      id: generationId,
      conversationId: kafka.id,
      assistantMessageId: message.id,
      modelId: 'deepseek-r1',
      status: 'completed',
      finishReason: 'stop',
      errorCode: null,
      errorDetail: null,
      usage: { promptTokens: 6104, completionTokens: 412, timeToFirstTokenMs: 840, totalDurationMs: 24100, tokensPerSecond: 22.8 },
      queuedAt: minutesAgo(13 - i),
      startedAt: minutesAgo(13 - i),
      firstTokenAt: minutesAgo(13 - i),
      completedAt: minutesAgo(12 - i),
    })
    kafka.activeLeafMessageId = message.id
  }

  const others: Array<[string, number, string]> = [
    ['Spring AI tool-calling loop', 60 * 3, 'How do I run the Spring AI tool loop myself instead of letting ChatClient do it?'],
    ['Virtual threads vs WebFlux', 60 * 26, 'When should I still pick WebFlux over virtual threads?'],
    ['pgvector: HNSW vs IVFFlat', 60 * 24 * 3, 'HNSW or IVFFlat for 100K chunks?'],
    ['LLD: parking lot design', 60 * 24 * 5, "Let's do a low-level design interview: parking lot."],
  ]
  for (const [title, ago, text] of others) {
    const c = createConversation(db, { title, updatedAt: minutesAgo(ago) })
    c.titleSource = 'generated'
    const user = insertMessage(db, {
      conversationId: c.id,
      parentMessageId: null,
      role: 'user',
      content: [{ type: 'text', text }],
      status: 'complete',
      createdAt: minutesAgo(ago + 1),
    })
    const reply = insertMessage(db, {
      conversationId: c.id,
      parentMessageId: user.id,
      role: 'assistant',
      content: [{ type: 'text', text: title.startsWith('pgvector') ? PGVECTOR_ANSWER : `A short seeded answer about **${title}**.` }],
      status: 'complete',
      modelId: c.defaultModelId,
      createdAt: minutesAgo(ago),
    })
    c.activeLeafMessageId = reply.id
  }
}
