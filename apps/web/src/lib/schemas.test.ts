// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { spec } from '@/test/contract'
import { assistantSchema, instructionsSchema, memorySchema, profileSchema, TOOL_NAMES } from './schemas'

type Props = Record<string, { maxLength?: number }>
const props = (name: string) => (spec.components.schemas[name] as { properties: Props }).properties
const long = (n: number) => 'x'.repeat(n)

describe('form rules match the contract', () => {
  it.each([
    ['UpdateUserRequest', 'displayName', (v: string) => profileSchema.safeParse({ displayName: v })],
    ['UpdateSettingsRequest', 'customInstructions', (v: string) => instructionsSchema.safeParse({ customInstructions: v })],
    ['CreateMemoryRequest', 'content', (v: string) => memorySchema.safeParse({ content: v })],
    ['CreateAssistantRequest', 'name', (v: string) => assistantSchema.shape.name.safeParse(v)],
    ['CreateAssistantRequest', 'description', (v: string) => assistantSchema.shape.description.safeParse(v)],
    ['CreateAssistantRequest', 'instructions', (v: string) => assistantSchema.shape.instructions.safeParse(v)],
  ])('%s.%s', (schema, field, parse) => {
    const max = props(schema)[field]!.maxLength!
    expect(parse(long(max)).success).toBe(true)
    expect(parse(long(max + 1)).success).toBe(false)
  })

  it('offers every tool in the contract', () => {
    expect([...TOOL_NAMES]).toEqual((spec.components.schemas.ToolName as { enum: string[] }).enum)
  })
})

it('trims, and treats blank as empty', () => {
  expect(memorySchema.parse({ content: '  Uses Gradle. ' })).toEqual({ content: 'Uses Gradle.' })
  expect(memorySchema.safeParse({ content: '   ' }).error?.issues[0]?.message).toBe('Write something to remember.')
  expect(instructionsSchema.safeParse({ customInstructions: '  ' }).success).toBe(true)
})
