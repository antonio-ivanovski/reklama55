import { phoneToE164 } from './seller-contact'

export type DescriptionSegment =
  | { kind: 'text'; text: string }
  | { kind: 'url'; text: string; href: string }
  | { kind: 'phone'; text: string; href: string }

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/giu

// Horizontal separators people use inside handwritten phone numbers. Newlines
// are intentionally excluded so separate lines never merge into one number.
const PHONE_SEP = String.raw`[ \t\u00A0\u202F().\/-]*`

const PHONE_PATTERN = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}@])(?:`,
    // Macedonian international: +389 / 00389 followed by exactly 8 digits.
    String.raw`\(?(?:\+389|00389)\)?(?:${PHONE_SEP}\d){8}\)?`,
    '|',
    // Macedonian national: 0 followed by a 2-7 area/mobile prefix and 7 digits.
    String.raw`\(?0[2-7](?:${PHONE_SEP}\d){7}\)?`,
    '|',
    // Bare Macedonian country code without a plus.
    String.raw`\(?389(?:${PHONE_SEP}\d){8}\)?`,
    '|',
    // Generic international numbers with a plus (8-15 digits total).
    String.raw`\(?\+[1-9](?:${PHONE_SEP}\d){7,14}\)?`,
    '|',
    // Generic international numbers with a 00 prefix (8-15 digits after 00).
    String.raw`\(?00(?:${PHONE_SEP}\d){8,13}\)?`,
    String.raw`)(?![\p{L}\p{N}@])`,
  ].join(''),
  'gu',
)

/** Keeps parentheses balanced on phone matches that sit inside sentence punctuation. */
function trimPhoneCandidate(raw: string): { startOffset: number; text: string } {
  let start = 0
  let end = raw.length
  while (end > 0) {
    const value = raw.slice(start, end)
    const open = countChar(value, '(')
    const close = countChar(value, ')')
    if (close > open && value.endsWith(')')) {
      end -= 1
      continue
    }
    if (open > close && value.startsWith('(')) {
      start += 1
      continue
    }
    break
  }
  return { startOffset: start, text: raw.slice(start, end) }
}

const TRAILING_URL_PUNCTUATION = /[.,;:!?…»”’'"]/u

function countChar(value: string, char: string): number {
  let count = 0
  for (const current of value) {
    if (current === char) count += 1
  }
  return count
}

function trimTrailingUrlChar(value: string, closing: string, opening: string): string {
  const last = value.at(-1)
  if (last === closing && countChar(value, opening) < countChar(value, closing)) {
    return value.slice(0, -1)
  }
  return value
}

/** Drops sentence punctuation and unmatched closing brackets glued to a URL. */
function trimUrlCandidate(raw: string): string {
  let value = raw
  while (value.length > 0) {
    const last = value.at(-1)
    if (last && TRAILING_URL_PUNCTUATION.test(last)) {
      value = value.slice(0, -1)
      continue
    }
    const withoutBracket =
      last === ')'
        ? trimTrailingUrlChar(value, ')', '(')
        : last === ']'
          ? trimTrailingUrlChar(value, ']', '[')
          : last === '}'
            ? trimTrailingUrlChar(value, '}', '{')
            : value
    if (withoutBracket !== value) {
      value = withoutBracket
      continue
    }
    break
  }
  return value
}

function validHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname) return null
    return raw
  } catch {
    return null
  }
}

interface TextMatch {
  index: number
  end: number
  segment: DescriptionSegment
}

/**
 * Splits sanitized listing description text into plain text, http(s) links and
 * phone numbers. Output is plain data so the UI can render safe anchors without
 * injecting third-party HTML.
 */
export function segmentDescription(input: string): DescriptionSegment[] {
  if (!input) return []

  const matches: TextMatch[] = []
  const urlRanges: Array<{ start: number; end: number }> = []

  for (const match of input.matchAll(URL_PATTERN)) {
    const raw = match[0]
    const index = match.index ?? 0
    const trimmed = trimUrlCandidate(raw)
    const href = validHttpUrl(trimmed)
    if (!href) continue
    matches.push({
      index,
      end: index + trimmed.length,
      segment: { kind: 'url', text: trimmed, href },
    })
    urlRanges.push({ start: index, end: index + trimmed.length })
  }

  for (const match of input.matchAll(PHONE_PATTERN)) {
    const raw = match[0]
    const matchIndex = match.index ?? 0
    const trimmed = trimPhoneCandidate(raw)
    const index = matchIndex + trimmed.startOffset
    const end = index + trimmed.text.length
    if (urlRanges.some((range) => index < range.end && end > range.start)) continue
    const phone = phoneToE164(trimmed.text)
    if (!phone) continue
    matches.push({
      index,
      end,
      segment: { kind: 'phone', text: trimmed.text, href: `tel:${phone}` },
    })
  }

  if (matches.length === 0) return [{ kind: 'text', text: input }]

  matches.sort((a, b) => a.index - b.index)

  const segments: DescriptionSegment[] = []
  let cursor = 0
  for (const match of matches) {
    if (match.index < cursor) continue
    if (match.index > cursor) {
      segments.push({ kind: 'text', text: input.slice(cursor, match.index) })
    }
    segments.push(match.segment)
    cursor = match.end
  }
  if (cursor < input.length) {
    segments.push({ kind: 'text', text: input.slice(cursor) })
  }
  return segments
}
