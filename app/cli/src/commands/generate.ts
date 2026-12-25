import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { OUTPUT_DIR } from '../../../../packages/core/src/core/workspace/layout'
import { generatedFileChanges } from '../../../../packages/core/src/core/workspace/project-documents'
import { loadWorkspaceDocuments } from '../../../../packages/core/src/core/workspace/workspace-session'
import { NodeProjectReader } from '../node-reader'
import { loadProjectForValidation } from '../project-loader'
import { formatIssue, type CommandResult } from './validate'

/**
 * Generate the SQL outputs for a project directory (same layout and content as the editor: output/<dialect>/*.sql).
 * Refuses to run while the project has validation errors, since the SQL would be derived from a broken definition.
 */
export async function runGenerate(root: string, options: { out?: string } = {}): Promise<CommandResult> {
  const validation = await loadProjectForValidation(root)
  const errors = validation.issues.filter(issue => issue.severity === 'error')
  if (errors.length > 0) {
    return {
      exitCode: 1,
      output: [...errors.map(formatIssue), '', `Found ${errors.length} validation error(s); fix them before generating SQL.`].join('\n'),
    }
  }

  const reader = new NodeProjectReader(root)
  const { project } = await loadWorkspaceDocuments(reader)
  const changes = generatedFileChanges(project, [], new Map(), 'manual')
  const outRoot = path.resolve(options.out ?? path.join(root, OUTPUT_DIR))
  const written: string[] = []

  for (const change of changes) {
    if (!change.path.startsWith(`${OUTPUT_DIR}/`)) continue
    const relativePath = change.path.slice(OUTPUT_DIR.length + 1)
    const target = path.join(outRoot, ...relativePath.split('/'))
    if (change.content === null) {
      await rm(target, { force: true })
      continue
    }
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, change.content, 'utf8')
    written.push(relativePath)
  }

  if (written.length === 0) return { exitCode: 0, output: 'No SQL output generated (no schemas or initial data).' }
  return {
    exitCode: 0,
    output: [`Generated ${written.length} SQL file(s) in ${outRoot}:`, ...written.map(relativePath => `  ${relativePath}`)].join('\n'),
  }
}