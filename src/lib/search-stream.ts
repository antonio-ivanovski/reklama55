import { EUR_TO_MKD } from './currency-rate'
import type { AdSummary, Price, SearchPageResult } from './domain'
import { FILTER_KEY_PATTERN, type SearchUrlState } from './search-params'

export const SEARCH_SOURCE_PAGE_SIZE = 45
export const SEARCH_STREAM_BATCH_SIZE = 45
export const SEARCH_STREAM_MAX_SOURCE_PAGES = 5
export const SEARCH_STREAM_MAX_SOURCE_PAGE = 500
export const SEARCH_STREAM_HIDDEN_BATCH_SIZE = 45
export const SEARCH_STREAM_AGENT_BATCH_SIZE = 8
export const SEARCH_CURSOR_VERSION = 2
const MAX_PRICE_EUR = 1_000_000_000
const MAX_CURSOR_OFFSET = 9999
const CURSOR_INT_PATTERN = /^(?:0|[1-9]\d{0,5})$/

export interface SearchCursorPosition {
  page: number
  offset: number
}

export type SearchCursorMode = 'visible' | 'hidden'
export type SearchCursorIssue =
  | 'malformed'
  | 'unsupported-version'
  | 'out-of-range'
  | 'criteria-mismatch'
  | 'mode-mismatch'
export type SearchCursorDecodeResult =
  | { ok: true; mode: SearchCursorMode; page: number; offset: number }
  | { ok: false; reason: SearchCursorIssue }

export interface SearchCursorFailure {
  ok: false
  code: 'SEARCH_CURSOR_INVALID'
  reason: SearchCursorIssue
  message: string
}

export type LoadMoreSearchResponse =
  | { ok: true; result: SearchPageResult; itemCursors?: Array<string | null> }
  | SearchCursorFailure

export type LoadHiddenSearchResponse =
  | {
      ok: true
      items: AdSummary[]
      nextCursor: string | null
      windowCapped: boolean
    }
  | SearchCursorFailure

export const SEARCH_CURSOR_ERROR_MESSAGES: Record<SearchCursorIssue, string> = {
  malformed:
    'The search cursor is malformed. Start a new search or pass the latest continuation cursor unchanged.',
  'unsupported-version':
    'The search cursor version is no longer supported. Start a new search to get a fresh cursor.',
  'out-of-range':
    'The search cursor is outside the supported result window. Start a new search to get a fresh cursor.',
  'criteria-mismatch':
    'The search cursor does not match these search criteria. Reuse it with the exact same criteria or start a new search.',
  'mode-mismatch':
    'The search cursor cannot be used for this stream. Use the cursor returned by this search unchanged.',
}

export interface SearchStreamItem {
  id: number
  price: Price
}

export interface SearchSourcePage<T> {
  items: readonly T[]
  total: number
  totalPages: number
}

export interface SearchHiddenDescriptor {
  kind: 'hidden'
  count: number
  cursor: string
}

export interface SearchAdEntry<T> {
  kind: 'ad'
  ad: T
}

export type SearchTimelineEntry<T = SearchStreamItem> = SearchAdEntry<T> | SearchHiddenDescriptor

export interface SearchVisibleScanResult<T> {
  timeline: SearchTimelineEntry<T>[]
  items: T[]
  afterItems: SearchCursorPosition[]
  nextCursor: string | null
  total: number
  windowCapped: boolean
}

export interface SearchHiddenScanResult<T> {
  items: T[]
  nextCursor: string | null
  total: number
  windowCapped: boolean
}

export type SearchPriceEligibility = 'visible' | 'hidden' | 'skipped'

const inRange = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max
const validCursorPosition = (page: number, offset: number): boolean =>
  inRange(page, 1, SEARCH_STREAM_MAX_SOURCE_PAGE) && inRange(offset, 0, MAX_CURSOR_OFFSET)
const failCursor = (reason: SearchCursorIssue): SearchCursorDecodeResult => ({ ok: false, reason })
const normalizePriceBound = (value?: number | null): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(Math.round(value), MAX_PRICE_EUR) || undefined
    : undefined

export function normalizeAgentPriceBounds(from?: number | null, to?: number | null) {
  from = normalizePriceBound(from)
  to = normalizePriceBound(to)
  if (from !== undefined && to !== undefined && from > to) {
    const swap = from
    from = to
    to = swap
  }
  const bounds: { priceFrom?: number; priceTo?: number } = {}
  if (from !== undefined) bounds.priceFrom = from
  if (to !== undefined) bounds.priceTo = to
  return bounds
}

/**
 * Stable criteria JSON used for cursor binding. Presentation-only fields
 * (`view`) are excluded; property filters are sorted.
 */
export function canonicalSearchCriteria(criteria: SearchUrlState = {}): string {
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

function criteriaFingerprint(criteria: SearchUrlState): string {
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

export function encodeSearchCursor(
  criteria: SearchUrlState,
  page: number,
  offset: number,
  mode: SearchCursorMode = 'visible',
): string {
  if (!validCursorPosition(page, offset)) {
    throw new RangeError(`Invalid search cursor position: page ${page}, offset ${offset}.`)
  }
  const modeCode = mode === 'hidden' ? 'h' : 'v'
  return `sw${SEARCH_CURSOR_VERSION}.${modeCode}.${page}.${offset}.${criteriaFingerprint(criteria)}`
}

export function decodeSearchCursor(
  cursor: string,
  criteria: SearchUrlState,
  expectedMode: SearchCursorMode = 'visible',
): SearchCursorDecodeResult {
  const parts = cursor.split('.')
  if (parts.length !== 5) return failCursor('malformed')
  const [version = '', modePart = '', pagePart = '', offsetPart = '', fingerprint = ''] = parts
  if (version !== `sw${SEARCH_CURSOR_VERSION}`) {
    return failCursor(/^sw\d+$/.test(version) ? 'unsupported-version' : 'malformed')
  }
  if (modePart !== 'v' && modePart !== 'h') return failCursor('malformed')
  if (!/^[0-9a-f]{16}$/.test(fingerprint)) return failCursor('malformed')
  if (!CURSOR_INT_PATTERN.test(pagePart) || !CURSOR_INT_PATTERN.test(offsetPart)) {
    return failCursor('malformed')
  }
  const page = Number(pagePart)
  const offset = Number(offsetPart)
  if (!validCursorPosition(page, offset)) return failCursor('out-of-range')
  if (fingerprint !== criteriaFingerprint(criteria)) return failCursor('criteria-mismatch')
  const mode: SearchCursorMode = modePart === 'h' ? 'hidden' : 'visible'
  if (mode !== expectedMode) return failCursor('mode-mismatch')
  return { ok: true, mode, page, offset }
}

/**
 * True when a price bound or price-ascending order makes prices material to the
 * result stream. Negotiable/unknown and uncomparable fixed prices are then
 * omitted from eligible results and exposed as UI hidden segments.
 */
export function isPriceStreamConstrained(criteria: SearchUrlState): boolean {
  return (
    criteria.priceFrom !== undefined ||
    criteria.priceTo !== undefined ||
    criteria.sort === 'price_asc'
  )
}

/**
 * EUR-equivalent price for comparisons. Only positive finite fixed prices in EUR
 * or pegged MKD are comparable; negotiable/unknown, invalid amounts and
 * USD/UNKNOWN are not comparable.
 */
export function comparablePriceEur(price: Price): number | null {
  if (price.kind !== 'fixed') return null
  const amount = price.amount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return null
  if (price.currency === 'EUR') return amount
  if (price.currency === 'MKD') return amount / EUR_TO_MKD
  return null
}

export function classifySearchItemPrice(
  price: Price,
  criteria: SearchUrlState,
): SearchPriceEligibility {
  if (!isPriceStreamConstrained(criteria)) return 'visible'
  const eur = comparablePriceEur(price)
  if (eur === null) return 'hidden'
  const { priceFrom, priceTo } = normalizeAgentPriceBounds(criteria.priceFrom, criteria.priceTo)
  if (priceFrom !== undefined && eur < priceFrom) return 'skipped'
  if (priceTo !== undefined && eur > priceTo) return 'skipped'
  return 'visible'
}

function normalizeTotalPages(totalPages: number, total: number): number {
  if (typeof totalPages === 'number' && Number.isFinite(totalPages) && totalPages >= 0) {
    return Math.trunc(totalPages)
  }
  return total > 0 ? Math.ceil(total / SEARCH_SOURCE_PAGE_SIZE) : 0
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(Math.max(Math.trunc(value), 1), SEARCH_STREAM_BATCH_SIZE)
}

function normalizeMaxPages(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SEARCH_STREAM_MAX_SOURCE_PAGES
  return Math.min(Math.max(Math.trunc(value), 1), SEARCH_STREAM_MAX_SOURCE_PAGE)
}

function afterItemPosition(page: number, index: number, pageLength: number): SearchCursorPosition {
  const nextOffset = index + 1
  if (nextOffset < pageLength) return { page, offset: nextOffset }
  if (page < SEARCH_STREAM_MAX_SOURCE_PAGE) return { page: page + 1, offset: 0 }
  return { page, offset: nextOffset }
}

function clampStart(start: SearchCursorPosition): SearchCursorPosition {
  const page = inRange(start.page, 1, SEARCH_STREAM_MAX_SOURCE_PAGE)
    ? start.page
    : Math.min(Math.max(Math.trunc(start.page), 1), SEARCH_STREAM_MAX_SOURCE_PAGE)
  const offset = Number.isFinite(start.offset)
    ? Math.min(Math.max(Math.trunc(start.offset), 0), MAX_CURSOR_OFFSET)
    : 0
  return { page, offset }
}

/**
 * Scans source pages from a raw cursor position and returns visible eligible
 * listings in source order, with contiguous runs of hidden-ineligible listings
 * described as collapsed hidden segments. Fixed prices outside an active price
 * range are skipped silently and break hidden runs. Bounded by `maxSourcePages`
 * and the 500 source page cap; progress is guaranteed when a cursor is returned.
 */
export async function scanVisibleSearchBatch<T extends SearchStreamItem>(input: {
  criteria: SearchUrlState
  start: SearchCursorPosition
  getPage: (page: number) => Promise<SearchSourcePage<T>>
  limit?: number
  maxSourcePages?: number
}): Promise<SearchVisibleScanResult<T>> {
  const { criteria, getPage } = input
  const start = clampStart(input.start)
  const target = normalizeLimit(input.limit, SEARCH_STREAM_BATCH_SIZE)
  const maxPages = normalizeMaxPages(input.maxSourcePages)

  const timeline: SearchTimelineEntry<T>[] = []
  const items: T[] = []
  const afterItems: SearchCursorPosition[] = []
  const seenVisibleIds = new Set<number>()

  let hiddenRun: { start: SearchCursorPosition; count: number } | null = null
  const flushHidden = (): void => {
    if (!hiddenRun || hiddenRun.count <= 0) {
      hiddenRun = null
      return
    }
    timeline.push({
      kind: 'hidden',
      count: hiddenRun.count,
      cursor: encodeSearchCursor(criteria, hiddenRun.start.page, hiddenRun.start.offset, 'hidden'),
    })
    hiddenRun = null
  }

  let page = start.page
  let offset = start.offset
  let pagesFetched = 0
  let total = 0
  let sourceTotalPages = 0
  let windowCapped = false
  let stoppedByLimit = false
  let limitNextCursor: string | null = null
  let exhausted = false

  while (
    !stoppedByLimit &&
    !exhausted &&
    pagesFetched < maxPages &&
    page <= SEARCH_STREAM_MAX_SOURCE_PAGE
  ) {
    if (pagesFetched > 0 && page > sourceTotalPages) {
      exhausted = true
      break
    }
    const pageData = await getPage(page)
    pagesFetched += 1
    total = Math.max(0, Math.trunc(pageData.total))
    sourceTotalPages = normalizeTotalPages(pageData.totalPages, total)
    if (sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE) windowCapped = true

    const pageItems = pageData.items
    const startIndex = page === start.page ? Math.max(0, offset) : 0
    for (let index = startIndex; index < pageItems.length; index += 1) {
      const item = pageItems[index]
      if (!item) continue
      const eligibility = classifySearchItemPrice(item.price, criteria)
      if (eligibility === 'hidden') {
        if (!hiddenRun) hiddenRun = { start: { page, offset: index }, count: 0 }
        hiddenRun.count += 1
        continue
      }
      flushHidden()
      if (eligibility === 'skipped') continue
      if (seenVisibleIds.has(item.id)) continue
      seenVisibleIds.add(item.id)
      timeline.push({ kind: 'ad', ad: item })
      items.push(item)
      const after = afterItemPosition(page, index, pageItems.length)
      afterItems.push(after)
      if (items.length >= target) {
        stoppedByLimit = true
        if (index + 1 < pageItems.length) {
          limitNextCursor = encodeSearchCursor(criteria, page, index + 1, 'visible')
        } else if (page < sourceTotalPages && page < SEARCH_STREAM_MAX_SOURCE_PAGE) {
          limitNextCursor = encodeSearchCursor(criteria, page + 1, 0, 'visible')
        } else if (
          page >= SEARCH_STREAM_MAX_SOURCE_PAGE &&
          sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE
        ) {
          windowCapped = true
        }
        break
      }
    }

    if (stoppedByLimit) break
    // A short page can still be followed by more source pages; trust totalPages.
    if (page >= sourceTotalPages) {
      exhausted = true
      break
    }
    if (page >= SEARCH_STREAM_MAX_SOURCE_PAGE) {
      exhausted = true
      if (sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE) windowCapped = true
      break
    }
    page += 1
    offset = 0
  }

  flushHidden()

  let nextCursor: string | null = limitNextCursor
  if (!stoppedByLimit && !exhausted) {
    // Stopped by the per-scan page budget after fully processing a page; the
    // loop has already advanced `page` to the next unread source page.
    if (page <= sourceTotalPages && page <= SEARCH_STREAM_MAX_SOURCE_PAGE) {
      nextCursor = encodeSearchCursor(criteria, page, 0, 'visible')
    } else if (
      page > SEARCH_STREAM_MAX_SOURCE_PAGE &&
      sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE
    ) {
      windowCapped = true
    }
  }

  return { timeline, items, afterItems, nextCursor, total, windowCapped }
}

export async function scanHiddenSearchRun<T extends SearchStreamItem>(input: {
  criteria: SearchUrlState
  start: SearchCursorPosition
  getPage: (page: number) => Promise<SearchSourcePage<T>>
  limit?: number
  maxSourcePages?: number
}): Promise<SearchHiddenScanResult<T>> {
  const { criteria, getPage } = input
  const start = clampStart(input.start)
  const target = normalizeLimit(input.limit, SEARCH_STREAM_HIDDEN_BATCH_SIZE)
  const maxPages = normalizeMaxPages(input.maxSourcePages)

  const items: T[] = []
  let total = 0
  let sourceTotalPages = 0
  let windowCapped = false
  let pagesFetched = 0
  let page = start.page
  let offset = start.offset
  let nextCursor: string | null = null
  let finished = false

  while (!finished && pagesFetched < maxPages && page <= SEARCH_STREAM_MAX_SOURCE_PAGE) {
    if (pagesFetched > 0 && page > sourceTotalPages) {
      finished = true
      break
    }
    const pageData = await getPage(page)
    pagesFetched += 1
    total = Math.max(0, Math.trunc(pageData.total))
    sourceTotalPages = normalizeTotalPages(pageData.totalPages, total)
    if (sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE) windowCapped = true

    const pageItems = pageData.items
    const startIndex = page === start.page ? Math.max(0, offset) : 0
    for (let index = startIndex; index < pageItems.length; index += 1) {
      const item = pageItems[index]
      if (!item) continue
      const eligibility = classifySearchItemPrice(item.price, criteria)
      if (eligibility !== 'hidden') {
        finished = true
        break
      }
      items.push(item)
      if (items.length >= target) {
        const nextItem = pageItems[index + 1]
        if (nextItem !== undefined) {
          if (classifySearchItemPrice(nextItem.price, criteria) === 'hidden') {
            nextCursor = encodeSearchCursor(criteria, page, index + 1, 'hidden')
          }
          finished = true
          break
        }
        if (page >= SEARCH_STREAM_MAX_SOURCE_PAGE || page >= sourceTotalPages) {
          finished = true
          break
        }
        if (pagesFetched < maxPages) {
          const nextPageData = await getPage(page + 1)
          pagesFetched += 1
          const nextFirst = nextPageData.items[0]
          if (nextFirst && classifySearchItemPrice(nextFirst.price, criteria) === 'hidden') {
            nextCursor = encodeSearchCursor(criteria, page + 1, 0, 'hidden')
          }
          finished = true
          break
        }
        // Scan budget ended exactly at the page boundary; continue bounded on
        // the next request.
        nextCursor = encodeSearchCursor(criteria, page + 1, 0, 'hidden')
        finished = true
        break
      }
    }
    if (finished) break
    if (page >= sourceTotalPages) {
      finished = true
      break
    }
    if (page >= SEARCH_STREAM_MAX_SOURCE_PAGE) {
      finished = true
      if (sourceTotalPages > SEARCH_STREAM_MAX_SOURCE_PAGE) windowCapped = true
      break
    }
    page += 1
    offset = 0
  }

  if (!finished && page <= sourceTotalPages && page <= SEARCH_STREAM_MAX_SOURCE_PAGE) {
    // Bounded scan budget hit after fully processing a hidden page.
    nextCursor = encodeSearchCursor(criteria, page, 0, 'hidden')
  }

  return { items, nextCursor, total, windowCapped }
}

/**
 * Computes the visible-stream cursor after consuming `consumed` returned items
 * (for output-budget shrinking). Throws when consuming zero items would loop
 * over a non-empty batch.
 */
export function cursorAfterVisibleItems<T extends SearchStreamItem>(
  criteria: SearchUrlState,
  scan: {
    items: readonly T[]
    afterItems: readonly SearchCursorPosition[]
    nextCursor: string | null
  },
  consumed: number,
): string | null {
  const itemCount = scan.items.length
  const count = Number.isFinite(consumed) ? Math.max(0, Math.trunc(consumed)) : 0
  if (itemCount === 0) return scan.nextCursor
  if (count >= itemCount) return scan.nextCursor
  if (count === 0) {
    throw new RangeError('Search cursor would not advance with zero consumed items.')
  }
  const after = scan.afterItems[count - 1]
  if (!after) throw new RangeError(`Missing search cursor position after ${count} items.`)
  return encodeSearchCursor(criteria, after.page, after.offset, 'visible')
}

export function buildVisibleItemCursors<T extends SearchStreamItem>(
  criteria: SearchUrlState,
  scan: {
    items: readonly T[]
    afterItems: readonly SearchCursorPosition[]
    nextCursor: string | null
  },
): Array<string | null> {
  return scan.items.map((_, index) => cursorAfterVisibleItems(criteria, scan, index + 1))
}
