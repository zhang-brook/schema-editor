import { loadProjectForValidation as loadWithReader } from '../../../packages/core/src/core/validation/index'
import type { ValidationIssue } from '../../../packages/core/src/core/validation/index'
import type { ProjectDocuments } from '../../../packages/core/src/core/workspace/project-documents'
import { NodeProjectReader } from './node-reader'

/** Result of reading a project directory for validation: the assembled in-memory project plus every issue found */
export interface LoadedProject {
  project: ProjectDocuments
  issues: ValidationIssue[]
}

/** Read a project directory through the Node reader and validate it with the shared core loader */
export async function loadProjectForValidation(root: string): Promise<LoadedProject> {
  return loadWithReader(new NodeProjectReader(root))
}