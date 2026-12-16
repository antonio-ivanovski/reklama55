import type { AdSummary, SearchResult, SearchSourceParams } from '#/lib/domain'
import {
  sanitizeFiltersWithSchema,
  type FilterOption,
  type FilterSchema,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { summarizePrices } from '#/lib/price-analysis'
import {
  collectComparablePrices,
  type ComparableCriterion,
  type PriceStats,
} from '#/lib/price-context'
import {
  PRICE_GUIDE_YEAR_BANDS,
  foldPriceGuideText,
  resolvePriceGuide,
  type PriceGuideAvailableData,
  type PriceGuideData,
  type PriceGuideSeed,
  type PriceGuideUnavailableData,
  type PriceGuideUnavailableReason,
  type PriceGuideYearBandData,
} from '#/lib/price-guides'
import {
  FILTER_KEY_PATTERN,
  buildSearchQueryString,
  type SearchUrlState,
} from '#/lib/search-params'
import { visibleSearchAds } from '#/lib/seo'
import { cachedJson } from '#/server/cache.server'

import { getFilterSchema } from './filters.server'
import {
  MAX_COMPARABLE_PRICES,
  MAX_PAGES_PER_TIER,
  MAX_SAMPLE_PAGE,
  MIN_SAMPLE_SIZE,
  buildSamplePages,
  capComparablePrices,
} from './price-context.server'
import { searchAds } from './search.server'

export const PRICE_GUIDE_ENGINE_VERSION = 1
export const PRICE_GUIDE_TTL_SECONDS = 3600
export const PRICE_GUIDE_MAX_PAGES_PER_COHORT = MAX_PAGES_PER_TIER
export const PRICE_GUIDE_MAX_SAMPLE_PAGE = MAX_SAMPLE_PAGE
export const PRICE_GUIDE_MAX_COMPARABLE_PRICES = MAX_COMPARABLE_PRICES
export const PRICE_GUIDE_MAX_ACTIVE_LISTINGS = 6
/** Upper bound: 3 overall sample pages + 1 active page + 4 bands × 3 pages. */
export const PRICE_GUIDE_MAX_SEARCH_CALLS = 16

export type PriceGuideSearch = (params: SearchSourceParams) => Promise<SearchResult>
export type PriceGuideSchemaLoader = (categoryId: number) => Promise<FilterSchema>

export type {
  PriceGuideAvailableData,
  PriceGuideData,
  PriceGuideUnavailableData,
  PriceGuideUnavailableReason,
  PriceGuideYearBandData,
}

export interface ResolvedPriceGuideModel {
  filters: Record<string, string>
  criteria: ComparableCriterion[]
  modelValue: string
}

const YEAR_LABEL_PATTERN = /година|\byear\b/i
const YEAR_PROPERTY_ID = 33
const BRAND_PROPERTY_ID = 31
const MODEL_PROPERTY_ID = 32

function findSelectControl(
  schema: FilterSchema,
  key: string,
  propertyId: number,
): SelectFilterControl | undefined {
  const byKey = schema.controls.find(
    (control): control is SelectFilterControl => control.kind === 'select' && control.key === key,
  )
  if (byKey) return byKey
  return schema.controls.find(
    (control): control is SelectFilterControl =>
      control.kind === 'select' && control.propertyId === propertyId,
  )
}

function findYearRangeControl(schema: FilterSchema): RangeFilterControl | undefined {
  return schema.controls.find((control): control is RangeFilterControl => {
    if (control.kind !== 'range') return false
    if (control.propertyId === YEAR_PROPERTY_ID) return true
    return YEAR_LABEL_PATTERN.test(`${control.label} ${control.labelEn ?? ''}`)
  })
}

function selectCriterion(
  control: { key: string; label: string; labelEn?: string },
  option: FilterOption,
): ComparableCriterion {
  return {
    key: control.key,
    label: control.label,
    ...(control.labelEn ? { labelEn: control.labelEn } : {}),
    value: option.label,
    ...(option.labelEn ? { valueEn: option.labelEn } : {}),
  }
}

/**
 * Resolves the guide's brand option and alias-matched model option from the
 * live category filter schema. Model options must be parented to the seed's
 * brand value when the control carries parent references. Returns null when
 * anything is missing or fails schema sanitization, so no search is issued.
 */
export function resolvePriceGuideModel(
  seed: PriceGuideSeed,
  schema: FilterSchema,
): ResolvedPriceGuideModel | null {
  const brandControl = findSelectControl(schema, seed.brandFilterKey, BRAND_PROPERTY_ID)
  if (!brandControl) return null
  const brandOption = brandControl.options.find((option) => option.value === seed.brandValue)
  if (!brandOption) return null

  const modelControl = findSelectControl(schema, seed.modelControlKey, MODEL_PROPERTY_ID)
  if (!modelControl) return null
  const hasParentValues = modelControl.options.some((option) => option.parentValue !== undefined)
  const candidates = hasParentValues
    ? modelControl.options.filter((option) => option.parentValue === seed.brandValue)
    : modelControl.options

  let modelOption: FilterOption | null = null
  for (const alias of seed.modelLabels) {
    const target = foldPriceGuideText(alias)
    if (!target) continue
    const match = candidates.find((option) => {
      if (foldPriceGuideText(option.label) === target) return true
      return option.labelEn ? foldPriceGuideText(option.labelEn) === target : false
    })
    if (match) {
      modelOption = match
      break
    }
  }
  if (!modelOption) return null

  const rawFilters: Record<string, string> = {}
  rawFilters[brandControl.key] = brandOption.value
  rawFilters[modelControl.key] = modelOption.value
  const clean = sanitizeFiltersWithSchema(rawFilters, schema)
  for (const [key, value] of Object.entries(rawFilters)) {
    if (clean[key] !== value) return null
  }

  return {
    filters: clean,
    criteria: [
      selectCriterion(brandControl, brandOption),
      selectCriterion(modelControl, modelOption),
    ],
    modelValue: modelOption.value,
  }
}

function cohortBaseParams(
  categoryId: number,
  filters: Record<string, string>,
  sort: 'newest' | 'price_asc',
): Omit<SearchSourceParams, 'page'> {
  return {
    q: '',
    categoryId,
    cityId: null,
    priceFrom: null,
    priceTo: null,
    sort,
    filters: { ...filters },
  }
}

async function samplePriceStats(
  categoryId: number,
  filters: Record<string, string>,
  search: PriceGuideSearch,
): Promise<PriceStats | null> {
  const base = cohortBaseParams(categoryId, filters, 'price_asc')
  const seenIds = new Set<number>()
  const prices: number[] = []
  const collect = (result: SearchResult): void => {
    prices.push(...collectComparablePrices(result.items, 0, seenIds))
  }
  const first = await search({ ...base, page: 1 })
  collect(first)
  if (first.totalPages > 1) {
    const extraPages = buildSamplePages(first.totalPages).filter((page) => page !== 1)
    for (const page of extraPages) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded at two extra sampled pages per cohort
      const next = await search({ ...base, page })
      collect(next)
    }
  }
  const capped = capComparablePrices(prices, PRICE_GUIDE_MAX_COMPARABLE_PRICES)
  const stats = summarizePrices(capped)
  if (!stats || stats.sampleSize < MIN_SAMPLE_SIZE) return null
  return stats
}

function yearBandFilters(
  schema: FilterSchema,
  baseFilters: Record<string, string>,
  yearControl: RangeFilterControl,
  band: { from: number; to: number },
): Record<string, string> | null {
  const raw: Record<string, string> = {
    ...baseFilters,
    [yearControl.fromKey]: String(band.from),
    [yearControl.toKey]: String(band.to),
  }
  const clean = sanitizeFiltersWithSchema(raw, schema)
  for (const [key, value] of Object.entries(baseFilters)) {
    if (clean[key] !== value) return null
  }
  if (clean[yearControl.fromKey] !== String(band.from)) return null
  if (clean[yearControl.toKey] !== String(band.to)) return null
  return clean
}

function logPriceGuideFailure(seed: PriceGuideSeed, stage: string, error: unknown): void {
  console.error(
    JSON.stringify({
      message: 'price guide failed',
      slug: seed.slug,
      stage,
      errorName: error instanceof Error ? error.name : typeof error,
    }),
  )
}

function isPropertyFilterKey(key: string): key is `f${string}` {
  return FILTER_KEY_PATTERN.test(key)
}

/**
 * Computes one static price guide from live schema/search deps. Upstream calls
 * are bounded: one schema load (cached 24h), up to three price-sorted pages for
 * the overall model cohort, at most 16 search calls total (overall 3 + active 1
 * + four year bands × up to 3 sampled pages). Missing model/option or schema
 * failures return unavailable before any search; band failures are skipped.
 */
export async function computePriceGuideData(
  seed: PriceGuideSeed,
  search: PriceGuideSearch,
  loadSchema: PriceGuideSchemaLoader = getFilterSchema,
): Promise<PriceGuideData> {
  let schema: FilterSchema
  try {
    schema = await loadSchema(seed.categoryId)
  } catch (error) {
    logPriceGuideFailure(seed, 'schema', error)
    return { available: false, reason: 'upstream-unavailable' }
  }

  const model = resolvePriceGuideModel(seed, schema)
  if (!model) return { available: false, reason: 'model-unavailable' }

  let stats: PriceStats | null
  try {
    stats = await samplePriceStats(seed.categoryId, model.filters, search)
  } catch (error) {
    logPriceGuideFailure(seed, 'overall', error)
    return { available: false, reason: 'upstream-unavailable' }
  }

  let activeListings: AdSummary[] = []
  let activeListingsUnavailable = false
  let sourceTotal = 0
  try {
    const activeResult = await search({
      ...cohortBaseParams(seed.categoryId, model.filters, 'newest'),
      page: 1,
    })
    activeListings = visibleSearchAds(activeResult, PRICE_GUIDE_MAX_ACTIVE_LISTINGS)
    sourceTotal = Number.isFinite(activeResult.total)
      ? Math.max(0, Math.trunc(activeResult.total))
      : 0
  } catch (error) {
    logPriceGuideFailure(seed, 'active', error)
    activeListingsUnavailable = true
  }

  const yearControl = findYearRangeControl(schema)
  let yearBands: PriceGuideYearBandData[] = []
  if (yearControl) {
    const bandResults = await Promise.all(
      PRICE_GUIDE_YEAR_BANDS.map(async (band): Promise<PriceGuideYearBandData | null> => {
        const filters = yearBandFilters(schema, model.filters, yearControl, band)
        if (!filters) return null
        try {
          const bandStats = await samplePriceStats(seed.categoryId, filters, search)
          if (!bandStats) return null
          return {
            key: band.key,
            label: band.label,
            labelEn: band.labelEn,
            from: band.from,
            to: band.to,
            stats: bandStats,
          }
        } catch (error) {
          logPriceGuideFailure(seed, `band:${band.key}`, error)
          return null
        }
      }),
    )
    yearBands = bandResults.filter((entry): entry is PriceGuideYearBandData => entry !== null)
  }

  const searchState: SearchUrlState = { cat: seed.categoryId }
  for (const [key, value] of Object.entries(model.filters)) {
    if (isPropertyFilterKey(key)) searchState[key] = value
  }

  return {
    available: true,
    seed,
    filters: { ...model.filters },
    criteria: model.criteria,
    stats,
    yearBands,
    activeListings,
    activeListingsUnavailable,
    sourceTotal,
    searchState,
    searchQuery: buildSearchQueryString(searchState),
  }
}

export function priceGuideCacheKey(seed: Pick<PriceGuideSeed, 'slug'>): string {
  return `price-guide:v${PRICE_GUIDE_ENGINE_VERSION}:${seed.slug}`
}

export async function getPriceGuideData(seed: PriceGuideSeed): Promise<PriceGuideData> {
  return cachedJson(priceGuideCacheKey(seed), PRICE_GUIDE_TTL_SECONDS, () =>
    computePriceGuideData(seed, searchAds, getFilterSchema),
  )
}

/**
 * Resolves a slug against the static registry before any cache/upstream work.
 * Unknown slugs never compute or call upstream; they return `unknown-guide`.
 */
export async function getPriceGuideForSlug(slug: string): Promise<PriceGuideData> {
  const seed = resolvePriceGuide(slug)
  if (!seed) return { available: false, reason: 'unknown-guide' }
  return getPriceGuideData(seed)
}
