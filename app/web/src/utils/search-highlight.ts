export interface HighlightSegment {
  text: string
  match: boolean
}

/** Split query text into unique lower-cased terms (same AND semantics as the core search) */
export function highlightTokens(query: string): string[] {
  return [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))]
}

/**
 * Split a display text into matched / unmatched segments for every occurrence of the query terms.
 * Matching is case-insensitive and literal (no regex); overlapping or adjacent ranges are merged.
 */
export function highlightSegments(text: string, query: string): HighlightSegment[] {
  const tokens = highlightTokens(query)
  if (!text) return []
  if (!tokens.length) return [{ text, match: false }]

  const lower = text.toLowerCase()
  const ranges: [number, number][] = []
  for (const token of tokens) {
    let from = 0
    while (from <= lower.length - token.length) {
      const idx = lower.indexOf(token, from)
      if (idx < 0) break
      ranges.push([idx, idx + token.length])
      from = idx + token.length
    }
  }
  if (!ranges.length) return [{ text, match: false }]

  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: [number, number][] = []
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }

  const segments: HighlightSegment[] = []
  let pos = 0
  for (const [start, end] of merged) {
    if (start > pos) segments.push({ text: text.slice(pos, start), match: false })
    segments.push({ text: text.slice(start, end), match: true })
    pos = end
  }
  if (pos < text.length) segments.push({ text: text.slice(pos), match: false })
  return segments
}