/** One-shot request from global search to scroll to and briefly highlight a row in the current table editor */
export interface SearchFocusTarget {
  kind: 'field' | 'index' | 'initialRow'
  schemaName: string
  tableName: string
  /** Row index inside table.fields / table.indexes / initialData.rows */
  rowIdx: number
  /** Monotonic token so repeated hits on the same row still trigger the highlight */
  nonce: number
}