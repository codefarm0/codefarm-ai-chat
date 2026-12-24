/**
 * Form rules. The limits repeat the ones in openapi.yaml, because a generated type can't
 * carry them; schemas.test.ts checks that the two agree.
 */
import { z } from 'zod'

export const TOOL_NAMES = ['calculator', 'current_time', 'model_info', 'document_search', 'save_note', 'web_search', 'read_page'] as const

const limit = (max: number) => `Use up to ${max.toLocaleString('en-US')} characters.`

export const profileSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter your name.').max(80, limit(80)),
})

export const instructionsSchema = z.object({
  customInstructions: z.string().trim().max(4000, limit(4000)),
})

export const memorySchema = z.object({
  content: z.string().trim().min(1, 'Write something to remember.').max(500, limit(500)),
})

export const assistantSchema = z.object({
  name: z.string().trim().min(1, 'Give the assistant a name.').max(60, limit(60)),
  description: z.string().trim().max(160, limit(160)),
  instructions: z.string().trim().min(1, 'Say how the assistant should behave.').max(4000, limit(4000)),
  /** Empty means "my default model": a select has no null. */
  defaultModelId: z.string(),
  allowedTools: z.array(z.enum(TOOL_NAMES)),
})

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Enter your password.'),
})

export type AssistantForm = z.infer<typeof assistantSchema>
