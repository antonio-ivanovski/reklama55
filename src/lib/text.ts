const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  bdquo: '„',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  euro: '€',
  copy: '©',
  reg: '®',
  trade: '™',
}

function decodeNumericEntity(code: number, fallback: string): string {
  if (
    !Number.isInteger(code) ||
    code <= 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return fallback
  }
  return String.fromCodePoint(code)
}

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return decodeNumericEntity(Number.parseInt(entity.slice(2), 16), match)
    }
    if (entity.startsWith('#')) {
      return decodeNumericEntity(Number.parseInt(entity.slice(1), 10), match)
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

/**
 * Upstream fields sometimes contain simple HTML (e.g. `<b>•</b>` in subtitles).
 * We never render upstream HTML: convert block tags/line breaks to whitespace and strip the rest.
 */
export function stripHtml(input: string | null | undefined): string {
  if (!input) return ''
  const withBreaks = input
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/\s*(p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
  return decodeEntities(withBreaks)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function toPlainLine(input: string | null | undefined): string {
  return stripHtml(input).replace(/\s+/g, ' ').trim()
}

export function splitSpecs(input: string | null | undefined): string[] {
  return stripHtml(input)
    .split(/\n|•|\||·/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

/**
 * Removes decorative pictographs/emoji and dingbats from upstream listing copy
 * so excerpts stay clean text (no ✅/🚗/❗ clutter).
 */
export function stripDecorativeSymbols(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\p{So}\p{Cf}]/gu, ' ')
    .replace(/\uFE0F|\u20E3/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Collapses whitespace and trims text to a word boundary near `maxLength`,
 * appending an ellipsis when shortened.
 */
export function toExcerpt(input: string | null | undefined, maxLength = 220): string | null {
  const normalized = stripDecorativeSymbols((input ?? '').replace(/\s+/g, ' ').trim())
  if (!normalized) return null
  if (normalized.length <= maxLength) return normalized
  const slice = normalized.slice(0, maxLength)
  const lastSpace = slice.lastIndexOf(' ')
  const boundary = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice
  return `${boundary.replace(/[\s,.;:!?-]+$/u, '')}…`
}

export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
