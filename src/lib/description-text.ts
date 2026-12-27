import { mailtoHref, phoneToE164, viberHref, whatsappHref } from './seller-contact'

export type DescriptionChannel = 'viber' | 'whatsapp' | 'mail'

export interface DescriptionContact {
  phone?: string | null
  email?: string | null
}

export type DescriptionSegment =
  | { kind: 'text'; text: string }
  | { kind: 'url'; text: string; href: string }
  | { kind: 'phone'; text: string; href: string }
  | { kind: 'email'; text: string; href: string }
  | { kind: 'channel'; channel: DescriptionChannel; text: string; href: string }

const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/giu
const EMAIL_PATTERN =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}]{2,}/giu

const CHANNEL_PATTERNS: ReadonlyArray<{
  channel: DescriptionChannel
  pattern: RegExp
}> = [
  {
    channel: 'viber',
    pattern: /(?<![\p{L}\p{N}_])(?:viber|вајбер)(?![\p{L}\p{N}_])(?!\s*:\/\/)/giu,
  },
  {
    channel: 'whatsapp',
    pattern: /(?<![\p{L}\p{N}_])(?:(?:whats|wats)[ \t-]?app|ватсап|вотсап)(?![\p{L}\p{N}_])/giu,
  },
  {
    channel: 'mail',
    pattern:
      /(?<![\p{L}\p{N}_])(?:e[ \t-]?mail|mail|ме[ји]л|e[ \t-]?(?:пошта|po[sš]ta))(?![\p{L}\p{N}_])/giu,
  },
]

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

interface TextRange {
  start: number
  end: number
}

interface ContactCandidate {
  index: number
  end: number
  value: string
}

interface ChannelMention {
  index: number
  end: number
  channel: DescriptionChannel
  text: string
}

interface TextMatch {
  index: number
  end: number
  segment: DescriptionSegment
}

// How far a channel word can be from a contact number/address and still use it
// instead of the listing's own seller contact fallback.
const MAX_CONTACT_PROXIMITY = 48
const PARAGRAPH_BREAK = /\n[^\S\n]*\n/u
// Adjacent channel words grouped like "Viber/WhatsApp" share one contact.
const CHANNEL_CONNECTOR =
  /^(?:[\s,;/\\&+|·•\-–—()]|(?<![\p{L}\p{N}])(?:и|или|and|or|i|ili)(?![\p{L}\p{N}]))*$/iu

function overlapsAny(ranges: ReadonlyArray<TextRange>, start: number, end: number): boolean {
  return ranges.some((range) => start < range.end && end > range.start)
}

function channelHref(
  channel: DescriptionChannel,
  phoneOrEmail: string | null | undefined,
): string | null {
  if (channel === 'viber') return viberHref(phoneOrEmail)
  if (channel === 'whatsapp') return whatsappHref(phoneOrEmail)
  return mailtoHref(phoneOrEmail)
}

function isConnectorGap(value: string): boolean {
  return CHANNEL_CONNECTOR.test(value)
}

/** True when two channel words belong to the same compact "Viber/WhatsApp" group. */
function channelsShareGroup(
  input: string,
  left: ChannelMention,
  right: ChannelMention,
  mentions: ReadonlyArray<ChannelMention>,
): boolean {
  const start = Math.min(left.index, right.index)
  const end = Math.max(left.end, right.end)
  const chain = mentions
    .filter((mention) => mention.index >= start && mention.end <= end)
    .toSorted((a, b) => a.index - b.index)
  if (!chain.includes(left) || !chain.includes(right)) return false
  for (let index = 0; index < chain.length - 1; index += 1) {
    const current = chain[index]
    const next = chain[index + 1]
    if (!current || !next) return false
    if (!isConnectorGap(input.slice(current.end, next.index))) return false
  }
  return true
}

function significantGapLength(value: string): number {
  let count = 0
  for (const char of value) {
    if (/[\p{L}\p{N}]/u.test(char)) count += 1
  }
  return count
}

/**
 * A contact belongs to the channel mention closest to it in meaningful
 * characters (spaces, punctuation and line breaks do not outweigh words).
 * Prefer a label before the contact when distances tie, and only allow
 * connector-joined channel groups (like "Viber/WhatsApp 070...") to share it.
 * This keeps a number attached to Viber from being stolen by a later bare
 * WhatsApp on the next line.
 */
function mentionCanUseCandidate(
  input: string,
  mention: ChannelMention,
  candidate: ContactCandidate,
  mentions: ReadonlyArray<ChannelMention>,
): boolean {
  let owner: ChannelMention | null = null
  let ownerScore = Number.POSITIVE_INFINITY
  for (const other of mentions) {
    let gapText: string
    let afterCandidate: boolean
    if (candidate.end <= other.index) {
      gapText = input.slice(candidate.end, other.index)
      afterCandidate = true
    } else if (other.end <= candidate.index) {
      gapText = input.slice(other.end, candidate.index)
      afterCandidate = false
    } else {
      continue
    }
    const score = significantGapLength(gapText) * 10 + (afterCandidate ? 1 : 0)
    if (score < ownerScore) {
      owner = other
      ownerScore = score
    }
  }
  if (!owner) return false
  if (owner === mention) return true
  return channelsShareGroup(input, owner, mention, mentions)
}

function findNearbyCandidate(
  input: string,
  mention: ChannelMention,
  candidates: ReadonlyArray<ContactCandidate>,
  mentions: ReadonlyArray<ChannelMention>,
): ContactCandidate | null {
  let best: ContactCandidate | null = null
  let bestScore = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    if (candidate.end <= mention.index) {
      const gapText = input.slice(candidate.end, mention.index)
      if (gapText.length > MAX_CONTACT_PROXIMITY || PARAGRAPH_BREAK.test(gapText)) continue
      if (!mentionCanUseCandidate(input, mention, candidate, mentions)) continue
      const score = gapText.length * 2 + 1
      if (score < bestScore) {
        best = candidate
        bestScore = score
      }
    } else if (candidate.index >= mention.end) {
      const gapText = input.slice(mention.end, candidate.index)
      if (gapText.length > MAX_CONTACT_PROXIMITY || PARAGRAPH_BREAK.test(gapText)) continue
      if (!mentionCanUseCandidate(input, mention, candidate, mentions)) continue
      const score = gapText.length * 2
      if (score < bestScore) {
        best = candidate
        bestScore = score
      }
    }
  }
  return best
}

/**
 * Splits sanitized listing description text into plain text, http(s) links,
 * phone numbers, email addresses and Viber/WhatsApp/mail channel mentions.
 * Nearby numbers/emails override the supplied listing phone/email fallback.
 * Output is plain data so the UI can render safe anchors without injecting
 * third-party HTML.
 */
export function segmentDescription(
  input: string,
  contact?: DescriptionContact,
): DescriptionSegment[] {
  if (!input) return []

  const matches: TextMatch[] = []
  const urlRanges: TextRange[] = []
  const emailRanges: TextRange[] = []
  const phoneRanges: TextRange[] = []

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

  const emailCandidates: ContactCandidate[] = []
  for (const match of input.matchAll(EMAIL_PATTERN)) {
    const raw = match[0]
    const index = match.index ?? 0
    const end = index + raw.length
    if (overlapsAny(urlRanges, index, end)) continue
    const href = mailtoHref(raw)
    if (!href) continue
    matches.push({
      index,
      end,
      segment: { kind: 'email', text: raw, href },
    })
    emailRanges.push({ start: index, end })
    emailCandidates.push({ index, end, value: raw })
  }

  const phoneCandidates: ContactCandidate[] = []
  for (const match of input.matchAll(PHONE_PATTERN)) {
    const raw = match[0]
    const matchIndex = match.index ?? 0
    const trimmed = trimPhoneCandidate(raw)
    const index = matchIndex + trimmed.startOffset
    const end = index + trimmed.text.length
    if (overlapsAny(urlRanges, index, end) || overlapsAny(emailRanges, index, end)) continue
    const phone = phoneToE164(trimmed.text)
    if (!phone) continue
    matches.push({
      index,
      end,
      segment: { kind: 'phone', text: trimmed.text, href: `tel:${phone}` },
    })
    phoneRanges.push({ start: index, end })
    phoneCandidates.push({ index, end, value: phone })
  }

  const channelMentions: ChannelMention[] = []
  for (const { channel, pattern } of CHANNEL_PATTERNS) {
    for (const match of input.matchAll(pattern)) {
      const raw = match[0]
      const index = match.index ?? 0
      const end = index + raw.length
      if (
        overlapsAny(urlRanges, index, end) ||
        overlapsAny(emailRanges, index, end) ||
        overlapsAny(phoneRanges, index, end) ||
        channelMentions.some((existing) => index < existing.end && end > existing.index)
      ) {
        continue
      }
      channelMentions.push({ index, end, channel, text: raw })
    }
  }
  channelMentions.sort((a, b) => a.index - b.index)
  // Keep the list in display order for stable nearby-channel grouping.

  for (const mention of channelMentions) {
    const candidates = mention.channel === 'mail' ? emailCandidates : phoneCandidates
    const nearby = findNearbyCandidate(input, mention, candidates, channelMentions)
    const fallback = mention.channel === 'mail' ? contact?.email : contact?.phone
    const value = nearby?.value ?? fallback
    const href = channelHref(mention.channel, value)
    if (!href) continue
    matches.push({
      index: mention.index,
      end: mention.end,
      segment: {
        kind: 'channel',
        channel: mention.channel,
        text: mention.text,
        href,
      },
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
