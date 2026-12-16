import type {
  AdSummary,
  SearchPageResult,
  SearchParams,
  SearchResult,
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
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest, type QueryValue } from '#/server/upstream/client.server'
import { normalizeAdRow } from '#/server/upstream/normalize'
import { searchResponseSchema } from '#/server/upstream/raw'

import { getFilterSchema } from './filters.server'
import { createTaxonomyPriceContextResolver } from './price-plausibility.server'
import { buildTaxonomyLookup, getTaxonomy } from './taxonomy.server'

export const SEARCH_PAGE_SIZE = 45

const EMPTY_SCHEMA: FilterSchema = { categoryId: 0, controls: [] }

export interface SearchPageBaseData {
  result: SearchResult
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
}

export interface SearchPageViewData {
  result: SearchPageResult
  taxonomy: Taxonomy
  state: SearchUrlState
  filterSchema: FilterSchema
}

/** Drops the redundant flat `items` array for SSR/page client payloads. */
export function toSearchPageResult(result: SearchResult): SearchPageResult {
  return {
    total: result.total,
    totalPages: result.totalPages,
    page: result.page,
    pageSize: result.pageSize,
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

export function buildSearchQuery(params: SearchParams): Record<string, QueryValue> {
  const query: Record<string, QueryValue> = {
    city: params.cityId ?? '',
    cat: params.categoryId ?? 0,
    q: params.q.trim(),
    page: Math.max(1, Math.trunc(params.page)),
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

export async function searchAds(params: SearchParams): Promise<SearchResult> {
  const query = buildSearchQuery(params)
  const page = Number(query.page ?? 1)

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
  const { promoted, organic } = splitPromoted(items)
  const total = Math.max(0, Math.trunc(raw.totalAds ?? 0))
  const totalPages = Math.max(0, Math.trunc(raw.totalPages ?? Math.ceil(total / SEARCH_PAGE_SIZE)))

  return {
    items,
    total,
    totalPages,
    page,
    pageSize: SEARCH_PAGE_SIZE,
    promoted,
    organic,
  }
}

/**
 * Validates search state against the live taxonomy/filter schema and loads the
 * upstream result without any blocking SSR row enrichment.
 */
export async function loadSearchPageData(data: SearchUrlState): Promise<SearchPageBaseData> {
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

  const result = await searchAds(searchStateToParams(validated))
  return { result, taxonomy, state: validated, filterSchema }
}

/** Lighter page/search-RPC payload: drops the duplicated flat `items` list. */
export async function loadSearchPageViewData(data: SearchUrlState): Promise<SearchPageViewData> {
  const page = await loadSearchPageData(data)
  return { ...page, result: toSearchPageResult(page.result) }
}
