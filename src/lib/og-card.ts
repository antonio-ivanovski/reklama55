import type { Locale } from './domain'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  extractFilters,
  parseSearchUrl,
  type SearchUrlState,
} from './search-params'

/** Closed set of page-card kinds served at `/og/{locale}/{kind}.png`. */
export const OG_STATIC_KINDS = [
  'home',
  'search',
  'agent',
  'playground',
  'saved',
  'compare',
  'account',
  'post',
  'edit',
  'default',
] as const

export type OgStaticKind = (typeof OG_STATIC_KINDS)[number]
export type OgCardKind = OgStaticKind

type PlainOgCardKind = Exclude<OgCardKind, 'search' | 'compare'>

export type OgCard =
  | { kind: 'search'; state?: SearchUrlState }
  | { kind: 'compare'; ids?: readonly number[] }
  | { kind: 'category'; slug: string }
  | { kind: 'brand'; slug: string }
  | { kind: 'ad'; id: number }
  | { kind: 'seller'; id: number }
  | { kind: PlainOgCardKind }

export const MAX_OG_COMPARE_IDS = 4
export const MAX_OG_SEARCH_FILTERS = 16
export const MAX_OG_CARD_QUERY_LENGTH = 1024
export const MAX_OG_SEARCH_QUERY_LENGTH = 80
export const MAX_OG_PRICE = 1_000_000_000
const MAX_AD_ID = 2_147_483_647
const POSITIVE_INT_PATTERN = /^[1-9][0-9]{0,9}$/
const PRICE_PATTERN = /^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]+)?$/

function stripQueryPrefix(rawQuery: string): string {
  return rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery
}

function parsePositiveInt(value: string): number | null {
  if (!POSITIVE_INT_PATTERN.test(value)) return null
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_AD_ID) return null
  return parsed
}

function parsePriceBound(value: string): number | null {
  if (!PRICE_PATTERN.test(value)) return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_OG_PRICE) return null
  return parsed
}

/** Normalized search state without the presentation-only `view` param. */
export function canonicalOgSearchState(state: SearchUrlState = {}): SearchUrlState {
  return parseSearchUrl({ ...state, view: undefined })
}

/**
 * Serializes the actual search state for the dynamic search card URL in a
 * stable key order. Presentation-only `view` is omitted; `sort` is kept because
 * it changes the visible result preview and criteria shown on the card.
 */
export function buildOgSearchQuery(state: SearchUrlState = {}): string {
  const normalized = canonicalOgSearchState(state)
  const params = new URLSearchParams()
  if (normalized.q) params.set('q', normalized.q)
  if (normalized.cat) params.set('cat', String(normalized.cat))
  if (normalized.city) params.set('city', String(normalized.city))
  if (normalized.priceFrom) params.set('priceFrom', String(normalized.priceFrom))
  if (normalized.priceTo) params.set('priceTo', String(normalized.priceTo))
  if (normalized.sort === 'price_asc') params.set('sort', 'price_asc')
  for (const [key, value] of Object.entries(extractFilters(normalized)).toSorted(([a], [b]) =>
    a.localeCompare(b),
  )) {
    params.set(key, value)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

/**
 * Strictly parses the query part of `/og/{locale}/search.png`. Unknown keys,
 * duplicates, presentation params and malformed/oversized values are rejected
 * so arbitrary strings cannot create unbounded distinct card cache entries.
 */
export function parseOgSearchQuery(rawQuery: string): SearchUrlState | null {
  const query = stripQueryPrefix(rawQuery)
  if (!query) return {}
  if (query.length > MAX_OG_CARD_QUERY_LENGTH) return null

  const params = new URLSearchParams(query)
  const state: SearchUrlState = {}
  const seen = new Set<string>()
  let filterCount = 0

  for (const [key, value] of params) {
    if (seen.has(key)) return null
    seen.add(key)

    if (key === 'q') {
      const trimmed = value.trim()
      if (!trimmed || trimmed !== value || trimmed.length > MAX_OG_SEARCH_QUERY_LENGTH) return null
      state.q = trimmed
      continue
    }
    if (key === 'cat' || key === 'city') {
      const parsed = parsePositiveInt(value)
      if (parsed === null) return null
      state[key] = parsed
      continue
    }
    if (key === 'priceFrom' || key === 'priceTo') {
      const parsed = parsePriceBound(value)
      if (parsed === null) return null
      state[key] = parsed
      continue
    }
    if (key === 'sort') {
      if (value !== 'price_asc') return null
      state.sort = 'price_asc'
      continue
    }
    if (!FILTER_KEY_PATTERN.test(key)) return null
    if (!FILTER_VALUE_PATTERN.test(value)) return null
    filterCount += 1
    if (filterCount > MAX_OG_SEARCH_FILTERS) return null
    state[key as `f${string}`] = value
  }

  return canonicalOgSearchState(state)
}

export function normalizeOgCompareIds(ids: readonly number[] | undefined): number[] {
  const normalized: number[] = []
  const seen = new Set<number>()
  for (const raw of ids ?? []) {
    if (!Number.isSafeInteger(raw) || raw <= 0 || raw > MAX_AD_ID || seen.has(raw)) continue
    seen.add(raw)
    normalized.push(raw)
    if (normalized.length >= MAX_OG_COMPARE_IDS) break
  }
  return normalized
}

/** Strict parser for `/og/{locale}/compare.png?ids=1,2` (at most 4 unique ids). */
export function parseOgCompareQuery(rawQuery: string): number[] | null {
  const query = stripQueryPrefix(rawQuery)
  if (!query) return []
  if (query.length > MAX_OG_CARD_QUERY_LENGTH) return null

  const params = new URLSearchParams(query)
  const entries = Array.from(params)
  if (entries.length !== 1) return null
  const [entry] = entries
  if (!entry || entry[0] !== 'ids') return null
  const rawIds = entry[1].split(',')
  if (rawIds.length === 0 || rawIds.length > MAX_OG_COMPARE_IDS) return null

  const ids: number[] = []
  const seen = new Set<number>()
  for (const raw of rawIds) {
    const id = parsePositiveInt(raw)
    if (id === null || seen.has(id)) return null
    seen.add(id)
    ids.push(id)
  }
  return ids
}

/**
 * Card spec for a real search state. Oversized/unsupported combinations fall
 * back to the base search card URL instead of emitting an unbounded URL.
 */
export function searchCardForState(state: SearchUrlState = {}): OgCard {
  const normalized = canonicalOgSearchState(state)
  const query = buildOgSearchQuery(normalized)
  const filterCount = Object.keys(extractFilters(normalized)).length
  if (filterCount > MAX_OG_SEARCH_FILTERS || query.length > MAX_OG_CARD_QUERY_LENGTH) {
    return { kind: 'search' }
  }
  return { kind: 'search', state: normalized }
}

export function compareCardForIds(ids: readonly number[] | undefined): OgCard {
  const normalized = normalizeOgCompareIds(ids)
  return normalized.length > 0 ? { kind: 'compare', ids: normalized } : { kind: 'compare' }
}

/** Public path (site-relative) for a card, including stateful query params. */
export function ogCardPath(locale: Locale, card: OgCard): string {
  switch (card.kind) {
    case 'category':
      return `/og/${locale}/c/${encodeURIComponent(card.slug)}.png`
    case 'brand':
      return `/og/${locale}/b/${encodeURIComponent(card.slug)}.png`
    case 'ad':
      return `/og/${locale}/ad/${card.id}.png`
    case 'seller':
      return `/og/${locale}/seller/${card.id}.png`
    case 'search':
      return `/og/${locale}/search.png${buildOgSearchQuery(card.state)}`
    case 'compare': {
      const ids = normalizeOgCompareIds(card.ids)
      return `/og/${locale}/compare.png${ids.length > 0 ? `?ids=${ids.join(',')}` : ''}`
    }
    default:
      return `/og/${locale}/${card.kind}.png`
  }
}
