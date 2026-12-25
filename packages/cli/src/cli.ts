import { realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pkg from '../package.json'
import { runGenerate } from './commands/generate'
import { runSchema } from './commands/schema'
import { runValidate } from './commands/validate'

export interface CliIO {
  stdout: (text: string) => void
  stderr: (text: string) => void
  cwd: string
}

const defaultIO: CliIO = {
  stdout: text => process.stdout.write(`${text}\n`),
  stderr: text => process.stderr.write(`${text}\n`),
  cwd: process.cwd(),
}

const HELP = `schema-editor-cli ${pkg.version} — validate and build schema-editor projects

Usage:
  schema-editor validate [dir] [--json] [--strict]     Validate the project (JSON Schema + semantic rules)
  schema-editor generate [dir] [--out <dir>]           Generate SQL files (default: <dir>/output)
  schema-editor schema [name]                          Print a JSON Schema contract, or list all of them
  schema-editor --help | --version

Options:
  --json     Machine-readable JSON output (validate)
  --strict   Treat warnings as failures (validate)
  --out      Output directory for generated SQL (generate)`

const VALUE_OPTIONS = new Set(['--out'])
const BOOLEAN_OPTIONS = new Set(['--json', '--strict', '--help', '-h', '--version', '-v'])

interface ParsedArgs {
  positionals: string[]
  flags: Set<string>
  values: Map<string, string>
  error?: string
}

function parseArgs(args: string[]): ParsedArgs {
  const parsed: ParsedArgs = { positionals: [], flags: new Set(), values: new Map() }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (arg === '--') {
      parsed.positionals.push(...args.slice(i + 1))
      break
    }
    if (!arg.startsWith('-')) {
      parsed.positionals.push(arg)
      continue
    }
    const equals = arg.indexOf('=')
    const name = equals === -1 ? arg : arg.slice(0, equals)
    if (VALUE_OPTIONS.has(name)) {
      const value = equals === -1 ? args[++i] : arg.slice(equals + 1)
      if (!value) {
        parsed.error = `Missing value for ${name}`
        return parsed
      }
      parsed.values.set(name, value)
      continue
    }
    if (BOOLEAN_OPTIONS.has(name) && equals === -1) {
      parsed.flags.add(name)
      continue
    }
    parsed.error = `Unknown option: ${arg}`
    return parsed
  }
  return parsed
}

/** Execute one CLI invocation; returns the process exit code and writes human or JSON output through `io` */
export async function runCli(argv: string[], io: CliIO = defaultIO): Promise<number> {
  const [command, ...rest] = argv
  const parsed = parseArgs(rest)
  if (parsed.error) {
    io.stderr(parsed.error)
    return 1
  }
  if (command === undefined) {
    io.stdout(HELP)
    return 1
  }
  if (command === 'help' || command === '--help' || command === '-h' || parsed.flags.has('--help') || parsed.flags.has('-h')) {
    io.stdout(HELP)
    return 0
  }
  if (command === '--version' || command === '-v' || parsed.flags.has('--version')) {
    io.stdout(pkg.version)
    return 0
  }

  try {
    switch (command) {
      case 'validate': {
        const root = path.resolve(io.cwd, parsed.positionals[0] ?? '.')
        const json = parsed.flags.has('--json')
        const result = await runValidate(root, { json, strict: parsed.flags.has('--strict') })
        // JSON reports are always printed on stdout so callers can pipe them
        if (json || result.exitCode === 0) io.stdout(result.output)
        else io.stderr(result.output)
        return result.exitCode
      }
      case 'generate': {
        const root = path.resolve(io.cwd, parsed.positionals[0] ?? '.')
        const out = parsed.values.get('--out')
        const result = await runGenerate(root, { out: out === undefined ? undefined : path.resolve(io.cwd, out) })
        if (result.exitCode === 0) io.stdout(result.output)
        else io.stderr(result.output)
        return result.exitCode
      }
      case 'schema': {
        const result = runSchema(parsed.positionals[0])
        if (result.exitCode === 0) io.stdout(result.output)
        else io.stderr(result.output)
        return result.exitCode
      }
      default:
        io.stderr(`Unknown command: ${command}\n\n${HELP}`)
        return 1
    }
  } catch (error) {
    io.stderr(`Error: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

/** Whether this module is the process entry point (false when imported by tests) */
function isMainModule(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (isMainModule()) {
  process.exitCode = await runCli(process.argv.slice(2))
}