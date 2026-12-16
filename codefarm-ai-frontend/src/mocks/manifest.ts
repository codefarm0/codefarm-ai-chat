/** What the server's context builder will record for each answer (plan section 10). */
import type { AttachmentPart, ContextLayer, ContextManifest, Generation, Message, Usage } from '@/api/types'
import { activeThread, type Db } from './db'
import { ASSISTANT_COACH_ID, ASSISTANT_TUTOR_ID } from './fixtures'
import { relevantMemories } from './memory'
import { plainText } from './search'

export function promptVersionFor(assistantId: string | null): string {
  if (assistantId === ASSISTANT_TUTOR_ID) return 'system/tutor@v1'
  if (assistantId === ASSISTANT_COACH_ID) return 'system/interview-coach@v1'
  return 'system/general@v1'
}

const PASSAGE_TOKENS = 530

export const estimateTokens = (text: string) => Math.ceil(text.length / 4)

/** Files attached to any of these messages, newest last. */
export const attachmentsIn = (messages: Pick<Message, 'content'>[]): AttachmentPart[] =>
  messages.flatMap((m) => m.content.filter((p) => p.type === 'attachment'))

const textLength = (content: Array<{ type: string; text?: string }>) =>
  // Reasoning is never sent back to the model, so it doesn't count.
  content.reduce((sum, p) => sum + (p.type === 'text' ? (p.text?.length ?? 0) : 0), 0)

export function buildManifest(db: Db, generation: Generation, scenario: string): ContextManifest {
  const conversation = db.conversations.get(generation.conversationId)
  const model = db.models.find((m) => m.id === generation.modelId)!
  const project = conversation?.projectId ? db.projects.get(conversation.projectId) : undefined

  const answerIndex = (thread: { id: string }[]) => thread.findIndex((m) => m.id === generation.assistantMessageId)
  const thread = activeThread(db, generation.conversationId)
  const before = thread.slice(0, Math.max(0, answerIndex(thread)))
  const request = before.at(-1)
  const history = before.slice(0, -1)
  const long = scenario === 'truncated'
  // One passage per attached file still stored, unless the scenario scripts its own four.
  const attached = new Set(attachmentsIn(before).map((a) => a.documentId).filter((id) => db.documents.has(id))).size
  const passages = scenario === 'documents' ? 4 : attached

  const assistant = generation.assistantId ? db.assistants.get(generation.assistantId) : undefined
  const instructions = [db.settings.customInstructions, assistant?.instructions ?? ''].filter(Boolean)
  const memories = relevantMemories(db, plainText(request?.content ?? []))

  const layers: ContextLayer[] = [
    { kind: 'system_instructions', tokens: 812 },
    { kind: 'custom_instructions', tokens: instructions.reduce((sum, t) => sum + estimateTokens(t), 0), included: instructions.length },
    ...(project?.instructions ? [{ kind: 'project_instructions' as const, tokens: estimateTokens(project.instructions), included: 1 }] : []),
    { kind: 'current_request', tokens: 180 + Math.ceil(textLength(request?.content ?? []) / 4) },
    {
      kind: 'recent_messages',
      tokens: long ? 10_600 : Math.ceil(history.reduce((sum, m) => sum + textLength(m.content), 0) / 4),
      included: long ? 24 : history.length,
      available: long ? 24 : history.length,
    },
    { kind: 'document_passages', tokens: passages * PASSAGE_TOKENS, included: passages },
    { kind: 'memories', tokens: memories.reduce((sum, m) => sum + estimateTokens(m.content), 0), included: memories.length },
    { kind: 'summary', tokens: 0 },
  ]
  return {
    contextWindow: model.contextWindow,
    estimatedPromptTokens: layers.reduce((sum, l) => sum + l.tokens, 0),
    reservedOutputTokens: model.maxOutputTokens ?? 2048,
    layers,
  }
}

/** Ollama cuts a prompt without an error. Half a window counted, although more was sent, gives it away. */
export function truncationFor(usage: Usage, manifest: ContextManifest | null | undefined): 'none' | 'suspected' {
  if (!manifest) return 'none'
  const half = manifest.contextWindow / 2
  return Math.abs(usage.promptTokens - half) <= 4 && manifest.estimatedPromptTokens > half * 1.1 ? 'suspected' : 'none'
}

export function optionsFor(db: Db, modelId: string) {
  const model = db.models.find((m) => m.id === modelId)!
  return { runtimeModel: model.runtimeModel, numCtx: model.contextWindow, keepAlive: '10m' }
}
