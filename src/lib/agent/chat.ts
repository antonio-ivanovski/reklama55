import { z } from 'zod'

import { EUR_TO_MKD } from '#/lib/currency'
import type { Price } from '#/lib/domain'

export const AGENT_CHAT_API = '/api/agent/chat'
export const AGENT_MAX_MESSAGES = 30
export const AGENT_MAX_SEARCH_ITEMS = 8
export const AGENT_MAX_SIMILAR_ITEMS = 6
export const AGENT_MAX_COMPARE_IDS = 4
export const AGENT_CHAT_STORAGE_KEY = 'agent-chat:v1'
/** Maximum UTF-8 request body size accepted by `/api/agent/chat`. */
export const AGENT_CHAT_REQUEST_MAX_BYTES = 96_000
/** Maximum consecutive automatic HTTP continuations after one user message. */
export const AGENT_MAX_AUTO_CONTINUATIONS = 6

const MAX_ID = 1_000_000_000

export interface AgentSearchContext {
  q?: string
  cat?: number
  city?: number
  priceFrom?: number
  priceTo?: number
}

export interface AgentRequestContext {
  adId?: number
  search?: AgentSearchContext
}

export const agentSearchContextSchema = z.object({
  q: z.string().trim().max(80).optional(),
  cat: z.number().int().positive().max(MAX_ID).optional(),
  city: z.number().int().positive().max(MAX_ID).optional(),
  priceFrom: z.number().min(0).max(MAX_ID).optional(),
  priceTo: z.number().min(0).max(MAX_ID).optional(),
})

export const agentRequestContextSchema = z.object({
  adId: z.number().int().positive().max(MAX_ID).optional(),
  search: agentSearchContextSchema.optional(),
})

export const agentChatBodySchema = z.object({
  conversationId: z
    .string()
    .regex(/^[a-zA-Z0-9-]{8,64}$/)
    .describe('Stable conversation id used for provider session routing.'),
  locale: z.enum(['mk', 'en']),
  context: agentRequestContextSchema.optional(),
  messages: z.array(z.unknown()).min(1).max(80),
})

export const agentFiltersSchema = z.record(z.string(), z.union([z.string(), z.number()]))

const optionalPrice = z.number().min(0).max(MAX_ID)

function redactLinkMatch(match: string): string {
  const trimmed = match.replace(/[.,;:!?)\]}]+$/u, '')
  return `[link removed]${match.slice(trimmed.length)}`
}

const EMAIL_PATTERN = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g
const SCHEME_OR_WWW_URL_PATTERN = /https?:\/\/[^\s]+|www\.[^\s]+/gi
// Bare domains without a protocol (example.mk, instagram.com/foo). Require a
// letter-only TLD and reject numeric decimals, prices and common file names.
const BARE_DOMAIN_PATTERN =
  /(?<![\p{L}\p{N}_@-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?!(?:jpe?g|png|gif|webp|bmp|svg|pdf|docx?|xlsx?|pptx?|zip|rar|7z|mp[34]|mov|avi|mkv|wav|flac|webm)(?![a-z0-9]))(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})(?::\d{2,5})?(?:\/[^\s]*)?(?![a-z0-9-])/giu
const SOCIAL_HANDLE_PATTERN =
  /(?<![\p{L}\p{N}._%+-])@[a-zA-Z0-9_](?:[a-zA-Z0-9_.]{0,29}[a-zA-Z0-9_])?/gu
const LABELED_SOCIAL_HANDLE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:instagram|insta|facebook|tiktok|telegram|viber|whatsapp|twitter)\s*[:=]\s*@?[a-z0-9_](?:[a-z0-9_.-]{0,30}[a-z0-9_])?/giu
const PHONE_PATTERN =
  /(?<!\d)(?:\+?389[\s\-/.]?\d{2,3}[\s\-/.]?\d{3}[\s\-/.]?\d{3}|0(?:7\d|[2-4]\d?)[\s\-/.]?\d{3}[\s\-/.]?\d{3,4})(?!\d)/g

/**
 * Removes emails, URLs, bare domains, social handles and phone-like numbers
 * from listing text before it is passed to the model. Seller contact details
 * stay on the listing page.
 */
export function redactAgentContactDetails(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(EMAIL_PATTERN, '[contact removed]')
    .replace(SCHEME_OR_WWW_URL_PATTERN, redactLinkMatch)
    .replace(BARE_DOMAIN_PATTERN, redactLinkMatch)
    .replace(LABELED_SOCIAL_HANDLE_PATTERN, '[contact removed]')
    .replace(SOCIAL_HANDLE_PATTERN, '[contact removed]')
    .replace(PHONE_PATTERN, '[contact removed]')
    .replace(/\[contact removed\](?:\s*\[contact removed\])+/g, '[contact removed]')
}

/** Returns false only when a fixed EUR/MKD price clearly violates explicit EUR bounds. */
export function isAgentPriceWithinBounds(
  price: Price,
  priceFrom?: number,
  priceTo?: number,
): boolean {
  if (price.kind !== 'fixed' || price.amount === null) return true
  const eurAmount =
    price.currency === 'EUR'
      ? price.amount
      : price.currency === 'MKD'
        ? price.amount / EUR_TO_MKD
        : null
  if (eurAmount === null || !Number.isFinite(eurAmount)) return true
  if (priceFrom !== undefined && eurAmount < priceFrom) return false
  if (priceTo !== undefined && eurAmount > priceTo) return false
  return true
}

export const agentSearchAdsInputSchema = z.object({
  query: z
    .string()
    .trim()
    .max(80)
    .describe('Plain keyword text only; put category, city and numeric EUR budget in their fields.')
    .optional(),
  categoryId: z
    .number()
    .int()
    .positive()
    .max(MAX_ID)
    .describe(
      'Category id from list_categories or prior results. Conflicts with category are rejected.',
    )
    .optional(),
  category: z
    .string()
    .trim()
    .max(80)
    .describe(
      'Category name in Macedonian or English (or curated slug), resolved against the taxonomy. Call list_categories only if ambiguous or not found.',
    )
    .optional(),
  cityId: z
    .number()
    .int()
    .positive()
    .max(MAX_ID)
    .describe('City id from list_cities or prior results. Conflicts with city are rejected.')
    .optional(),
  city: z
    .string()
    .trim()
    .max(80)
    .describe(
      'City name in Macedonian or Latin/English, resolved against the taxonomy. Call list_cities only if ambiguous or not found.',
    )
    .optional(),
  priceFrom: optionalPrice.describe('Minimum price in whole euros.').optional(),
  priceTo: optionalPrice.describe('Maximum price in whole euros.').optional(),
  sort: z
    .enum(['newest', 'price_asc'])
    .describe(
      'Default is newest. Use price_asc only when the user asks for cheapest or lowest price first.',
    )
    .optional(),
  page: z.number().int().min(1).max(500).describe('Result page, starting at 1.').optional(),
  cursor: z
    .string()
    .trim()
    .max(64)
    .describe(
      'Continuation cursor from a previous search_ads nextCursor. Reuse with identical criteria; supersedes page.',
    )
    .optional(),
  filters: agentFiltersSchema
    .describe('Property filter values keyed by keys from get_filter_options.')
    .optional(),
})

export const agentApplySearchInputSchema = agentSearchAdsInputSchema.omit({
  page: true,
  cursor: true,
  category: true,
  city: true,
})

export const agentAdIdInputSchema = z.object({
  adId: z.number().int().positive().max(MAX_ID).describe('Listing id from prior tool results.'),
})

export const agentCompareAdsInputSchema = z.object({
  adIds: z
    .array(z.number().int().positive().max(MAX_ID))
    .min(1)
    .max(AGENT_MAX_COMPARE_IDS)
    .describe('Listing ids to compare, in display order (1-4).'),
})

export const agentGetFilterOptionsInputSchema = z.object({
  categoryId: z.number().int().positive().max(MAX_ID).describe('Category id from list_categories.'),
  controlKey: z
    .string()
    .trim()
    .max(40)
    .describe('Filter key or label from the controls list; omit to list controls first.')
    .optional(),
  parentValue: z
    .string()
    .trim()
    .max(80)
    .describe('Parent option value for dependent controls (brand before model).')
    .optional(),
  optionQuery: z
    .string()
    .trim()
    .max(60)
    .describe('Optional text to match filter option labels.')
    .optional(),
  page: z.number().int().min(1).max(500).describe('Options page, starting at 1.').optional(),
})

export const agentListCategoriesInputSchema = z.object({
  parentId: z
    .number()
    .int()
    .positive()
    .max(MAX_ID)
    .describe('Return direct children of this category id.')
    .optional(),
  query: z.string().trim().max(80).describe('Search taxonomy category titles.').optional(),
})

export const agentListCitiesInputSchema = z.object({
  query: z.string().trim().max(80).describe('Search city names; omit for main cities.').optional(),
})

export const agentSimilarAdsInputSchema = z.object({
  adId: z.number().int().positive().max(MAX_ID).describe('Listing id to find similar ads for.'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(AGENT_MAX_SIMILAR_ITEMS)
    .describe('Maximum items (1-6).')
    .optional(),
})

export const agentGetPriceContextInputSchema = z.object({
  adId: z.number().int().positive().max(MAX_ID).describe('Listing id to evaluate.'),
})

export interface AgentListing {
  id: number
  title: string
  price: Price
  priceText: string
  location: string
  category: string
  specs: string[]
  imageUrl: string | null
  url: string
}

export interface AgentAdResult {
  ad: AgentListing
  description: string
  sellerName: string | null
  postedAt: string | null
}

export interface AgentSearchApplied {
  query?: string
  categoryId?: number
  category?: string
  cityId?: number
  city?: string
  priceFrom?: number
  priceTo?: number
  sort: 'newest' | 'price_asc'
  filters?: string[]
}

export interface AgentSearchResult {
  total: number
  page: number
  totalPages: number
  items: AgentListing[]
  returnedCount: number
  nextCursor?: string
  applied: AgentSearchApplied
  suggestions?: string[]
  url: string
}

export interface AgentSimilarResult {
  items: AgentListing[]
}

export interface AgentPriceContextResult {
  adId: number
  context: {
    sampleSize: number
    min: number
    median: number
    max: number
    currency: 'EUR'
    adPrice: number
    position: 'below' | 'around' | 'above'
    comparable: {
      category: string
      brand?: string
      model?: string
      year?: number
      level: string
    }
  } | null
}

export interface AgentFilterControlInfo {
  key?: string
  fromKey?: string
  toKey?: string
  label: string
  kind: string
  optionsCount?: number
  dependsOn?: string
  unit?: string
  presets?: string[]
}

export interface AgentFilterOptionInfo {
  value: string
  label: string
}

export interface AgentFilterOptionsResult {
  categoryId: number
  categoryLabel: string
  controls?: AgentFilterControlInfo[]
  totalControls?: number
  truncated?: boolean
  control?: AgentFilterControlInfo & {
    options?: AgentFilterOptionInfo[]
    page?: number
    totalPages?: number
    totalOptions?: number
  }
}

export interface AgentCategoryItem {
  id: number
  title: string
  path: string
  level: number
  hasChildren: boolean
}

export interface AgentCategoriesResult {
  items: AgentCategoryItem[]
  total: number
  truncated: boolean
}

export interface AgentCityItem {
  id: number
  name: string
}

export interface AgentCitiesResult {
  items: AgentCityItem[]
  total: number
  truncated: boolean
}

export interface AgentApplySearchResult {
  applied: true
  url: string
}

export interface AgentOpenAdResult {
  opened: true
  url: string
}

export interface AgentToggleSavedResult {
  adId: number
  saved: boolean
}

export interface AgentCompareResult {
  adIds: number[]
  url: string
}

export const AGENT_SERVER_TOOL_NAMES = [
  'search_ads',
  'get_ad',
  'get_filter_options',
  'list_categories',
  'list_cities',
  'get_price_context',
  'get_similar_ads',
] as const

export const AGENT_CLIENT_TOOL_NAMES = [
  'apply_search',
  'open_ad',
  'toggle_saved_ad',
  'compare_ads',
] as const

export type AgentClientToolName = (typeof AGENT_CLIENT_TOOL_NAMES)[number]

export function isAgentClientToolName(name: string): name is AgentClientToolName {
  return (AGENT_CLIENT_TOOL_NAMES as readonly string[]).includes(name)
}
