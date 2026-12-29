/**
 * Friendly aliases over the generated contract types. Never hand-write API shapes:
 * change docs/api/openapi.yaml and run `pnpm gen:api`.
 */
import type { components } from './schema.gen'

type S = components['schemas']

export type ProblemDetails = S['ProblemDetails']
export type ErrorCode = S['ErrorCode']
export type Health = S['Health']
export type User = S['User']
export type LoginRequest = S['LoginRequest']
export type RegisterRequest = S['RegisterRequest']

export type Conversation = S['Conversation']
export type ConversationPage = S['ConversationPage']
export type ConversationStatus = S['ConversationStatus']
export type CreateConversationRequest = S['CreateConversationRequest']
export type UpdateConversationRequest = S['UpdateConversationRequest']
export type ConversationSearchHit = S['ConversationSearchHit']
export type ConversationSearchResult = S['ConversationSearchResult']
export type ConversationExport = S['ConversationExport']
export type SetActiveLeafRequest = S['SetActiveLeafRequest']

export type Project = S['Project']
export type CreateProjectRequest = S['CreateProjectRequest']
export type UpdateProjectRequest = S['UpdateProjectRequest']

export type UserSettings = S['UserSettings']
export type UpdateSettingsRequest = S['UpdateSettingsRequest']
export type UpdateUserRequest = S['UpdateUserRequest']
export type Memory = S['Memory']
export type CreateMemoryRequest = S['CreateMemoryRequest']
export type UpdateMemoryRequest = S['UpdateMemoryRequest']
export type Assistant = S['Assistant']
export type ToolName = S['ToolName']
export type CreateAssistantRequest = S['CreateAssistantRequest']
export type UpdateAssistantRequest = S['UpdateAssistantRequest']
export type UsageSummary = S['UsageSummary']
export type ModelUsage = S['ModelUsage']
export type AccountExport = S['AccountExport']
export type DeleteAccountRequest = S['DeleteAccountRequest']

export type Document = S['Document']
export type DocumentPassage = S['DocumentPassage']
export type DocumentSearchResult = S['DocumentSearchResult']
export type DocumentStage = S['DocumentStage']
export type DocumentErrorCode = S['DocumentErrorCode']

export type Message = S['Message']
export type MessageThread = S['MessageThread']
export type MessageStatus = S['MessageStatus']
export type ContentPart = S['ContentPart']
export type TextPart = S['TextPart']
export type ReasoningPart = S['ReasoningPart']
export type ToolCallPart = S['ToolCallPart']
export type CitationPart = S['CitationPart']
export type AttachmentPart = S['AttachmentPart']
export type ToolResultItem = S['ToolResultItem']
export type SendMessageRequest = S['SendMessageRequest']
export type SendMessageAccepted = S['SendMessageAccepted']
export type RegenerateRequest = S['RegenerateRequest']
export type EditMessageRequest = S['EditMessageRequest']
export type FeedbackRequest = S['FeedbackRequest']
export type FeedbackRating = NonNullable<FeedbackRequest['rating']>

export type Generation = S['Generation']
export type GenerationStatus = S['GenerationStatus']
export type FinishReason = S['FinishReason']
export type Usage = S['Usage']
export type ContextManifest = S['ContextManifest']
export type ContextLayer = S['ContextLayer']
export type ContextLayerKind = S['ContextLayerKind']
export type Model = S['Model']
export type ToolExecutionStatus = S['ToolExecutionStatus']
export type ToolInfo = S['ToolInfo']
export type ApproveToolRequest = S['ApproveToolRequest']

/** Event name → payload type, straight from the contract. */
export type SseEventPayloads = S['SseEventPayloads']
export type SseEventName = keyof SseEventPayloads

/** One parsed SSE event, discriminated by `event`. */
export type GenerationEvent = {
  [K in SseEventName]: { id: number; event: K; data: SseEventPayloads[K] }
}[SseEventName]

export const TERMINAL_EVENTS = [
  'generation_completed',
  'generation_failed',
  'generation_cancelled',
] as const satisfies readonly SseEventName[]

export type TerminalEventName = (typeof TERMINAL_EVENTS)[number]

export function isTerminalEvent(name: string): name is TerminalEventName {
  return (TERMINAL_EVENTS as readonly string[]).includes(name)
}
