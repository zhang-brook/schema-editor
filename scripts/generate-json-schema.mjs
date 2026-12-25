/**
 * Generates the JSON Schema (draft 2020-12) files for project documents from the TypeScript types.
 *
 * Usage:
 *   node scripts/generate-json-schema.mjs           # write packages/core/schema/*.schema.json
 *   node scripts/generate-json-schema.mjs --check   # exit 1 when the committed files are stale (used by CI)
 *
 * Source of truth: packages/core/src/types/documents.ts (on-disk shapes) and the types they reference.
 * Only the TypeScript constructs used by those files are supported; anything else fails loudly so the
 * schema can never silently drift from the code.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const coreDir = fileURLToPath(new URL('../packages/core', import.meta.url))
const entryFile = path.join(coreDir, 'src/types/documents.ts')
const outDir = path.join(coreDir, 'schema')

/** One JSON Schema file per on-disk document kind */
const DOCUMENTS = [
  { type: 'CommonDocument', file: 'common.schema.json', title: 'schema-editor project: common.json' },
  { type: 'DatabaseDocument', file: 'database.schema.json', title: 'schema-editor project: current/database.json' },
  { type: 'SchemaDocument', file: 'schema.schema.json', title: 'schema-editor project: current/schemas/<schema>/schema.json' },
  { type: 'TableDocument', file: 'table.schema.json', title: 'schema-editor project: current/schemas/<schema>/<table>/table.json' },
  { type: 'InitialDataDocument', file: 'initial-data.schema.json', title: 'schema-editor project: current/schemas/<schema>/<table>/initial-data.json' },
  { type: 'VersionSnapshot', file: 'version.schema.json', title: 'schema-editor project: versions/<id>.json' },
  { type: 'Migration', file: 'migration.schema.json', title: 'schema-editor project: migrations/<id>.json' },
  { type: 'Environment', file: 'environment.schema.json', title: 'schema-editor project: environments/<id>.json' },
]

const HEADER_COMMENT = 'GENERATED FILE — do not edit by hand. Run `pnpm schema:generate` to update.'

// ===== TypeScript program =====

const config = ts.readConfigFile(path.join(coreDir, 'tsconfig.json'), ts.sys.readFile)
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, coreDir)
const program = ts.createProgram({ rootNames: [entryFile], options: { ...parsed.options, noEmit: true } })
const diagnostics = ts.getPreEmitDiagnostics(program).filter(d => d.file?.fileName === entryFile)
if (diagnostics.length > 0) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => coreDir,
    getCanonicalFileName: fileName => fileName,
    getNewLine: () => '\n',
  }))
  process.exit(1)
}

const checker = program.getTypeChecker()
const sourceFile = program.getSourceFile(entryFile)
if (!sourceFile) throw new Error(`Cannot load ${entryFile}`)
const moduleSymbol = checker.getSymbolAtLocation(sourceFile)
if (!moduleSymbol) throw new Error('Cannot read the exports of documents.ts')
const exported = new Map(checker.getExportsOfModule(moduleSymbol).map(symbol => [symbol.getName(), symbol]))

// ===== Helpers =====

function declarationComment(declaration) {
  if (!declaration) return ''
  const parts = []
  for (const doc of ts.getJSDocCommentsAndTags(declaration)) {
    if (!ts.isJSDoc(doc)) continue
    const text = ts.displayPartsToString(doc.comment).trim()
    if (text) parts.push(text)
  }
  return parts.join('\n')
}

function symbolComment(symbol) {
  const text = ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()
  if (text) return text
  for (const declaration of symbol.getDeclarations() ?? []) {
    const legacy = declarationComment(declaration)
    if (legacy) return legacy
  }
  return ''
}

/** Named interface / type alias symbols declared by this project become reusable $defs; lib generics and anonymous types stay inline */
function declaredSymbol(type) {
  const symbol = type.aliasSymbol ?? type.getSymbol()
  if (!symbol) return undefined
  const declarations = symbol.getDeclarations() ?? []
  const named = declarations.some(declaration =>
    (ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)) && !declaration.getSourceFile().isDeclarationFile)
  return named ? symbol : undefined
}

/** Declaration order: TypeScript returns mapped-type properties in an arbitrary order, their declarations still point at the source */
function declarationOrder(symbol) {
  const positions = (symbol.getDeclarations() ?? []).map(declaration => declaration.pos)
  return positions.length > 0 ? Math.min(...positions) : Number.MAX_SAFE_INTEGER
}

function withDescription(schema, description) {
  return description ? { description, ...schema } : schema
}

// ===== Schema builder =====

class SchemaBuilder {
  constructor() {
    this.defs = new Map()
  }

  reset() {
    this.defs = new Map()
  }

  /** Entry for every nested type: named types go to $defs and are referenced, everything else is inlined */
  build(type) {
    const symbol = declaredSymbol(type)
    if (symbol) return this.ref(symbol, type)
    return this.buildBody(type)
  }

  ref(symbol, type) {
    const name = symbol.getName()
    if (!this.defs.has(name)) {
      // Reserve the slot first so recursive types terminate on the placeholder
      this.defs.set(name, {})
      this.defs.set(name, withDescription(this.buildBody(type), symbolComment(symbol)))
    }
    return { $ref: `#/$defs/${name}` }
  }

  buildBody(type) {
    const flags = type.flags

    if (type.isUnion()) return this.buildUnion(type)
    if (type.isIntersection()) return { allOf: type.types.map(member => this.build(member)) }

    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {}
    if (flags & ts.TypeFlags.String) return { type: 'string' }
    if (flags & ts.TypeFlags.Number) return { type: 'number' }
    if (flags & ts.TypeFlags.Boolean) return { type: 'boolean' }
    if (flags & ts.TypeFlags.Null) return { type: 'null' }
    if (flags & ts.TypeFlags.StringLiteral) return { type: 'string', const: type.value }
    if (flags & ts.TypeFlags.NumberLiteral) return { type: 'number', const: type.value }
    if (flags & ts.TypeFlags.BooleanLiteral) return { type: 'boolean', const: type.intrinsicName === 'true' }
    if (flags & ts.TypeFlags.Undefined) return {}
    if (flags & ts.TypeFlags.Object) return this.buildObject(type)

    throw new Error(`Unsupported type: ${checker.typeToString(type)} (flags ${flags})`)
  }

  buildUnion(type) {
    const raw = type.types.filter(member => !(member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Never)))

    // boolean is represented as true | false literal members inside a union: collapse the pair back to a single boolean
    let hasBoolean = false
    if (raw.filter(member => member.flags & ts.TypeFlags.BooleanLiteral).length === 2) {
      hasBoolean = true
    }
    const members = raw.filter(member => !(hasBoolean && (member.flags & ts.TypeFlags.BooleanLiteral)))

    if (members.length === 0) return hasBoolean ? { type: 'boolean' } : {}
    if (members.length === 1 && !hasBoolean) return this.build(members[0])

    if (!hasBoolean) {
      const allStringLiterals = members.every(member => member.flags & ts.TypeFlags.StringLiteral)
      const allNumberLiterals = members.every(member => member.flags & ts.TypeFlags.NumberLiteral)
      if (allStringLiterals) return { type: 'string', enum: members.map(member => member.value) }
      if (allNumberLiterals) return { type: 'number', enum: members.map(member => member.value) }
    }

    const schemas = members.map(member => this.build(member))
    if (hasBoolean) schemas.push({ type: 'boolean' })
    return { anyOf: schemas }
  }

  buildObject(type) {
    if (checker.isTupleType(type)) {
      const elements = checker.getTypeArguments(type)
      return {
        type: 'array',
        prefixItems: elements.map(element => this.build(element)),
        minItems: elements.length,
        maxItems: elements.length,
      }
    }

    if (checker.isArrayType(type)) {
      const [element] = checker.getTypeArguments(type)
      return { type: 'array', items: this.build(element) }
    }

    const properties = checker.getPropertiesOfType(type).toSorted((a, b) => declarationOrder(a) - declarationOrder(b))
    const indexInfos = checker.getIndexInfosOfType(type)
    const stringIndex = indexInfos.find(info => info.keyType.flags & ts.TypeFlags.String)

    if (properties.length === 0 && !stringIndex) return { type: 'object' }

    const propertySchemas = {}
    const required = []
    for (const property of properties) {
      const declaration = property.valueDeclaration ?? property.getDeclarations()?.[0]
      const propertyType = checker.getTypeOfSymbolAtLocation(property, declaration ?? sourceFile)
      // Optional properties carry `undefined` in their type; absence is expressed by `required` instead
      propertySchemas[property.getName()] = withDescription(this.build(propertyType), symbolComment(property))
      if (!(property.flags & ts.SymbolFlags.Optional)) required.push(property.getName())
    }

    return {
      type: 'object',
      ...(properties.length > 0 ? { properties: propertySchemas } : {}),
      ...(required.length > 0 ? { required } : {}),
      ...(stringIndex ? { additionalProperties: this.build(stringIndex.type) } : { additionalProperties: false }),
    }
  }
}

// ===== Generation =====

function declaredTypeOf(symbol) {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return checker.getDeclaredTypeOfSymbol(target)
}

function generateDocument(builder, document) {
  const symbol = exported.get(document.type)
  if (!symbol) throw new Error(`Type ${document.type} is not exported from types/documents.ts`)

  builder.reset()
  const body = builder.buildBody(declaredTypeOf(symbol))
  const schema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $comment: HEADER_COMMENT,
    title: document.title,
    ...body,
  }
  if (builder.defs.size > 0) {
    schema.$defs = Object.fromEntries([...builder.defs].sort(([a], [b]) => a.localeCompare(b)))
  }
  return `${JSON.stringify(schema, null, 2)}\n`
}

const check = process.argv.includes('--check')
const builder = new SchemaBuilder()
const outputs = DOCUMENTS.map(document => ({ ...document, content: generateDocument(builder, document) }))

// `$defs` placeholders must all be filled in; a leftover empty object means the type graph was not fully resolved
for (const output of outputs) {
  const schema = JSON.parse(output.content)
  for (const [name, def] of Object.entries(schema.$defs ?? {})) {
    if (Object.keys(def).length === 0) throw new Error(`${output.file}: definition ${name} was not resolved`)
  }
}

if (check) {
  const stale = []
  for (const output of outputs) {
    const target = path.join(outDir, output.file)
    if (!existsSync(target) || readFileSync(target, 'utf8') !== output.content) stale.push(output.file)
  }
  if (stale.length > 0) {
    console.error(`JSON Schema is out of date: ${stale.join(', ')}. Run \`pnpm schema:generate\` and commit the result.`)
    process.exit(1)
  }
  console.log(`JSON Schema is up to date (${outputs.length} files)`)
}
else {
  mkdirSync(outDir, { recursive: true })
  for (const output of outputs) {
    writeFileSync(path.join(outDir, output.file), output.content)
    console.log(`Wrote packages/core/schema/${output.file}`)
  }
}