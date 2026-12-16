import type { Price } from '#/lib/domain'
import { FILTER_KEY_PATTERN, type SearchUrlState } from '#/lib/search-params'

import { isAgentPriceWithinBounds } from './chat'

export const SEARCH_WINDOW_SOURCE_PAGE_SIZE = 45
export const SEARCH_WINDOW_MAX_ITEMS = 8
export const SEARCH_WINDOW_MIN_PAGE = 1
export const SEARCH_WINDOW_MAX_PAGE = 500
export const SEARCH_CURSOR_VERSION = 1
const MAX_AGENT_PRICE_EUR = 1_000_000_000
const MAX_CURSOR_OFFSET = 9999
const CURSOR_INT_PATTERN = /^(?:0|[1-9]\d{0,5})$/

export interface SearchWindowItem {
  id: number
  price: Price
}
export interface AgentPriceBounds {
  priceFrom?: number
  priceTo?: number
}
export type SearchWindowCriteria = Omit<SearchUrlState, 'page' | 'view'>
export interface SearchWindowSelectionInput<T extends SearchWindowItem> {
  items: readonly T[]
  page: number
  total: number
  totalPages: number
  bounds?: AgentPriceBounds
  offset?: number
  limit?: number
}
export interface SearchWindowSelection<T extends SearchWindowItem> {
  items: T[]
  sourcePage: number
  sourceTotal: number
  sourceTotalPages: number
  sourceItemCount: number
  eligibleCount: number
  offset: number
  limit: number
}
export type SearchCursorIssue =
  | 'malformed'
  | 'unsupported-version'
  | 'out-of-range'
  | 'criteria-mismatch'
export type SearchCursorDecodeResult =
  | { ok: true; page: number; offset: number }
  | { ok: false; reason: SearchCursorIssue }

const nonNegativeInt = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
const inRange = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max
const validCursorPosition = (page: number, offset: number): boolean =>
  inRange(page, SEARCH_WINDOW_MIN_PAGE, SEARCH_WINDOW_MAX_PAGE) &&
  inRange(offset, 0, MAX_CURSOR_OFFSET)
const failCursor = (reason: SearchCursorIssue): SearchCursorDecodeResult => ({ ok: false, reason })
const normalizePriceBound = (value?: number | null): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(Math.round(value), MAX_AGENT_PRICE_EUR) || undefined
    : undefined

export function normalizeAgentPriceBounds(from?: number | null, to?: number | null) {
  from = normalizePriceBound(from)
  to = normalizePriceBound(to)
  if (from !== undefined && to !== undefined && from > to) {
    const swap = from
    from = to
    to = swap
  }
  const bounds: AgentPriceBounds = {}
  if (from !== undefined) bounds.priceFrom = from
  if (to !== undefined) bounds.priceTo = to
  return bounds
}
export function normalizeSearchPage(page?: number | null): number {
  if (typeof page !== 'number' || !Number.isFinite(page)) return SEARCH_WINDOW_MIN_PAGE
  return Math.min(Math.max(Math.trunc(page), SEARCH_WINDOW_MIN_PAGE), SEARCH_WINDOW_MAX_PAGE)
}
export function canonicalSearchCriteria(criteria: SearchWindowCriteria = {}): string {
  const canonical: Record<string, unknown> = {}
  const q = criteria.q?.trim()
  if (q) canonical.q = q
  if (criteria.cat && criteria.cat > 0) canonical.cat = Math.trunc(criteria.cat)
  if (criteria.city && criteria.city > 0) canonical.city = Math.trunc(criteria.city)
  Object.assign(canonical, normalizeAgentPriceBounds(criteria.priceFrom, criteria.priceTo))
  if (criteria.sort === 'price_asc') canonical.sort = 'price_asc'
  const filters: Record<string, string> = {}
  for (const key of Object.keys(criteria).toSorted()) {
    if (!FILTER_KEY_PATTERN.test(key)) continue
    const value = Reflect.get(criteria, key)
    if (typeof value === 'string' && value.trim()) filters[key] = value.trim()
  }
  if (Object.keys(filters).length > 0) canonical.filters = filters
  return JSON.stringify(canonical)
}
function criteriaFingerprint(criteria: SearchWindowCriteria): string {
  const canonical = canonicalSearchCriteria(criteria)
  let first = 0x811c9dc5
  let second = 0x9e3779b9
  for (let index = 0; index < canonical.length; index += 1) {
    const code = canonical.charCodeAt(index)
    first = Math.imul(first ^ code, 0x01000193)
    second = Math.imul(second ^ code, 0x01000193)
  }
  return `${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`
}
export function eligibleSearchWindowItems<T extends SearchWindowItem>(
  items: readonly T[],
  bounds?: AgentPriceBounds,
): T[] {
  const { priceFrom, priceTo } = normalizeAgentPriceBounds(bounds?.priceFrom, bounds?.priceTo)
  const seenIds = new Set<number>()
  const eligible: T[] = []
  for (const item of items) {
    if (seenIds.has(item.id)) continue
    seenIds.add(item.id)
    if (isAgentPriceWithinBounds(item.price, priceFrom, priceTo)) eligible.push(item)
  }
  return eligible
}
export function selectSearchWindow<T extends SearchWindowItem>(
  input: SearchWindowSelectionInput<T>,
): SearchWindowSelection<T> {
  const eligible = eligibleSearchWindowItems(input.items, input.bounds)
  const offset = nonNegativeInt(input.offset ?? 0)
  const limit = Math.min(
    nonNegativeInt(input.limit ?? SEARCH_WINDOW_MAX_ITEMS),
    SEARCH_WINDOW_MAX_ITEMS,
  )
  return {
    items: eligible.slice(offset, offset + limit),
    sourcePage: normalizeSearchPage(input.page),
    sourceTotal: nonNegativeInt(input.total),
    sourceTotalPages: nonNegativeInt(input.totalPages),
    sourceItemCount: input.items.length,
    eligibleCount: eligible.length,
    offset,
    limit,
  }
}
export function encodeSearchCursor(criteria: SearchWindowCriteria, page: number, offset: number) {
  if (!validCursorPosition(page, offset)) {
    throw new RangeError(`Invalid search cursor position: page ${page}, offset ${offset}.`)
  }
  return `sw${SEARCH_CURSOR_VERSION}.${page}.${offset}.${criteriaFingerprint(criteria)}`
}
export function decodeSearchCursor(
  cursor: string,
  criteria: SearchWindowCriteria,
): SearchCursorDecodeResult {
  const parts = cursor.split('.')
  if (parts.length !== 4) return failCursor('malformed')
  const [version = '', pagePart = '', offsetPart = '', fingerprint = ''] = parts
  if (version !== `sw${SEARCH_CURSOR_VERSION}`) {
    return failCursor(/^sw\d+$/.test(version) ? 'unsupported-version' : 'malformed')
  }
  if (!/^[0-9a-f]{16}$/.test(fingerprint)) return failCursor('malformed')
  if (!CURSOR_INT_PATTERN.test(pagePart) || !CURSOR_INT_PATTERN.test(offsetPart)) {
    return failCursor('malformed')
  }
  const page = Number(pagePart)
  const offset = Number(offsetPart)
  if (!validCursorPosition(page, offset)) return failCursor('out-of-range')
  if (fingerprint !== criteriaFingerprint(criteria)) return failCursor('criteria-mismatch')
  return { ok: true, page, offset }
}
export function buildNextSearchCursor<T extends SearchWindowItem>(input: {
  criteria: SearchWindowCriteria
  selection: SearchWindowSelection<T>
  returnedCount: number
}): string | null {
  const { criteria, selection, returnedCount } = input
  const returned = Math.min(nonNegativeInt(returnedCount), selection.items.length)
  const consumed = nonNegativeInt(selection.offset) + returned
  const page = selection.sourcePage
  if (consumed < selection.eligibleCount) {
    if (returned === 0) throw new RangeError('Search would loop with 0 serialized items.')
    return encodeSearchCursor(criteria, page, consumed)
  }
  if (page < SEARCH_WINDOW_MAX_PAGE && page < selection.sourceTotalPages) {
    return encodeSearchCursor(criteria, page + 1, 0)
  }
  return null
}
