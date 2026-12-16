import type {
  AdDetail,
  AdSummary,
  Category,
  RowEnrichment,
  SearchPageResult,
  Taxonomy,
} from '#/lib/domain'
import { sanitizeFiltersWithSchema, type FilterSchema } from '#/lib/filters'
import { applyPricePlausibility } from '#/lib/price-plausibility'
import { searchStateToParams, type SearchUrlState } from '#/lib/search-params'
import { toExcerpt } from '#/lib/text'
import { cachedJson } from '#/server/cache.server'
import { assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { normalizeAdDetail } from '#/server/upstream/normalize'
import { adDetailResponseSchema } from '#/server/upstream/raw'

import { getFilterSchema } from './filters.server'
import { priceContextForCategoryPath } from './price-plausibility.server'
import { searchAds, toSearchPageResult } from './search.server'
import { getTaxonomy, resolveCategoryPathFromBreadcrumb } from './taxonomy.server'

export const AD_DETAIL_TTL_SECONDS = 600
export const MAX_ENRICHMENT_IDS = 8
export const ENRICHMENT_CONCURRENCY = 4
export const EXCERPT_MAX_LENGTH = 220
/** Search SSR now renders summaries only; rows lazy-load enrichment client-side. */
export const SSR_ENRICHMENT_COUNT = 0

export async function getAdById(id: number): Promise<AdDetail | null> {
  if (!Number.isInteger(id) || id <= 0) return null

  const [taxonomy, raw] = await Promise.all([
    getTaxonomy(),
    cachedJson(`ad:v3:${id}`, AD_DETAIL_TTL_SECONDS, async () => {
      const response = await upstreamRequest(`GetAdById/${id}`, adDetailResponseSchema)
      if (response.status === false && response.errorCode === 404) return null
      assertApiOk(response, `GetAdById/${id}`)
      return response
    }),
  ])

  if (!raw) return null
  const row = raw.values[0]
  if (!row) return null
  const detail = normalizeAdDetail(row, raw.userDetails[0])
  if (!detail) return null

  const categoryPath = resolveCategoryPathFromBreadcrumb(taxonomy.categories, detail.categoryText)
  detail.categoryId = categoryPath.at(-1)?.id ?? null
  return applyPricePlausibility(
    detail,
    priceContextForCategoryPath(detail.categoryId, categoryPath, [
      detail.categoryText,
      detail.categoryName,
    ]),
  )
}

export function toRowEnrichment(detail: Pick<AdDetail, 'description' | 'specs'>): RowEnrichment {
  return {
    descriptionExcerpt: toExcerpt(detail.description, EXCERPT_MAX_LENGTH),
    specs: detail.specs,
  }
}

/**
 * Batch-loads row enrichment (sanitized description excerpt + full specs) for
 * list rows, reusing the cached ad detail loader with bounded concurrency.
 * Failed or missing ads are skipped silently.
 */
export async function getAdEnrichment(ids: number[]): Promise<Record<string, RowEnrichment>> {
  const unique: number[] = []
  const seen = new Set<number>()
  for (const id of ids) {
    if (!Number.isInteger(id) || id <= 0) continue
    if (seen.has(id)) continue
    seen.add(id)
    unique.push(id)
    if (unique.length >= MAX_ENRICHMENT_IDS) break
  }
  if (unique.length === 0) return {}

  const enrichments: Record<string, RowEnrichment> = {}
  let cursor = 0

  async function worker(): Promise<void> {
    const id = unique[cursor]
    cursor += 1
    if (id === undefined) return
    try {
      const detail = await getAdById(id)
      if (detail) enrichments[String(id)] = toRowEnrichment(detail)
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'row enrichment failed',
          adId: id,
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }
    return worker()
  }

  await Promise.all(
    Array.from({ length: Math.min(ENRICHMENT_CONCURRENCY, unique.length) }, () => worker()),
  )
  return enrichments
}

export async function getSimilarAds(ad: AdDetail, limit = 6): Promise<AdSummary[]> {
  if (ad.categoryId == null) return []
  try {
    const result = await searchAds({
      q: '',
      categoryId: ad.categoryId,
      cityId: null,
      priceFrom: null,
      priceTo: null,
      sort: 'newest',
      page: 1,
      filters: {},
    })
    // Keep the existing organic-then-promoted order, dedupe ids after removing
    // the current ad, and prefer the promoted copy when a promoted ad is
    // repeated in organic results.
    const indexById = new Map<number, number>()
    const pool: AdSummary[] = []
    for (const item of [...result.organic, ...result.promoted]) {
      if (item.id === ad.id) continue
      const existing = indexById.get(item.id)
      if (existing !== undefined) {
        if (item.badges.promoted && !pool[existing]?.badges.promoted) pool[existing] = item
        continue
      }
      indexById.set(item.id, pool.length)
      pool.push(item)
    }
    const cap = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : pool.length
    return pool.slice(0, cap)
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'similar ads failed',
        adId: ad.id,
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return []
  }
}

export interface AdPageBaseData {
  ad: AdDetail | null
  categoryPath: Category[]
}

/**
 * Ad-page shell data: detail + category breadcrumb only. Similar ads are loaded
 * after paint by the route's client query so the detail upstream call is the
 * only blocking fetch (besides cached taxonomy).
 */
export async function loadAdPageData(id: number): Promise<AdPageBaseData> {
  if (!Number.isInteger(id) || id <= 0) return { ad: null, categoryPath: [] }
  const [ad, taxonomy] = await Promise.all([getAdById(id), getTaxonomy()])
  if (!ad) return { ad: null, categoryPath: [] }
  const categoryPath = resolveCategoryPathFromBreadcrumb(taxonomy.categories, ad.categoryText)
  return { ad, categoryPath }
}

/** Loads similar ads for an ad id for the deferred client query. */
export async function getSimilarAdsForId(id: number, limit = 6): Promise<AdSummary[]> {
  if (!Number.isInteger(id) || id <= 0) return []
  const ad = await getAdById(id)
  if (!ad) return []
  return getSimilarAds(ad, limit)
}

export interface BrandHubSearchInput {
  cat: number
  filterKey: string
  value: string
}

export type BrandHubSearchData =
  | { available: false }
  | {
      available: true
      result: SearchPageResult
      filterSchema: FilterSchema
      category: Category | null
    }

/**
 * Lightweight brand-hub loader: validates the seed filter against the live
 * schema so a missing filter can never silently show the whole category, and
 * returns the lighter page result without duplicated flat `items`.
 */
export async function getBrandHubSearchData(
  input: BrandHubSearchInput,
): Promise<BrandHubSearchData> {
  const [taxonomy, filterSchema] = await Promise.all([getTaxonomy(), getFilterSchema(input.cat)])
  const clean = sanitizeFiltersWithSchema({ [input.filterKey]: input.value }, filterSchema)
  if (clean[input.filterKey] !== input.value) return { available: false }
  const state: SearchUrlState = { cat: input.cat }
  state[input.filterKey as `f${string}`] = input.value
  const result = await searchAds(searchStateToParams(state))
  const category = taxonomy.categories.find((item) => item.id === input.cat) ?? null
  return {
    available: true,
    result: toSearchPageResult(result),
    filterSchema,
    category,
  }
}

export interface CategoryHubSearchData {
  result: SearchPageResult
  taxonomy: Taxonomy
  state: SearchUrlState
}

/**
 * Lightweight category hub data: searches the curated category and returns
 * taxonomy/state without SSR row enrichments (the hub card grid fetches
 * enrichments lazily on the client) or the redundant flat `items` copy.
 */
export async function getCategoryHubSearchData(categoryId: number): Promise<CategoryHubSearchData> {
  const state: SearchUrlState = { cat: categoryId }
  const [result, taxonomy] = await Promise.all([
    searchAds(searchStateToParams(state)),
    getTaxonomy(),
  ])
  return { result: toSearchPageResult(result), taxonomy, state }
}
