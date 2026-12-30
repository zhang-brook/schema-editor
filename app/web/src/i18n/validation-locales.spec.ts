import { describe, expect, it } from 'vitest'
import { VALIDATION_MESSAGE_KEYS } from 'schema-editor-core/core/validation'
import en from './locales/en.json'
import zhCN from './locales/zh-CN.json'
import zhTW from './locales/zh-TW.json'

type ValidationTable = Record<string, unknown>

function validationTable(messages: unknown): ValidationTable {
  return ((messages as { validation?: ValidationTable }).validation ?? {}) as ValidationTable
}

describe('validation message locales', () => {
  it('defines every core validation message key in every locale', () => {
    for (const [locale, messages] of Object.entries({ en, 'zh-CN': zhCN, 'zh-TW': zhTW })) {
      const table = validationTable(messages)
      for (const key of VALIDATION_MESSAGE_KEYS) {
        const shortKey = key.slice('validation.'.length)
        expect(table[shortKey], `${locale} is missing ${key}`).toBeTypeOf('string')
      }
    }
  })

  it('keeps the same set of validation keys across locales', () => {
    const englishKeys = Object.keys(validationTable(en)).sort()
    expect(Object.keys(validationTable(zhCN)).sort()).toEqual(englishKeys)
    expect(Object.keys(validationTable(zhTW)).sort()).toEqual(englishKeys)
    expect(englishKeys).toEqual(VALIDATION_MESSAGE_KEYS.map(key => key.slice('validation.'.length)).sort())
  })
})