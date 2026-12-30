/**
 * Minimal JSON Schema (draft 2020-12) evaluator for the subset of keywords emitted by
 * scripts/generate-json-schema.mjs.
 *
 * The project intentionally has no third-party JSON Schema dependency,
 * so this evaluator supports exactly the keywords the generator produces
 * and throws on anything else: a schema keyword added in the future fails loudly
 * instead of being silently skipped.
 */

import { validationMessage, type ValidationMessageKey, type ValidationMessageParams } from './messages'

/** A JSON Schema object as emitted by the generator */
export type JsonSchema = Record<string, unknown>

/** A single structural violation, addressed by JSON Pointer relative to the validated value */
export interface SchemaViolation {
  /** JSON Pointer to the rejected value (empty string for the document root) */
  pointer: string
  /** The JSON Schema keyword that rejected the value, e.g. `type`, `required`, `additionalProperties` */
  keyword: SchemaKeyword
  message: string
  /** Localization key + params for rendering the same violation in the editor's language */
  messageKey: ValidationMessageKey
  messageParams?: ValidationMessageParams
}

export type SchemaKeyword =
  | 'type'
  | 'required'
  | 'additionalProperties'
  | 'enum'
  | 'const'
  | 'anyOf'
  | 'minItems'
  | 'maxItems'

const SUPPORTED_KEYWORDS = new Set<string>([
  '$schema',
  '$id',
  '$comment',
  '$defs',
  '$ref',
  'title',
  'description',
  'default',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'prefixItems',
  'minItems',
  'maxItems',
  'anyOf',
  'enum',
  'const',
])

/** Keywords that only annotate a schema and never reject a value */
const ANNOTATION_KEYWORDS = new Set<string>(['$schema', '$id', '$comment', '$defs', '$ref', 'title', 'description', 'default'])

/** Keywords that constrain arrays */
const ARRAY_KEYWORDS = new Set<string>(['items', 'prefixItems', 'minItems', 'maxItems'])

/** Keywords that constrain objects */
const OBJECT_KEYWORDS = new Set<string>(['properties', 'required', 'additionalProperties'])

/**
 * Validate a JSON value against a schema.
 * Returns every violation found (empty array when the value conforms).
 * Throws when the schema uses an unsupported keyword so schema drift is caught immediately.
 */
export function validateJsonSchema(root: JsonSchema, value: unknown): SchemaViolation[] {
  assertSupportedSchemaTree(root, '')
  const violations: SchemaViolation[] = []
  validateNode(root, root, value, '', violations)
  return violations
}

/** Append one JSON Pointer segment, escaping `~` and `/` as required by RFC 6901 */
export function appendPointer(pointer: string, segment: string | number): string {
  return `${pointer}/${String(segment).replace(/~/g, '~0').replace(/\//g, '~1')}`
}

/** JSON type name of a runtime value, for `type` errors and keyword routing */
function jsonTypeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return 'number'
  return typeof value
}

/** Whether a runtime value is a plain JSON object (not null, not an array) */
function isObjectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Deep structural equality for `const` and `enum` comparisons */
function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => deepEqual(item, b[i]))
  }
  if (isObjectValue(a) && isObjectValue(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key => deepEqual(a[key], b[key]))
  }
  return false
}

/** Reject any keyword this evaluator does not understand (guards against generator drift) */
function checkSupportedKeywords(schema: JsonSchema, pointer: string): void {
  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_KEYWORDS.has(key)) {
      throw new Error(`validateJsonSchema: unsupported JSON Schema keyword "${key}" at ${pointer || '/'}`)
    }
  }
}

/** Keywords whose value is a subschema (single) or a map of subschemas, walked for the keyword support check */
const SUBSCHEMA_MAP_KEYWORDS = new Set<string>(['properties', '$defs'])
const SUBSCHEMA_ARRAY_KEYWORDS = new Set<string>(['prefixItems', 'anyOf'])
const SUBSCHEMA_SINGLE_KEYWORDS = new Set<string>(['items', 'additionalProperties'])

/** Walk the whole schema tree once so unsupported keywords fail even on branches a value never reaches */
function assertSupportedSchemaTree(schema: JsonSchema, pointer: string): void {
  if (!isObjectValue(schema)) return
  checkSupportedKeywords(schema, pointer)
  for (const [key, child] of Object.entries(schema)) {
    if (SUBSCHEMA_MAP_KEYWORDS.has(key) && isObjectValue(child)) {
      for (const [name, sub] of Object.entries(child)) {
        if (isObjectValue(sub)) assertSupportedSchemaTree(sub, `${pointer}/${key}/${name}`)
      }
    } else if (SUBSCHEMA_ARRAY_KEYWORDS.has(key) && Array.isArray(child)) {
      child.forEach((sub, i) => {
        if (isObjectValue(sub)) assertSupportedSchemaTree(sub, `${pointer}/${key}/${i}`)
      })
    } else if (SUBSCHEMA_SINGLE_KEYWORDS.has(key) && isObjectValue(child)) {
      assertSupportedSchemaTree(child, `${pointer}/${key}`)
    }
  }
}

/** Resolve a local `#/$defs/...` reference inside the root schema */
function resolveRef(root: JsonSchema, ref: string, pointer: string): JsonSchema {
  if (!ref.startsWith('#/$defs/')) {
    throw new Error(`validateJsonSchema: only local "#/$defs/..." references are supported, got "${ref}" at ${pointer || '/'}`)
  }
  const defs = root.$defs
  const name = ref.slice('#/$defs/'.length)
  if (!isObjectValue(defs) || !isObjectValue(defs[name])) {
    throw new Error(`validateJsonSchema: unresolved reference "${ref}" at ${pointer || '/'}`)
  }
  return defs[name] as JsonSchema
}

/** Short human-readable description of a subschema, used in anyOf error messages */
function describeSchema(root: JsonSchema, schema: JsonSchema, depth = 0): string {
  if (depth > 2) return '...'
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith('#/$defs/')) {
    return describeSchema(root, resolveRef(root, schema.$ref, ''), depth + 1)
  }
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf.map(item => describeSchema(root, item as JsonSchema, depth + 1)).join(' | ')
  }
  if (Array.isArray(schema.enum)) return schema.enum.map(item => JSON.stringify(item)).join(' | ')
  if ('const' in schema) return JSON.stringify(schema.const)
  if (typeof schema.type === 'string') {
    if (schema.type === 'object' && isObjectValue(schema.properties)) {
      return `object{${Object.keys(schema.properties).join(', ')}}`
    }
    if (schema.type === 'array' && isObjectValue(schema.items)) {
      return `array<${describeSchema(root, schema.items as JsonSchema, depth + 1)}>`
    }
    return schema.type
  }
  return 'value'
}

/** Validate one value against one (already keyword-checked) schema */
function validateNode(root: JsonSchema, schema: JsonSchema, value: unknown, pointer: string, out: SchemaViolation[]): void {
  checkSupportedKeywords(schema, pointer)

  // `$ref` points at a shared definition; annotation siblings (description) add no constraints
  if (typeof schema.$ref === 'string') {
    const target = resolveRef(root, schema.$ref, pointer)
    const siblings = Object.keys(schema).filter(key => !ANNOTATION_KEYWORDS.has(key))
    if (siblings.length > 0) {
      throw new Error(`validateJsonSchema: sibling keywords next to $ref are not supported ("${siblings.join(', ')}") at ${pointer || '/'}`)
    }
    validateNode(root, target, value, pointer, out)
    return
  }

  // `anyOf`: passes when at least one branch accepts the value
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf as JsonSchema[]
    const matched = branches.some(branch => {
      const probe: SchemaViolation[] = []
      validateNode(root, branch, value, pointer, probe)
      return probe.length === 0
    })
    if (!matched) {
      out.push({
        pointer,
        keyword: 'anyOf',
        ...validationMessage('validation.anyOf', { shapes: branches.map(describeSchema.bind(null, root)).join(' | ') }),
      })
    }
  }

  // `const`
  if ('const' in schema && !deepEqual(value, schema.const)) {
    out.push({ pointer, keyword: 'const', ...validationMessage('validation.constValue', { expected: JSON.stringify(schema.const) }) })
  }

  // `enum`
  if (Array.isArray(schema.enum)) {
    const allowed = schema.enum as unknown[]
    if (!allowed.some(item => deepEqual(value, item))) {
      out.push({
        pointer,
        keyword: 'enum',
        ...validationMessage('validation.enumValue', { allowed: allowed.map(item => JSON.stringify(item)).join(', ') }),
      })
    }
  }

  // `type`: a mismatch makes all structural keywords meaningless, so stop descending
  if (typeof schema.type === 'string') {
    const actual = jsonTypeOf(value)
    if (actual !== schema.type) {
      out.push({ pointer, keyword: 'type', ...validationMessage('validation.type', { expected: schema.type, actual }) })
      return
    }
  }

  // Object keywords
  const hasObjectKeywords = Object.keys(schema).some(key => OBJECT_KEYWORDS.has(key))
  if (hasObjectKeywords && isObjectValue(value)) {
    if (Array.isArray(schema.required)) {
      for (const key of schema.required as string[]) {
        if (!Object.hasOwn(value, key) || value[key] === undefined) {
          out.push({
            pointer: appendPointer(pointer, key),
            keyword: 'required',
            ...validationMessage('validation.required', { key }),
          })
        }
      }
    }
    const properties = isObjectValue(schema.properties) ? (schema.properties as Record<string, JsonSchema>) : {}
    for (const [key, propSchema] of Object.entries(properties)) {
      if (!Object.hasOwn(value, key) || value[key] === undefined) continue
      validateNode(root, propSchema, value[key], appendPointer(pointer, key), out)
    }
    const additional = schema.additionalProperties
    if (additional === false) {
      for (const [key, item] of Object.entries(value)) {
        if (item === undefined) continue
        if (!Object.hasOwn(properties, key)) {
          const known = Object.keys(properties)
          out.push({
            pointer: appendPointer(pointer, key),
            keyword: 'additionalProperties',
            ...(known.length > 0
              ? validationMessage('validation.unknownPropertyWithAllowed', { key, allowed: known.join(', ') })
              : validationMessage('validation.unknownProperty', { key })),
          })
        }
      }
    } else if (isObjectValue(additional)) {
      for (const [key, item] of Object.entries(value)) {
        if (item === undefined || Object.hasOwn(properties, key)) continue
        validateNode(root, additional as JsonSchema, item, appendPointer(pointer, key), out)
      }
    }
  }

  // Array keywords
  const hasArrayKeywords = Object.keys(schema).some(key => ARRAY_KEYWORDS.has(key))
  if (hasArrayKeywords && Array.isArray(value)) {
    const prefixItems = Array.isArray(schema.prefixItems) ? (schema.prefixItems as JsonSchema[]) : []
    prefixItems.forEach((itemSchema, i) => {
      if (i < value.length) validateNode(root, itemSchema, value[i], appendPointer(pointer, i), out)
    })
    if (isObjectValue(schema.items)) {
      for (let i = prefixItems.length; i < value.length; i++) {
        validateNode(root, schema.items as JsonSchema, value[i], appendPointer(pointer, i), out)
      }
    }
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      out.push({
        pointer,
        keyword: 'minItems',
        ...validationMessage('validation.minItems', { min: schema.minItems, actual: value.length }),
      })
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      out.push({
        pointer,
        keyword: 'maxItems',
        ...validationMessage('validation.maxItems', { max: schema.maxItems, actual: value.length }),
      })
    }
  }
}