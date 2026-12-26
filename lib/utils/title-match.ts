/**
 * Loose title/author matching between Bookshelf (Readarr) metadata and
 * downstream media servers (BookLore, Audiobookshelf), which often store
 * subtitles, series suffixes, or punctuation differently.
 */

const LEADING_ARTICLE = /^(the|a|an)\s+/

export function normalizeTitle(value: string | null | undefined): string {
  if (!value) return ''
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .split(/[:;]| - /)[0]
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(LEADING_ARTICLE, '')
    .trim()
}

function authorTokens(value: string | null | undefined): Set<string> {
  if (!value) return new Set()
  return new Set(
    value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3)
  )
}

export function titlesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeTitle(a)
  const nb = normalizeTitle(b)
  if (!na || !nb) return false
  if (na === nb) return true
  const shorter = na.length <= nb.length ? na : nb
  const longer = na.length <= nb.length ? nb : na
  return shorter.length >= 6 && longer.includes(shorter)
}

/**
 * True when either side has no author data, or the two author strings share a name token.
 */
export function authorsOverlap(a: string | null | undefined, b: string | null | undefined): boolean {
  const ta = authorTokens(a)
  const tb = authorTokens(b)
  if (ta.size === 0 || tb.size === 0) return true
  for (const token of ta) {
    if (tb.has(token)) return true
  }
  return false
}

export function bookMatches(
  wanted: { title: string; author?: string | null },
  candidate: { title?: string | null; author?: string | null }
): boolean {
  return titlesMatch(wanted.title, candidate.title) && authorsOverlap(wanted.author, candidate.author)
}
