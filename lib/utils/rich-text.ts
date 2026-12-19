/*
 * Book and author descriptions come from Bookshelf's `overview`, which is sometimes HTML
 * (publisher blurbs with <p>, <ul>, <i>...) and sometimes plain text with line breaks.
 * These helpers flatten it to plain text; components/ui/rich-text.tsx renders its safe subset
 * as React elements. Nothing is ever injected as raw HTML: attributes are dropped, unknown tags
 * keep only their text, and React escapes all text.
 */

export const BLOCK_TAGS = new Set(['p', 'div', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
export const INLINE_TAGS = new Set(['b', 'strong', 'i', 'em', 'u', 'cite', 'span', 'a', 'small', 'sup', 'sub'])

// A tag we know, so plain text such as "I <3 this" or "a < b" is never mistaken for HTML.
const KNOWN_TAG = /<\/?\s*(p|div|ul|ol|li|blockquote|h[1-6]|br|b|strong|i|em|u|cite|span|a|small|sup|sub)\b[^>]*>/i
export const TAG = /<(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0',
  mdash: '\u2014', ndash: '\u2013', hellip: '\u2026',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  laquo: '\u00ab', raquo: '\u00bb', copy: '\u00a9', reg: '\u00ae', trade: '\u2122',
  aacute: '\u00e1', agrave: '\u00e0', acirc: '\u00e2', auml: '\u00e4', atilde: '\u00e3', aring: '\u00e5',
  eacute: '\u00e9', egrave: '\u00e8', ecirc: '\u00ea', euml: '\u00eb',
  iacute: '\u00ed', igrave: '\u00ec', icirc: '\u00ee', iuml: '\u00ef',
  oacute: '\u00f3', ograve: '\u00f2', ocirc: '\u00f4', ouml: '\u00f6', otilde: '\u00f5', oslash: '\u00f8',
  uacute: '\u00fa', ugrave: '\u00f9', ucirc: '\u00fb', uuml: '\u00fc',
  ccedil: '\u00e7', ntilde: '\u00f1', szlig: '\u00df', aelig: '\u00e6',
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

/** Removes <script>, <style> and similar elements together with their content. */
export function stripDroppedContent(html: string): string {
  return html.replace(/<(script|style|iframe|object|embed|template|noscript)\b[^>]*>[\s\S]*?(<\/\1\s*>|$)/gi, '')
}

export function containsHtml(text: string): boolean {
  return KNOWN_TAG.test(text)
}

/** Flattens a description to plain text, for previews, line-clamped cards and Discord. */
export function htmlToPlainText(text: string): string {
  if (!containsHtml(text)) return decodeEntities(text).trim()
  const out = stripDroppedContent(text).replace(TAG, (_tag, closing: string, rawName: string) => {
    const name = rawName.toLowerCase()
    if (name === 'br') return '\n'
    if (name === 'li') return closing ? '' : '\n\u2022 '
    if (BLOCK_TAGS.has(name)) return '\n\n'
    return ''
  })
  return decodeEntities(out)
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
