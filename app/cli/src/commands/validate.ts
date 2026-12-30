import type { ValidationIssue } from '../../../../packages/core/src/core/validation/index'
import { loadProjectForValidation } from '../project-loader'

export interface CommandResult {
  exitCode: number
  output: string
}

/** Compiler-style one-line rendering: `file#/pointer: severity [code] message` */
export function formatIssue(issue: ValidationIssue): string {
  const location = `${issue.file}${issue.pointer ? `#${issue.pointer}` : ''}`
  return `${location}: ${issue.severity} [${issue.code}] ${issue.message}`
}

/**
 * Validate a project directory: structural checks against the generated JSON Schemas plus the semantic rules.
 * Exit code 1 when any error is found (or any warning with --strict); --json prints a machine-readable report.
 */
export async function runValidate(root: string, options: { json?: boolean, strict?: boolean } = {}): Promise<CommandResult> {
  const { issues } = await loadProjectForValidation(root)
  const errors = issues.filter(issue => issue.severity === 'error').length
  const warnings = issues.length - errors
  const failed = errors > 0 || (options.strict === true && warnings > 0)

  if (options.json) {
    // Keep the documented machine-readable shape (the localization descriptor stays internal to the editor)
    const reportIssues = issues.map(({ severity, code, file, pointer, message }) => ({ severity, code, file, pointer, message }))
    return {
      exitCode: failed ? 1 : 0,
      output: JSON.stringify({ ok: !failed, errors, warnings, issues: reportIssues }, null, 2),
    }
  }

  const lines = issues.map(formatIssue)
  if (issues.length === 0) lines.push('No issues found.')
  else lines.push(`${errors} error(s), ${warnings} warning(s)`)
  return { exitCode: failed ? 1 : 0, output: lines.join('\n') }
}