import { describe, expect, it } from 'vitest'
import type { FileChange } from '../workspace/save-coordinator'
import { MIGRATIONS_DIR, VERSIONS_DIR } from '../workspace/layout'
import {
  decodeEnvironment,
  decodeMigration,
  decodeVersion,
  listDocuments,
  listVersionSummaries,
  readDocument,
  removeDocument,
  stageDocument,
  type VersionDocumentStore,
} from './document-store'

class MemoryDocuments implements VersionDocumentStore {
  readonly files = new Map<string, string>()
  readonly updates: FileChange[][] = []

  update(changes: readonly FileChange[]) {
    this.updates.push(changes.map(change => ({ ...change })))
    for (const change of changes) {
      if (change.content === null) this.files.delete(change.path)
      else this.files.set(change.path, change.content)
    }
  }
}

const version = (id: string, createdAt: string) => ({
  id,
  name: `v-${id}`,
  created_at: createdAt,
  struct_version: '1.0',
  schema_order: ['app'],
  initial_data: {},
  common: null,
  schemas: [],
})

const migration = (id: string) => ({
  id,
  name: 'm1',
  from_version: 'a',
  to_version: 'b',
  steps: [{ type: 'auto_diff' }],
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
})

describe('version document store', () => {
  it('lists valid documents sorted by created_at and skips malformed or nested files', () => {
    const documents = new MemoryDocuments()
    documents.files.set(`${VERSIONS_DIR}/second.json`, JSON.stringify(version('second', '2026-02-01T00:00:00.000Z')))
    documents.files.set(`${VERSIONS_DIR}/first.json`, JSON.stringify(version('first', '2026-01-01T00:00:00.000Z')))
    documents.files.set(`${VERSIONS_DIR}/broken.json`, '{ not json')
    documents.files.set(`${VERSIONS_DIR}/wrong-id.json`, JSON.stringify(version('other', '2026-01-01T00:00:00.000Z')))
    documents.files.set(`${VERSIONS_DIR}/nested/x.json`, JSON.stringify(version('x', '2026-01-01T00:00:00.000Z')))

    expect(listVersionSummaries(documents).map(item => item.id)).toEqual(['first', 'second'])
    expect(readDocument(documents, VERSIONS_DIR, '../first', decodeVersion)).toBeNull()
  })

  it('stages new documents and refuses to overwrite existing ids on create', () => {
    const documents = new MemoryDocuments()
    const created = stageDocument(documents, VERSIONS_DIR, version('v1', '2026-01-01T00:00:00.000Z') as never, decodeVersion, true)
    expect(created.id).toBe('v1')
    expect(documents.files.has(`${VERSIONS_DIR}/v1.json`)).toBe(true)

    expect(() => stageDocument(documents, VERSIONS_DIR, version('v1', '2026-01-02T00:00:00.000Z') as never, decodeVersion, true))
      .toThrow('Cannot overwrite existing document')
    expect(() => stageDocument(documents, VERSIONS_DIR, { ...version('v2', '2026-01-01T00:00:00.000Z'), struct_version: 1 } as never, decodeVersion, true))
      .toThrow('Invalid document')
  })

  it('removes staged documents and refuses to overwrite unreadable existing files', () => {
    const documents = new MemoryDocuments()
    documents.files.set(`${VERSIONS_DIR}/v1.json`, '{ broken')
    expect(() => stageDocument(documents, VERSIONS_DIR, version('v1', '2026-01-01T00:00:00.000Z') as never, decodeVersion))
      .toThrow('Cannot overwrite existing document')

    removeDocument(documents, VERSIONS_DIR, 'v1')
    expect(documents.files.has(`${VERSIONS_DIR}/v1.json`)).toBe(false)
    removeDocument(documents, VERSIONS_DIR, 'missing')
  })

  it('normalizes legacy migrations without renames in memory only', () => {
    const raw = migration('m1')
    const decoded = decodeMigration(raw)
    expect(decoded?.renames).toEqual([])
    expect('renames' in raw).toBe(false)
    expect(listDocuments({ files: new Map([[`${MIGRATIONS_DIR}/m1.json`, JSON.stringify(raw)]]), update: () => {} }, MIGRATIONS_DIR, decodeMigration))
      .toEqual([expect.objectContaining({ id: 'm1', renames: [] })])
    expect(decodeMigration({ ...raw, steps: [{ type: 'unknown_step' }] })).toBeNull()
  })

  it('decodes environment documents', () => {
    expect(decodeEnvironment({ id: 'e1', name: 'dev', created_at: '2026-01-01', updated_at: '2026-01-01', version_id: 'v1' })?.id).toBe('e1')
    expect(decodeEnvironment({ id: 'e1', name: 'dev' })).toBeNull()
  })
})