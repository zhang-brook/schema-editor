import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

/** Read-only project access on the local file system using the same project-relative POSIX paths as the editor writers */
export class NodeProjectReader {
  constructor(readonly root: string) {}

  private absolute(relativePath: string): string {
    return path.join(this.root, ...relativePath.split('/'))
  }

  /** Read the requested project files; files that do not exist are simply omitted, other I/O errors propagate */
  async load(paths: readonly string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>()
    for (const relativePath of paths) {
      try {
        result.set(relativePath, await readFile(this.absolute(relativePath), 'utf8'))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw error
      }
    }
    return result
  }

  /** Recursively list every file under a project-relative directory (sorted, POSIX separators); missing directories list as empty */
  async listFiles(directory: string): Promise<string[]> {
    const result: string[] = []
    const walk = async (relativeDirectory: string): Promise<void> => {
      let entries
      try {
        entries = await readdir(this.absolute(relativeDirectory), { withFileTypes: true })
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOENT' || code === 'ENOTDIR') return
        throw error
      }
      for (const entry of entries) {
        const relativePath = `${relativeDirectory}/${entry.name}`
        if (entry.isDirectory()) await walk(relativePath)
        else if (entry.isFile()) result.push(relativePath)
      }
    }
    await walk(directory)
    return result.sort()
  }

  async readText(relativePath: string): Promise<string | undefined> {
    return (await this.load([relativePath])).get(relativePath)
  }
}