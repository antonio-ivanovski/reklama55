import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import type { Locale } from '#/lib/domain'
import { toPlainLine } from '#/lib/text'

const MAX_ID = 1_000_000_000
const MAX_PRICE_VALUE = 1_000_000_000

export const AGENT_DELEGATION_MIN_QUESTION_CHARS = 2
export const AGENT_DELEGATION_MAX_QUESTION_CHARS = 500
export const AGENT_DELEGATION_MAX_ANSWER_CHARS = 600
export const AGENT_DELEGATION_MAX_TITLE_CHARS = 100
export const AGENT_DELEGATION_MAX_PRICE_CHARS = 32
export const AGENT_DELEGATION_MAX_LOCATION_CHARS = 40
export const AGENT_DELEGATION_MAX_CATEGORY_CHARS = 40
export const AGENT_DELEGATION_MAX_LISTINGS = 4
export const AGENT_DELEGATION_MAX_PRICE_CONTEXTS = 2
export const AGENT_DELEGATION_OUTPUT_MAX_CHARS = 1_500

export const agentDelegationInputSchema = z.object({
  question: z
    .string()
    .trim()
    .min(AGENT_DELEGATION_MIN_QUESTION_CHARS)
    .max(AGENT_DELEGATION_MAX_QUESTION_CHARS)
    .describe('Shopping question in Macedonian or English, 2-500 characters.'),
  locale: z.enum(['mk', 'en']).default('mk').describe('Answer locale.'),
})

export type AgentDelegationInput = z.infer<typeof agentDelegationInputSchema>

export const agentDelegationListingSchema = z.object({
  id: z.number().int().positive().max(MAX_ID),
  url: z
    .string()
    .regex(/^\/(?:mk|en)\/ad\/[1-9]\d{0,9}$/)
    .max(24)
    .describe('Local app listing URL.'),
  title: z.string().min(1).max(AGENT_DELEGATION_MAX_TITLE_CHARS),
  price: z.string().min(1).max(AGENT_DELEGATION_MAX_PRICE_CHARS),
  location: z.string().min(1).max(AGENT_DELEGATION_MAX_LOCATION_CHARS).optional(),
  category: z.string().min(1).max(AGENT_DELEGATION_MAX_CATEGORY_CHARS).optional(),
})

const boundedPriceStat = z.number().min(0).max(MAX_PRICE_VALUE)
const priceContextFields = {
  position: z.enum(['below', 'around', 'above']),
  reliability: z.enum(['ok', 'suspicious-low', 'suspicious-high']),
  basis: z.enum(['cohort', 'model-regression']),
  sampleSize: z.number().int().positive().max(1_000_000),
  median: boundedPriceStat,
  min: boundedPriceStat,
  max: boundedPriceStat,
  typicalLow: boundedPriceStat,
  typicalHigh: boundedPriceStat,
}
const hasConsistentPriceBounds = (context: {
  min: number
  median: number
  max: number
  typicalLow: number
  typicalHigh: number
}): boolean =>
  context.min <= context.median &&
  context.median <= context.max &&
  context.typicalLow <= context.median &&
  context.median <= context.typicalHigh

export const agentDelegationPriceContextSchema = z
  .object({
    id: z.number().int().positive().max(MAX_ID),
    ...priceContextFields,
  })
  .refine(hasConsistentPriceBounds, { message: 'Price context bounds are inconsistent.' })

export const agentDelegationSuccessSchema = z.object({
  answer: z.string().min(1).max(AGENT_DELEGATION_MAX_ANSWER_CHARS),
  listings: z.array(agentDelegationListingSchema).max(AGENT_DELEGATION_MAX_LISTINGS),
  priceContexts: z
    .array(agentDelegationPriceContextSchema)
    .max(AGENT_DELEGATION_MAX_PRICE_CONTEXTS),
})

export const AGENT_DELEGATION_ERROR_CODES = [
  'INVALID_INPUT',
  'AGENT_NOT_CONFIGURED',
  'AGENT_UNAVAILABLE',
  'AGENT_EMPTY_OUTPUT',
] as const

export type AgentDelegationErrorCode = (typeof AGENT_DELEGATION_ERROR_CODES)[number]

export const agentDelegationErrorSchema = z.object({
  error: z.string().min(1).max(160),
  code: z.enum(AGENT_DELEGATION_ERROR_CODES),
  retryable: z.boolean(),
})

export const agentDelegationResultSchema = z.union([
  agentDelegationSuccessSchema,
  agentDelegationErrorSchema,
])

export type AgentDelegationListing = z.infer<typeof agentDelegationListingSchema>
export type AgentDelegationPriceContext = z.infer<typeof agentDelegationPriceContextSchema>
export type AgentDelegationSuccess = z.infer<typeof agentDelegationSuccessSchema>
export type AgentDelegationFailure = z.infer<typeof agentDelegationErrorSchema>
export type AgentDelegationResult = AgentDelegationSuccess | AgentDelegationFailure

const AGENT_DELEGATION_ERROR_MESSAGES: Readonly<Record<AgentDelegationErrorCode, string>> = {
  INVALID_INPUT: 'Question must be 2-500 characters and locale must be mk or en.',
  AGENT_NOT_CONFIGURED: 'The shopping assistant is not configured.',
  AGENT_UNAVAILABLE: 'The shopping assistant is temporarily unavailable. Try again shortly.',
  AGENT_EMPTY_OUTPUT: 'The shopping assistant returned an empty answer. Try again shortly.',
}

const AGENT_DELEGATION_ERROR_RETRYABLE: Readonly<Record<AgentDelegationErrorCode, boolean>> = {
  INVALID_INPUT: false,
  AGENT_NOT_CONFIGURED: true,
  AGENT_UNAVAILABLE: true,
  AGENT_EMPTY_OUTPUT: true,
}

export function createAgentDelegationError(code: AgentDelegationErrorCode): AgentDelegationFailure {
  return {
    error: AGENT_DELEGATION_ERROR_MESSAGES[code],
    code,
    retryable: AGENT_DELEGATION_ERROR_RETRYABLE[code],
  }
}

export function isAgentDelegationFailure(
  result: AgentDelegationResult,
): result is AgentDelegationFailure {
  return 'error' in result
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cleanDelegationText(value: string | null | undefined, maxChars: number): string {
  const plain = redactAgentContactDetails(toPlainLine(value ?? ''))
    .replace(/\s+/g, ' ')
    .trim()
  if (!plain) return ''
  if (plain.length <= maxChars) return plain
  if (maxChars <= 1) return '…'
  return `${plain.slice(0, maxChars - 1).trimEnd()}…`
}

const rawListingSchema = z.object({
  id: z.number().int().positive().max(MAX_ID),
  title: z.string(),
  priceText: z.string(),
  location: z.string().nullable().optional(),
  category: z.string().nullable().optional(),
})

const rawListingItemsSchema = z.object({
  items: z.array(z.unknown()),
})

const rawAdResultSchema = z.object({
  ad: z.unknown(),
})

const rawPriceContextResultSchema = z.object({
  adId: z.number().int().positive().max(MAX_ID),
  context: z.unknown(),
})

const rawPriceContextSchema = z
  .object({
    currency: z.literal('EUR'),
    ...priceContextFields,
  })
  .refine(hasConsistentPriceBounds, { message: 'Price context bounds are inconsistent.' })

function unwrapToolOutput(output: unknown): unknown {
  if (isRecord(output) && output.type === 'json' && 'value' in output) return output.value
  return output
}

export interface AgentDelegationEvidence {
  listings: AgentDelegationListing[]
  priceContexts: AgentDelegationPriceContext[]
}

/**
 * Projects bounded, contact-redacted evidence strictly from executed read-tool
 * results. Malformed results are ignored; listings and price contexts keep
 * first-encounter order, deduplicate by id and stop at their caps.
 */
const MAX_LISTING_CANDIDATES = 24
const MAX_PRICE_CONTEXT_CANDIDATES = 8

function collectAgentDelegationEvidence(
  toolResults: readonly unknown[],
  locale: Locale,
  maxListings: number,
  maxPriceContexts: number,
): AgentDelegationEvidence {
  const listings: AgentDelegationListing[] = []
  const priceContexts: AgentDelegationPriceContext[] = []
  const seenListingIds = new Set<number>()
  const seenContextIds = new Set<number>()

  const addListing = (value: unknown) => {
    if (listings.length >= maxListings) return
    const parsed = rawListingSchema.safeParse(value)
    if (!parsed.success) return
    const raw = parsed.data
    if (seenListingIds.has(raw.id)) return
    const title = cleanDelegationText(raw.title, AGENT_DELEGATION_MAX_TITLE_CHARS)
    const price = cleanDelegationText(raw.priceText, AGENT_DELEGATION_MAX_PRICE_CHARS)
    if (!title || !price) return
    const location = cleanDelegationText(raw.location, AGENT_DELEGATION_MAX_LOCATION_CHARS)
    const category = cleanDelegationText(raw.category, AGENT_DELEGATION_MAX_CATEGORY_CHARS)
    listings.push({
      id: raw.id,
      url: `/${locale}/ad/${raw.id}`,
      title,
      price,
      ...(location ? { location } : {}),
      ...(category ? { category } : {}),
    })
    seenListingIds.add(raw.id)
  }

  const addPriceContext = (adId: number, rawContext: unknown) => {
    if (priceContexts.length >= maxPriceContexts) return
    if (seenContextIds.has(adId)) return
    const parsed = rawPriceContextSchema.safeParse(rawContext)
    if (!parsed.success) return
    const context = parsed.data
    priceContexts.push({
      id: adId,
      position: context.position,
      reliability: context.reliability,
      basis: context.basis,
      sampleSize: context.sampleSize,
      median: context.median,
      min: context.min,
      max: context.max,
      typicalLow: context.typicalLow,
      typicalHigh: context.typicalHigh,
    })
    seenContextIds.add(adId)
  }

  if (!Array.isArray(toolResults)) return { listings, priceContexts }

  for (const entry of toolResults) {
    if (!isRecord(entry) || entry.type === 'tool-error') continue
    const toolName = entry.toolName
    if (typeof toolName !== 'string') continue
    const output = unwrapToolOutput(entry.output)

    if (toolName === 'search_ads' || toolName === 'get_similar_ads') {
      const parsed = rawListingItemsSchema.safeParse(output)
      if (!parsed.success) continue
      for (const item of parsed.data.items) addListing(item)
      continue
    }
    if (toolName === 'get_ad') {
      const parsed = rawAdResultSchema.safeParse(output)
      if (!parsed.success) continue
      addListing(parsed.data.ad)
      continue
    }
    if (toolName === 'get_price_context') {
      const parsed = rawPriceContextResultSchema.safeParse(output)
      if (!parsed.success || parsed.data.context === null || parsed.data.context === undefined) {
        continue
      }
      addPriceContext(parsed.data.adId, parsed.data.context)
    }
  }

  return { listings, priceContexts }
}

/**
 * Projects bounded, contact-redacted evidence strictly from executed read-tool
 * results. Malformed results are ignored; listings and price contexts keep
 * first-encounter order, deduplicate by id and stop at their caps.
 */
export function extractAgentDelegationEvidence(
  toolResults: readonly unknown[],
  locale: Locale = 'mk',
): AgentDelegationEvidence {
  return collectAgentDelegationEvidence(
    toolResults,
    locale,
    AGENT_DELEGATION_MAX_LISTINGS,
    AGENT_DELEGATION_MAX_PRICE_CONTEXTS,
  )
}

/**
 * Prefers evidence explicitly cited by numeric id in the answer, then fills
 * remaining slots in encounter order so the structured evidence matches the
 * prose without ever inventing listings.
 */
function prioritizeCitedEvidence(
  evidence: AgentDelegationEvidence,
  answer: string,
): AgentDelegationEvidence {
  const candidates = new Map(evidence.listings.map((listing) => [listing.id, listing]))
  const citedIds: number[] = []
  for (const match of answer.matchAll(/(?<!\d)(\d{4,10})(?!\d)/g)) {
    const id = Number(match[1])
    if (!candidates.has(id) || citedIds.includes(id)) continue
    citedIds.push(id)
  }
  if (citedIds.length === 0) return evidence
  const cited = citedIds.flatMap((id) => {
    const listing = candidates.get(id)
    return listing ? [listing] : []
  })
  const citedSet = new Set(citedIds)
  const listings = [
    ...cited,
    ...evidence.listings.filter((listing) => !citedSet.has(listing.id)),
  ].slice(0, AGENT_DELEGATION_MAX_LISTINGS)
  const selected = new Map(listings.map((listing, index) => [listing.id, index]))
  const priceContexts = evidence.priceContexts
    .toSorted((a, b) => {
      const aIndex = selected.get(a.id)
      const bIndex = selected.get(b.id)
      if (aIndex === undefined && bIndex === undefined) return 0
      if (aIndex === undefined) return 1
      if (bIndex === undefined) return -1
      return aIndex - bIndex
    })
    .slice(0, AGENT_DELEGATION_MAX_PRICE_CONTEXTS)
  return { listings, priceContexts }
}

export function sanitizeAgentDelegationAnswer(answer: string | null | undefined): string {
  return cleanDelegationText(answer, AGENT_DELEGATION_MAX_ANSWER_CHARS)
}

function clipTextTo(text: string, maxChars: number): string {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  if (maxChars === 1) return '…'
  return `${text.slice(0, maxChars - 1).trimEnd()}…`
}

function serializedLength(result: AgentDelegationSuccess): number {
  return JSON.stringify(result).length
}

function cloneSuccess(result: AgentDelegationSuccess): AgentDelegationSuccess {
  return {
    answer: result.answer,
    listings: result.listings.map((listing) => ({ ...listing })),
    priceContexts: result.priceContexts.map((context) => ({ ...context })),
  }
}

function tryFitAnswer(result: AgentDelegationSuccess, source: string): boolean {
  const answer = clipTextTo(source, AGENT_DELEGATION_MAX_ANSWER_CHARS)
  let low = 1
  let high = answer.length
  let best = ''
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    result.answer = clipTextTo(answer, mid)
    if (serializedLength(result) <= AGENT_DELEGATION_OUTPUT_MAX_CHARS) {
      best = result.answer
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  if (best) {
    result.answer = best
    return true
  }
  result.answer = clipTextTo(answer, 1)
  return serializedLength(result) <= AGENT_DELEGATION_OUTPUT_MAX_CHARS
}

function finishIfFits(result: AgentDelegationSuccess, answer: string): boolean {
  result.answer = clipTextTo(answer, 1)
  if (serializedLength(result) > AGENT_DELEGATION_OUTPUT_MAX_CHARS) return false
  return tryFitAnswer(result, answer)
}

/**
 * Keeps a success payload within the compact JSON character budget by
 * shortening the answer first, then dropping optional fields, price contexts
 * and listings from the end. The returned value always serializes as JSON
 * within the budget.
 */
export function fitAgentDelegationSuccess(input: AgentDelegationSuccess): AgentDelegationSuccess {
  const result = cloneSuccess(input)
  if (serializedLength(result) <= AGENT_DELEGATION_OUTPUT_MAX_CHARS) return result

  const answer = result.answer
  if (tryFitAnswer(result, answer)) return result

  for (let index = result.listings.length - 1; index >= 0; index -= 1) {
    const listing = result.listings[index]
    if (!listing) continue
    if (listing.category !== undefined) {
      delete listing.category
      if (finishIfFits(result, answer)) return result
    }
    if (listing.location !== undefined) {
      delete listing.location
      if (finishIfFits(result, answer)) return result
    }
  }

  while (result.priceContexts.length > 0) {
    result.priceContexts.pop()
    if (finishIfFits(result, answer)) return result
  }

  while (result.listings.length > 0) {
    result.listings.pop()
    if (finishIfFits(result, answer)) return result
  }

  result.answer = clipTextTo(answer, 1)
  return result
}

export interface BuildAgentDelegationResultOptions {
  answer: string | null | undefined
  toolResults?: readonly unknown[]
  locale?: Locale
}

/** Builds the final delegated answer strictly from model text plus executed tool results. */
export function buildAgentDelegationResult(
  options: BuildAgentDelegationResultOptions,
): AgentDelegationResult {
  const answer = sanitizeAgentDelegationAnswer(options.answer)
  if (!answer) return createAgentDelegationError('AGENT_EMPTY_OUTPUT')
  const evidence = prioritizeCitedEvidence(
    collectAgentDelegationEvidence(
      options.toolResults ?? [],
      options.locale ?? 'mk',
      MAX_LISTING_CANDIDATES,
      MAX_PRICE_CONTEXT_CANDIDATES,
    ),
    answer,
  )
  return fitAgentDelegationSuccess({
    answer,
    listings: evidence.listings,
    priceContexts: evidence.priceContexts,
  })
}
