import type {
  AdDetail,
  AdSummary,
  Category,
  RowEnrichment,
  SearchHubResult,
  Taxonomy,
} from '#/lib/domain'
import { sanitizeFiltersWithSchema, type FilterSchema } from '#/lib/filters'
import { mapAdSpecFilters } from '#/lib/price-cohorts'
import { applyPricePlausibility } from '#/lib/price-plausibility'
import { searchStateToParams, type SearchUrlState } from '#/lib/search-params'
import { comparablePriceEur } from '#/lib/search-stream'
import {
  SIMILAR_DEFAULT_LIMIT,
  SIMILAR_EXACT_LIMIT,
  SIMILAR_HYBRID_LIMIT,
  dedupeAndRankSimilarCandidates,
  planSimilarQuery,
  type SimilarChoice,
  type SimilarMode,
} from '#/lib/similar'
import { toExcerpt } from '#/lib/text'
import { cachedJson } from '#/server/cache.server'
import { UpstreamError, assertApiOk, upstreamRequest } from '#/server/upstream/client.server'
import { normalizeAdDetail } from '#/server/upstream/normalize'
import { adDetailResponseSchema } from '#/server/upstream/raw'

import { getFilterSchema } from './filters.server'
import { priceContextForCategoryPath } from './price-plausibility.server'
import { searchAds, toHubSearchResult } from './search.server'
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

export interface SimilarAdsOptions {
  mode?: SimilarMode
  selected?: string[]
  limit?: number
  /** Ad-page payload: single-query plans get the 8-item exact cap and search link. */
  ui?: boolean
}

export interface SimilarAdsDataResult {
  items: AdSummary[]
  choices: SimilarChoice[]
  selected: string[]
  search: SearchUrlState | null
  /** Returned ad id -> union of verified choice keys from queries that matched it. */
  matches: Record<string, string[]>
  /** EUR comparable price band applied by alternatives/price modes, when any. */
  priceBand: { from: number; to: number } | null
}

function emptySimilarAdsData(): SimilarAdsDataResult {
  return { items: [], choices: [], selected: [], search: null, matches: {}, priceBand: null }
}

const SIMILAR_ADS_ERROR_MESSAGE = 'Similar listings are temporarily unavailable. Try again shortly.'

function logSimilarAdsError(adId: number, error: unknown): void {
  console.error(
    JSON.stringify({
      message: 'similar ads failed',
      adId,
      ...(error instanceof Error ? { errorName: error.name } : {}),
      ...(error instanceof UpstreamError ? { errorCode: error.code } : {}),
    }),
  )
}

async function computeSimilarAdsForAd(
  ad: AdDetail,
  options: SimilarAdsOptions = {},
): Promise<SimilarAdsDataResult> {
  const categoryId = ad.categoryId
  if (categoryId == null || !Number.isInteger(categoryId) || categoryId <= 0) {
    return emptySimilarAdsData()
  }
  const schema = await getFilterSchema(categoryId)
  const mapped = mapAdSpecFilters(ad, schema)
  const plan = planSimilarQuery({
    ad,
    schema,
    mapped,
    ...(options.mode ? { mode: options.mode } : {}),
    ...(options.selected !== undefined ? { selected: options.selected } : {}),
  })
  const choices = plan.choices
  const firstTier = plan.tiers[0]
  if (!plan.supported || !firstTier) {
    return { items: [], choices, selected: [], search: null, matches: {}, priceBand: null }
  }

  const manual = options.selected !== undefined
  const singleQuery = plan.tiers.length === 1
  const limit =
    options.limit ??
    (options.ui
      ? singleQuery
        ? SIMILAR_EXACT_LIMIT
        : SIMILAR_HYBRID_LIMIT
      : SIMILAR_DEFAULT_LIMIT)
  const candidates: AdSummary[] = []
  const evidenceKeys = new Map<number, Set<string>>()
  const evidenceTiers = new Map<number, Set<number>>()

  for (const tier of plan.tiers) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded hybrid preset queries (max 4) merge deterministically
    const result = await searchAds(searchStateToParams(tier.search))
    const priceConstrained = tier.priceFrom !== null || tier.priceTo !== null
    const rows = [...result.organic, ...result.promoted]
    for (const row of rows) {
      if (priceConstrained) {
        const rowPriceEur = comparablePriceEur(row.price)
        if (rowPriceEur === null) continue
        if (tier.priceFrom !== null && rowPriceEur < tier.priceFrom) continue
        if (tier.priceTo !== null && rowPriceEur > tier.priceTo) continue
      }
      candidates.push(row)
      let keys = evidenceKeys.get(row.id)
      if (!keys) {
        keys = new Set()
        evidenceKeys.set(row.id, keys)
      }
      for (const key of tier.selected) keys.add(key)
      let hitTiers = evidenceTiers.get(row.id)
      if (!hitTiers) {
        hitTiers = new Set()
        evidenceTiers.set(row.id, hitTiers)
      }
      hitTiers.add(tier.tierIndex)
    }
  }

  const evidence = new Map<number, { keys: string[]; queryHits: number }>()
  for (const [id, keys] of evidenceKeys) {
    evidence.set(id, {
      keys: mapped.filter((entry) => keys.has(entry.key)).map((entry) => entry.key),
      queryHits: evidenceTiers.get(id)?.size ?? 0,
    })
  }
  const ranked = dedupeAndRankSimilarCandidates(ad, candidates, mapped, limit, evidence)
  const matches: Record<string, string[]> = {}
  for (const item of ranked) {
    matches[String(item.id)] = evidence.get(item.id)?.keys ?? []
  }

  const selected = manual
    ? firstTier.selected
    : mapped
        .filter((entry) => plan.tiers.some((tier) => tier.selected.includes(entry.key)))
        .map((entry) => entry.key)
  const priceBand =
    firstTier.priceFrom !== null && firstTier.priceTo !== null
      ? { from: firstTier.priceFrom, to: firstTier.priceTo }
      : null

  return {
    items: ranked,
    choices,
    selected,
    search: singleQuery ? firstTier.search : null,
    matches,
    priceBand,
  }
}

/**
 * Shared structured similar-ads matching (same-model progressive specs,
 * deterministic relevance, dedupe/source exclusion) used by the public
 * `getSimilarAds` API while preserving its signature and [] fallback.
 */
export async function getSimilarAds(ad: AdDetail, limit = 6): Promise<AdSummary[]> {
  try {
    const result = await computeSimilarAdsForAd(ad, { mode: 'auto', limit })
    return result.items
  } catch (error) {
    logSimilarAdsError(ad.id, error)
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

export interface SimilarAdsForIdInput {
  id: number
  mode?: SimilarMode
  selected?: string[]
}

/**
 * Deferred ad-page similar-ads payload: multi-query hybrid presets merge up to
 * 4 bounded searches, rank with verified query evidence and return up to 24
 * items for local 8-at-a-time reveal (no single search link). Single-query
 * plans (exact selections, price mode and other one-query presets) return up to
 * 8 items with their search state.
 */
export async function getSimilarAdsForIdData(
  input: SimilarAdsForIdInput,
): Promise<SimilarAdsDataResult> {
  if (!Number.isInteger(input.id) || input.id <= 0) return emptySimilarAdsData()
  try {
    const ad = await getAdById(input.id)
    if (!ad) return emptySimilarAdsData()
    return await computeSimilarAdsForAd(ad, {
      ...(input.mode ? { mode: input.mode } : {}),
      ...(input.selected !== undefined ? { selected: input.selected } : {}),
      ui: true,
    })
  } catch (error) {
    logSimilarAdsError(input.id, error)
    // oxlint-disable-next-line eslint/preserve-caught-error -- client gets a generic retryable message; upstream details must not leak
    throw new Error(SIMILAR_ADS_ERROR_MESSAGE)
  }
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
      result: SearchHubResult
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
    result: toHubSearchResult(result),
    filterSchema,
    category,
  }
}

export interface CategoryHubSearchData {
  result: SearchHubResult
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
  return { result: toHubSearchResult(result), taxonomy, state }
}
