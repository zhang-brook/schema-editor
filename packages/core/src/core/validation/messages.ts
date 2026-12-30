/**
 * Validation message catalog: stable localization keys + English templates.
 *
 * `validateProject` emits both:
 * - `message`: the English sentence consumed by the CLI and other text consumers
 * - `messageKey` / `messageParams`: a stable key + interpolation values so the editor can render the same issue
 *   in the user's language through vue-i18n (locales live under the top-level `validation` namespace)
 */

/** Interpolation values for a localized validation message */
export type ValidationMessageParams = Record<string, string | number>

export interface ValidationMessage {
  message: string
  messageKey: ValidationMessageKey
  messageParams?: ValidationMessageParams
}

const MESSAGE_TEMPLATES = {
  // Structural validation (generated JSON Schema violations)
  'validation.type': 'expected {expected}, got {actual}',
  'validation.required': 'missing required property "{key}"',
  'validation.unknownProperty': 'unknown property "{key}"',
  'validation.unknownPropertyWithAllowed': 'unknown property "{key}" (allowed: {allowed})',
  'validation.enumValue': 'must be one of: {allowed}',
  'validation.constValue': 'must equal {expected}',
  'validation.anyOf': 'must match one of: {shapes}',
  'validation.minItems': 'must contain at least {min} item(s), got {actual}',
  'validation.maxItems': 'must contain at most {max} item(s), got {actual}',

  // Semantic validation
  'validation.missingDocument': '{file} is missing',
  'validation.emptyNameSchema': 'Schema name must not be empty',
  'validation.emptyNameTable': 'Table name must not be empty',
  'validation.emptyNameField': 'Field name must not be empty',
  'validation.emptyNameIndexColumn': 'Index column name must not be empty',
  'validation.invalidNameSchema': '"{name}" is not a valid schema name: it is used as a folder name, so it must not contain / \\ < > : " | ? * or control characters, end with a dot or space, or be a reserved device name',
  'validation.invalidNameTable': '"{name}" is not a valid table name: it is used as a folder name, so it must not contain / \\ < > : " | ? * or control characters, end with a dot or space, or be a reserved device name',
  'validation.duplicateSchemaName': 'Duplicate schema name "{name}"',
  'validation.duplicateTableName': 'Duplicate table name "{name}"',
  'validation.schemaNameCollision': 'Schema name "{name}" collides with "{existing}": both map to the folder name "{disk}"',
  'validation.tableNameCollision': 'Table name "{name}" collides with "{existing}": both map to the folder name "{disk}"',
  'validation.duplicateFieldName': 'Duplicate field name "{field}" in table "{table}"',
  'validation.duplicateIndexName': 'Duplicate index name "{index}" in table "{table}"',
  'validation.logicalDeletePredicateMissing': 'Logical delete mode "custom" requires predicate; until one is set it falls back to field-name inference',
  'validation.logicalDeletePredicateIgnored': 'predicate "{predicate}" is ignored because mode is "{mode}"; the resolved predicate is "{expected}"',
  'validation.commonFieldMissing': 'Field "{field}" uses a common field that is not defined in common.json common_used_fields',
  'validation.unifiedTypeUnknown': 'Unified type "{type}" is not defined in common.json unified_types; the field falls back to its own field_type / dialect overrides',
  'validation.fieldTypeMissing': 'Field "{field}" resolves to an empty type for: {dialects}. Set unified_type, field_type, or the per-dialect field_type',
  'validation.indexTypeUnknown': 'Index type {types} is not supported (expected "index" or "unique"); it is generated as a normal index',
  'validation.indexColumnMissing': 'Index column "{column}" does not match any field of table "{table}"',
  'validation.activeOnlyNotUnique': 'active_only only takes effect on unique indexes; this index is not unique for: {dialects}',
  'validation.whereIncludesLogicalDeleteField': 'where already mentions the logical delete field "{field}"; for active_only unique indexes the not-deleted predicate is appended automatically, so it can be removed from where',
  'validation.activeOnlyMissing': 'Unique index does not check active_only while logical delete field "{field}" exists; soft-deleted rows will still occupy uniqueness for: {dialects}. Check active_only, or ignore this warning if this index must stay unique across deleted rows',
  'validation.initialDataFieldUnknown': 'Initial data column "{column}" does not match any field of table "{table}"; it is ignored when INSERT statements are generated',
} as const

export type ValidationMessageKey = keyof typeof MESSAGE_TEMPLATES

/** Every message key, e.g. for locale completeness checks */
export const VALIDATION_MESSAGE_KEYS = Object.keys(MESSAGE_TEMPLATES) as ValidationMessageKey[]

function formatTemplate(template: string, params?: ValidationMessageParams): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match))
}

/** Build the English `message` plus the localization descriptor for a message key */
export function validationMessage(key: ValidationMessageKey, params?: ValidationMessageParams): ValidationMessage {
  return {
    message: formatTemplate(MESSAGE_TEMPLATES[key], params),
    messageKey: key,
    ...(params ? { messageParams: params } : {}),
  }
}