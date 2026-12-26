import { readProjectDocuments, type ProjectReader } from '../workspace/project-loader'
import type { ProjectDocuments } from '../workspace/project-documents'
import { validateProject, type ValidationIssue } from './validate-project'

export interface LoadedProjectForValidation {
  project: ProjectDocuments
  issues: ValidationIssue[]
}

/**
 * Read a project tolerantly and validate it (document issues first, then structural + semantic checks).
 * Shared by every validation consumer (CLI, tooling); the browser editor validates its in-memory state directly.
 */
export async function loadProjectForValidation(writer: ProjectReader): Promise<LoadedProjectForValidation> {
  const { project, issues: documentIssues } = await readProjectDocuments(writer, { tolerant: true })
  return { project, issues: [...documentIssues, ...validateProject(project)] }
}