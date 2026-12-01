/**
 * Validates data against docs/api/openapi.yaml. Used by tests to prove the mock (and later,
 * recorded backend responses) match the contract. Node only.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020'
import addFormats from 'ajv-formats'
import { parse } from 'yaml'
import type { RawSseEvent } from '@/api/sse'

const SPEC_PATH = fileURLToPath(new URL('../../../../docs/api/openapi.yaml', import.meta.url))
const SPEC_ID = 'openapi'

type Spec = {
  components: { schemas: Record<string, unknown> & { SseEventPayloads: { properties: Record<string, { $ref: string }> } } }
}

export const spec = parse(readFileSync(SPEC_PATH, 'utf8')) as Spec

// strict: false lets Ajv ignore OpenAPI-only keywords such as `discriminator`.
const ajv = new Ajv2020({ strict: false, allErrors: true })
addFormats(ajv)
ajv.addSchema({ ...spec, $id: SPEC_ID })

const cache = new Map<string, ValidateFunction>()

function validatorFor(schemaName: string): ValidateFunction {
  let v = cache.get(schemaName)
  if (!v) {
    if (!(schemaName in spec.components.schemas)) throw new Error(`No schema named ${schemaName}`)
    v = ajv.getSchema(`${SPEC_ID}#/components/schemas/${schemaName}`)
    if (!v) throw new Error(`Could not compile ${schemaName}`)
    cache.set(schemaName, v)
  }
  return v
}

/** Throws with readable errors if `data` doesn't match the named component schema. */
export function assertSchema(schemaName: string, data: unknown) {
  const validate = validatorFor(schemaName)
  if (!validate(data)) {
    throw new Error(
      `${schemaName} failed contract validation:\n${ajv.errorsText(validate.errors, { separator: '\n' })}\n${JSON.stringify(data, null, 2)}`,
    )
  }
}

export const sseEventNames = Object.keys(spec.components.schemas.SseEventPayloads.properties)

/** Validates one raw SSE event: known name, numeric id, payload matching its schema. */
export function assertSseEvent(ev: RawSseEvent) {
  const ref = spec.components.schemas.SseEventPayloads.properties[ev.event]?.$ref
  if (!ref) throw new Error(`Unknown SSE event "${ev.event}"`)
  if (!ev.id || !/^\d+$/.test(ev.id)) throw new Error(`SSE event "${ev.event}" has no numeric id`)
  assertSchema(ref.split('/').pop()!, JSON.parse(ev.data))
}
