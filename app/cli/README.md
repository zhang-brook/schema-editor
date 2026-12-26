# schema-editor-cli

Command-line interface for [schema-editor](https://github.com/zhang-brook/schema-editor) projects.

It shares the exact validation and SQL generation logic of the editor (`schema-editor-core`), so anything accepted here produces the same `output/<dialect>/*.sql` files as the app.

## Usage

```sh
npx schema-editor-cli validate [dir] [--json] [--strict]
npx schema-editor-cli generate [dir] [--out <dir>]
npx schema-editor-cli schema [name]
```

`[dir]` defaults to the current directory.

### `validate`

Checks every document in the project against the generated JSON Schemas, then applies the semantic rules JSON Schema cannot express.

```sh
schema-editor validate ./my-project
schema-editor validate ./my-project --json      # machine-readable report
schema-editor validate ./my-project --strict    # warnings also fail (CI gate)
```

- Exit code `0`: no errors (warnings are allowed unless `--strict`).
- Exit code `1`: at least one error (or a warning with `--strict`), an unknown option, or an unreadable project.
- Human output lines use `file#/json-pointer: severity [code] message`.
- `--json` prints `{ ok, errors, warnings, issues: [{ severity, code, file, pointer, message }] }` to stdout.

### `generate`

Runs validation first and refuses to generate SQL while errors remain, then writes the same files as the editor into `output/` (or `--out`): `<dialect>/<schema>.sql`, `<initial data>.sql`, `__all_schemas__.sql`, `__initial_data__.sql` and `__all__.sql` for every enabled dialect.

```sh
schema-editor generate ./my-project
schema-editor generate ./my-project --out ./dist-sql
```

### `schema`

Prints the JSON Schema contract for one on-disk document (`common`, `database`, `schema`, `table`, `initial-data`, `version`, `migration`, `environment`), or lists them all.

```sh
schema-editor schema table
```

## Use in GitHub Actions

```yaml
- uses: actions/setup-node@v4
  with:
    node-version: 22
- run: npx --yes schema-editor-cli validate ./path/to/project --strict
- run: npx --yes schema-editor-cli generate ./path/to/project
```

## Use from an AI agent

1. Run `schema-editor schema` and then `schema-editor schema <name>` to get the authoritative document contract before editing JSON.
2. Edit the JSON documents.
3. Run `schema-editor validate --json`; every issue carries a stable `code`, the project-relative `file` and an RFC 6901 `pointer` to the exact value to fix.

## Stable issue codes

| Code | Severity | Meaning |
| --- | --- | --- |
| `invalid-type` | error | Value is not the expected JSON type |
| `missing-property` | error | A required property is absent |
| `unknown-property` | error | Property is not part of the document contract |
| `invalid-enum-value` | error | Value is outside the allowed list |
| `invalid-const-value` | error | Value differs from the fixed constant |
| `invalid-shape` | error | Value matches none of the allowed union shapes |
| `too-few-items` / `too-many-items` | error | Array length out of bounds |
| `invalid-json` | error | File is not valid JSON |
| `missing-document` | error | Required project document is missing (e.g. `common.json`) |
| `empty-name` | error | Schema, table, field or index column name is empty |
| `invalid-name` | error | Schema / table name is not usable as a folder name |
| `duplicate-name` | error | Name repeats, or two names collide on disk (case / sanitized characters) |
| `common-field-missing` | error | Field uses a common field that is not defined in `common_used_fields` |
| `field-type-missing` | error | An enabled dialect resolves the field to an empty type |
| `index-column-missing` | error | Index column does not match any field of the table |
| `unified-type-unknown` | warning | `unified_type` is not defined in `common.json`; falls back to the field type |
| `index-type-unknown` | warning | Index `type` is neither `index` nor `unique`; generated as a normal index |
| `active-only-not-unique` | warning | `active_only` has no effect on a non-unique index |
| `initial-data-field-unknown` | warning | Initial data column does not match a field; ignored when generating INSERT |

## Releasing

The CLI has its own version line (`app/cli/package.json`) and is published by [publish-cli.yml](../../.github/workflows/publish-cli.yml) when a `cli-v*` tag is pushed:

```sh
# 1. bump "version" in app/cli/package.json, commit, and push to GitHub
# 2. tag and push (triggers the publish workflow)
git tag cli-v0.2.0
git push github cli-v0.2.0
```

- The workflow fails when the tag does not match `app/cli/package.json`'s version, runs `pnpm type-check`, `pnpm test:unit run`, `pnpm schema:check` and `pnpm cli:build`, then publishes with `--provenance --access public`.
- A tag with a hyphen after the version (`cli-v0.2.0-beta.1`) is published under the `next` dist-tag instead of `latest`.
- An already published version is skipped instead of failing the run.
- Authentication: add an `NPM_TOKEN` repository secret for the first publish; afterwards configure a Trusted Publisher for this repository and workflow file on npmjs.com and remove the secret so npm authenticates through OIDC.