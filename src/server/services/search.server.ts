import type { AdSummary, SearchParams, SearchResult } from '#/lib/domain'
import { FILTER_KEY_PATTERN, FILTER_VALUE_PATTERN } from '#/lib/search-params'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest, type QueryValue } from '#/server/upstream/client.server'
import { normalizeAdRow } from '#/server/upstream/normalize'
import { searchResponseSchema } from '#/server/upstream/raw'

import { buildTaxonomyLookup, getTaxonomy } from './taxonomy.server'

export const SEARCH_PAGE_SIZE = 45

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
  const items = raw.values
    .map((row) => normalizeAdRow(row, lookup))
    .filter((item): item is AdSummary => item !== null)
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
