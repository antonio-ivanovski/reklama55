import type {
  AdSummary,
  SearchHubResult,
  SearchPageResult,
  SearchResult,
  SearchSourceParams,
  SearchTimelineEntry,
  Taxonomy,
} from '#/lib/domain'
import { sanitizeFiltersWithSchema, type FilterSchema } from '#/lib/filters'
import { applyPricePlausibility } from '#/lib/price-plausibility'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  cleanSearchState,
  extractFilters,
  searchStateToParams,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'
import {
  SEARCH_CURSOR_ERROR_MESSAGES,
  SEARCH_SOURCE_PAGE_SIZE,
  SEARCH_STREAM_AGENT_BATCH_SIZE,
  SEARCH_STREAM_BATCH_SIZE,
  buildVisibleItemCursors,
  decodeSearchCursor,
  scanHiddenSearchRun,
  scanVisibleSearchBatch,
  type SearchCursorFailure,
  type SearchCursorIssue,
  type SearchCursorPosition,
  type SearchHiddenScanResult,
  type SearchSourcePage,
} from '#/lib/search-stream'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest, type QueryValue } from '#/server/upstream/client.server'
import { normalizeAdRow } from '#/server/upstream/normalize'
import { searchResponseSchema } from '#/server/upstream/raw'

import { getFilterSchema } from './filters.server'
import { createTaxonomyPriceContextResolver } from './price-plausibility.server'
import { buildTaxonomyLookup, getTaxonomy } from './taxonomy.server'

export const SEARCH_PAGE_SIZE = SEARCH_SOURCE_PAGE_SIZE

const EMPTY_SCHEMA: FilterSchema = { categoryId: 0, controls: [] }

export class SearchStreamCursorError extends Error {
  readonly code = 'SEARCH_CURSOR_INVALID'
  readonly reason: SearchCursorIssue

  constructor(reason: SearchCursorIssue) {
    super(SEARCH_CURSOR_ERROR_MESSAGES[reason])
    this.name = 'SearchStreamCursorError'
    this.reason = reason
  }
}

export interface SearchStreamInput {
  criteria: SearchUrlState
  cursor?: string | null
  limit?: number
}

export interface SearchStreamServiceResult {
  timeline: SearchTimelineEntry[]
  items: AdSummary[]
  afterItems: SearchCursorPosition[]
  nextCursor: string | null
  total: number
  windowCapped: boolean
}

export interface SearchHiddenServiceResult {
  items: AdSummary[]
  nextCursor: string | null
  total: number
  windowCapped: boolean
}

export interface SearchPageBaseData {
  result: SearchPageResult
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
  itemCursors: Array<string | null>
}

export interface SearchPageViewData {
  result: SearchPageResult
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
}

export interface PreparedSearchCriteria {
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
}

export type LoadMoreSearchData =
  | SearchCursorFailure
  | {
      ok: true
      result: SearchPageResult
      itemCursors?: Array<string | null>
    }

/** Drops internal cursor metadata for page/SSR payloads. */
export function toSearchPageResult(
  result: Pick<SearchStreamServiceResult, 'timeline' | 'nextCursor' | 'total' | 'windowCapped'>,
): SearchPageResult {
  return {
    timeline: result.timeline,
    nextCursor: result.nextCursor,
    total: result.total,
    windowCapped: result.windowCapped,
  }
}

/** Drops flat items and legacy paging fields for hub grids. */
export function toHubSearchResult(result: SearchResult): SearchHubResult {
  return {
    total: result.total,
    promoted: result.promoted,
    organic: result.organic,
  }
}

export function sanitizeFilters(filters: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {}
  for (const key of Object.keys(filters).toSorted()) {
    if (!FILTER_KEY_PATTERN.test(key)) continue
    const value = filters[key] ?? ''
    const trimmed = value.trim()
    if (!FILTER_VALUE_PATTERN.test(trimmed)) continue
    clean[key] = trimmed
  }
  return clean
}

export function buildSearchQuery(params: SearchSourceParams): Record<string, QueryValue> {
  const query: Record<string, QueryValue> = {
    city: params.cityId ?? '',
    cat: params.categoryId ?? 0,
    q: params.q.trim(),
    page: Math.max(1, Math.trunc(params.page ?? 1)),
  }
  if (params.priceFrom != null && params.priceFrom > 0)
    query.priceFrom = Math.trunc(params.priceFrom)
  if (params.priceTo != null && params.priceTo > 0) query.priceTo = Math.trunc(params.priceTo)
  if (params.sort === 'price_asc') query.SortByPrice = 1
  Object.assign(query, sanitizeFilters(params.filters))
  return query
}

export function splitPromoted(items: AdSummary[]): { promoted: AdSummary[]; organic: AdSummary[] } {
  const promoted: AdSummary[] = []
  const organic: AdSummary[] = []
  for (const item of items) {
    if (item.badges.promoted) promoted.push(item)
    else organic.push(item)
  }
  return { promoted, organic }
}

async function fetchSearchSourcePage(
  params: SearchSourceParams,
): Promise<SearchSourcePage<AdSummary>> {
  const query = buildSearchQuery(params)

  const [taxonomy, raw] = await Promise.all([
    getTaxonomy(),
    cachedJson(`search:v2:${JSON.stringify(query)}`, 90, async () => {
      const response = await upstreamRequest('Search', searchResponseSchema, { query })
      assertApiOk(response, 'Search')
      return response
    }),
  ])

  const lookup = buildTaxonomyLookup(taxonomy)
  const priceContextFor = createTaxonomyPriceContextResolver(taxonomy)
  const items = raw.values
    .map((row) => normalizeAdRow(row, lookup))
    .filter((item): item is AdSummary => item !== null)
    .map((item) =>
      applyPricePlausibility(item, priceContextFor(item.categoryId, [item.categoryName])),
    )
  const total = Math.max(0, Math.trunc(raw.totalAds ?? 0))
  const totalPages = Math.max(
    0,
    Math.trunc(raw.totalPages ?? Math.ceil(total / SEARCH_SOURCE_PAGE_SIZE)),
  )
  return { items, total, totalPages }
}

/**
 * Legacy single-page source search kept for non-stream callers (price-context
 * sampling, notifications, similar ads and hub loaders). Public listing search
 * surfaces use `searchStream` with criteria-bound cursors.
 */
export async function searchAds(params: SearchSourceParams): Promise<SearchResult> {
  const page = Math.max(1, Math.trunc(params.page ?? 1))
  const source = await fetchSearchSourcePage({ ...params, page })
  const items = [...source.items]
  const { promoted, organic } = splitPromoted(items)

  return {
    items,
    total: source.total,
    totalPages: source.totalPages,
    page,
    pageSize: SEARCH_SOURCE_PAGE_SIZE,
    promoted,
    organic,
  }
}

function resolveVisibleStart(
  criteria: SearchUrlState,
  cursor: string | null | undefined,
): SearchCursorPosition {
  if (cursor === undefined || cursor === null) return { page: 1, offset: 0 }
  const decoded = decodeSearchCursor(cursor, criteria, 'visible')
  if (!decoded.ok) throw new SearchStreamCursorError(decoded.reason)
  return { page: decoded.page, offset: decoded.offset }
}

export async function searchStream(input: SearchStreamInput): Promise<SearchStreamServiceResult> {
  const { criteria } = input
  const start = resolveVisibleStart(criteria, input.cursor)
  const params = searchStateToParams(criteria)
  const scan = await scanVisibleSearchBatch<AdSummary>({
    criteria,
    start,
    limit: input.limit ?? SEARCH_STREAM_BATCH_SIZE,
    getPage: (page) => fetchSearchSourcePage({ ...params, page }),
  })
  return scan
}

/**
 * Lazily loads up to 45 hidden-ineligible items from a contiguous hidden run
 * (hidden cursor) and stops at the first non-hidden source item.
 */
export async function loadHiddenSegment(input: {
  criteria: SearchUrlState
  cursor: string
  limit?: number
}): Promise<SearchHiddenServiceResult> {
  const decoded = decodeSearchCursor(input.cursor, input.criteria, 'hidden')
  if (!decoded.ok) throw new SearchStreamCursorError(decoded.reason)
  const params = searchStateToParams(input.criteria)
  const scan: SearchHiddenScanResult<AdSummary> = await scanHiddenSearchRun<AdSummary>({
    criteria: input.criteria,
    start: { page: decoded.page, offset: decoded.offset },
    limit: input.limit,
    getPage: (page) => fetchSearchSourcePage({ ...params, page }),
  })
  return scan
}

/**
 * Validates search state against the live taxonomy/filter schema and returns
 * the sanitized criteria used for cursor binding and upstream requests.
 */
export async function prepareSearchCriteria(data: SearchUrlState): Promise<PreparedSearchCriteria> {
  const taxonomy = await getTaxonomy()
  const effective = cleanSearchState(data)
  const filterSchema = effective.cat
    ? await getFilterSchema(effective.cat)
    : (EMPTY_SCHEMA satisfies FilterSchema)

  const validFilters = sanitizeFiltersWithSchema(
    extractFilters(effective),
    effective.cat ? filterSchema : null,
  )
  const validated = withoutPropertyFilters(effective)
  for (const [key, value] of Object.entries(validFilters)) {
    validated[key as `f${string}`] = value
  }

  return { taxonomy, state: validated, filterSchema }
}

function cursorFailure(error: SearchStreamCursorError): SearchCursorFailure {
  return {
    ok: false,
    code: 'SEARCH_CURSOR_INVALID',
    reason: error.reason,
    message: error.message,
  }
}

export async function loadMoreSearchPageData(input: {
  state: SearchUrlState
  cursor: string
  limit?: number
  includeItemCursors?: boolean
}): Promise<LoadMoreSearchData> {
  const prepared = await prepareSearchCriteria(input.state)
  try {
    const stream = await searchStream({
      criteria: prepared.state,
      cursor: input.cursor,
      limit: input.limit ?? SEARCH_STREAM_BATCH_SIZE,
    })
    const data: { ok: true; result: SearchPageResult; itemCursors?: Array<string | null> } = {
      ok: true,
      result: toSearchPageResult(stream),
    }
    if (input.includeItemCursors) {
      data.itemCursors = buildVisibleItemCursors(prepared.state, stream)
    }
    return data
  } catch (error) {
    if (error instanceof SearchStreamCursorError) return cursorFailure(error)
    throw error
  }
}

export async function loadHiddenSearchPageData(input: {
  state: SearchUrlState
  cursor: string
}): Promise<import('#/lib/search-stream').LoadHiddenSearchResponse> {
  const prepared = await prepareSearchCriteria(input.state)
  try {
    const hidden = await loadHiddenSegment({
      criteria: prepared.state,
      cursor: input.cursor,
    })
    return {
      ok: true,
      items: hidden.items,
      nextCursor: hidden.nextCursor,
      windowCapped: hidden.windowCapped,
    }
  } catch (error) {
    if (error instanceof SearchStreamCursorError) return cursorFailure(error)
    throw error
  }
}

/**
 * Validates search state against the live taxonomy/filter schema and loads the
 * first stream batch for the WebMCP tool (bounded to 8 visible items) with
 * per-item continuation cursors for output-budget shrinking.
 */
export async function loadSearchPageData(data: SearchUrlState): Promise<SearchPageBaseData> {
  const prepared = await prepareSearchCriteria(data)
  const stream = await searchStream({
    criteria: prepared.state,
    limit: SEARCH_STREAM_AGENT_BATCH_SIZE,
  })
  return {
    result: toSearchPageResult(stream),
    taxonomy: prepared.taxonomy,
    state: prepared.state,
    filterSchema: prepared.filterSchema,
    itemCursors: buildVisibleItemCursors(prepared.state, stream),
  }
}

/** Lightweight route SSR loader for the initial search stream batch. */
export async function loadSearchPageViewData(data: SearchUrlState): Promise<SearchPageViewData> {
  const prepared = await prepareSearchCriteria(data)
  const stream = await searchStream({
    criteria: prepared.state,
    limit: SEARCH_STREAM_BATCH_SIZE,
  })
  return {
    result: toSearchPageResult(stream),
    taxonomy: prepared.taxonomy,
    state: prepared.state,
    filterSchema: prepared.filterSchema,
  }
}
