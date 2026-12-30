import { describe, expect, it } from 'vitest'
import { appendPointer, validateJsonSchema, type JsonSchema } from './json-schema'

const schema: JsonSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $comment: 'generated',
  type: 'object',
  properties: {
    name: { type: 'string', description: 'display name' },
    level: { $ref: '#/$defs/Level' },
    tags: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 2 },
    extra: { type: 'object', additionalProperties: { type: 'number' } },
    flag: { anyOf: [{ type: 'string' }, { const: false }] },
  },
  required: ['name'],
  additionalProperties: false,
  $defs: {
    Level: { enum: ['low', 'high'] },
  },
}

describe('validateJsonSchema', () => {
  it('accepts conforming values, including $ref and additionalProperties maps', () => {
    expect(validateJsonSchema(schema, { name: 'a', level: 'low', tags: ['x'], extra: { n: 1 }, flag: false })).toEqual([])
  })

  it('treats undefined properties as absent', () => {
    expect(validateJsonSchema(schema, { name: 'a', level: undefined })).toEqual([])
  })

  it('reports type, required, unknown and enum violations with pointers', () => {
    const violations = validateJsonSchema(schema, { level: 'mid', extra: { n: 'no' }, bogus: 1, tags: [] })
    expect(violations).toEqual(expect.arrayContaining([
      expect.objectContaining({ pointer: '/name', keyword: 'required', message: 'missing required property "name"', messageKey: 'validation.required', messageParams: { key: 'name' } }),
      expect.objectContaining({ pointer: '/level', keyword: 'enum', message: 'must be one of: "low", "high"', messageKey: 'validation.enumValue', messageParams: { allowed: '"low", "high"' } }),
      expect.objectContaining({ pointer: '/tags', keyword: 'minItems', messageKey: 'validation.minItems', messageParams: { min: 1, actual: 0 } }),
      expect.objectContaining({ pointer: '/extra/n', keyword: 'type', message: 'expected number, got string', messageKey: 'validation.type', messageParams: { expected: 'number', actual: 'string' } }),
      expect.objectContaining({ pointer: '/bogus', keyword: 'additionalProperties', messageKey: 'validation.unknownPropertyWithAllowed', messageParams: { key: 'bogus', allowed: 'name, level, tags, extra, flag' } }),
    ]))
    expect(violations).toHaveLength(5)
  })

  it('rejects anything outside an enum and follows refs', () => {
    expect(validateJsonSchema(schema, { name: 'a', level: 'extreme' })).toEqual([
      expect.objectContaining({ pointer: '/level', keyword: 'enum', message: 'must be one of: "low", "high"', messageKey: 'validation.enumValue' }),
    ])
  })

  it('stops descending after a type mismatch', () => {
    expect(validateJsonSchema(schema, { name: 1, tags: 'not-array' })).toEqual([
      expect.objectContaining({ pointer: '/name', keyword: 'type', message: 'expected string, got number', messageKey: 'validation.type' }),
      expect.objectContaining({ pointer: '/tags', keyword: 'type', message: 'expected array, got string', messageKey: 'validation.type' }),
    ])
  })

  it('describes object branches of anyOf with their keys', () => {
    const union: JsonSchema = {
      type: 'object',
      properties: {
        value: {
          anyOf: [
            { $ref: '#/$defs/WithA' },
            { type: 'object', properties: { b: { type: 'string' } }, additionalProperties: false },
          ],
        },
      },
      $defs: {
        JsonValue: { anyOf: [{ type: 'null' }, { type: 'string' }] },
        WithA: { type: 'object', properties: { a: { $ref: '#/$defs/JsonValue' } }, additionalProperties: false },
      },
    }
    const violations = validateJsonSchema(union, { value: 42 })
    expect(violations).toEqual([
      { pointer: '/value', keyword: 'anyOf', message: 'must match one of: object{a} | object{b}', messageKey: 'validation.anyOf', messageParams: { shapes: 'object{a} | object{b}' } },
    ])
    expect(validateJsonSchema(union, { value: { a: 'ok' } })).toEqual([])
    expect(validateJsonSchema(union, { value: { a: null } })).toEqual([])
  })

  it('resolves nested refs and descends into array items', () => {
    const list: JsonSchema = {
      type: 'object',
      properties: { rows: { type: 'array', items: { $ref: '#/$defs/Row' } } },
      $defs: {
        Row: { type: 'object', properties: { cells: { type: 'array', items: { $ref: '#/$defs/Cell' } } }, required: ['cells'], additionalProperties: false },
        Cell: { type: 'string' },
      },
    }
    expect(validateJsonSchema(list, { rows: [{ cells: ['a', 2] }] })).toEqual([
      { pointer: '/rows/0/cells/1', keyword: 'type', message: 'expected string, got number', messageKey: 'validation.type', messageParams: { expected: 'string', actual: 'number' } },
    ])
  })

  it('throws on unsupported keywords anywhere in the schema tree (generator drift guard)', () => {
    const drifted: JsonSchema = {
      type: 'object',
      properties: { name: { type: 'string', pattern: '^[a-z]+$' } },
    }
    expect(() => validateJsonSchema(drifted, { name: 'x' })).toThrow(/unsupported JSON Schema keyword "pattern"/)
  })

  it('throws on unresolvable refs', () => {
    expect(() => validateJsonSchema({ type: 'object', properties: { x: { $ref: '#/$defs/Missing' } } }, { x: 1 })).toThrow(/unresolved reference/)
  })
})

describe('appendPointer', () => {
  it('escapes the pointer segments defined by RFC 6901', () => {
    expect(appendPointer('/rows', 'a/b~c')).toBe('/rows/a~1b~0c')
  })
})