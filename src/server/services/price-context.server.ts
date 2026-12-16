import type { AdDetail, AdSummary, SearchResult, SearchSourceParams } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import { parseAreaSqm } from '#/lib/listing-facts'
import {
  assessPriceReliability,
  reliabilityFencesFromStats,
  summarizePrices,
} from '#/lib/price-analysis'
import {
  planComparableCohorts,
  type ComparablePlan,
  type ComparableRegressionPlan,
  type ComparableTier,
} from '#/lib/price-cohorts'
import {
  collectComparablePrices,
  pricePosition,
  type AdPriceContext,
  type ComparableCriterion,
  type ComparableFields,
  type PriceStats,
} from '#/lib/price-context'
import {
  estimateCarPriceRegression,
  estimatePropertyPriceRegression,
  parseMileageKm,
  parseVehicleYearFromSpecs,
  MAX_REGRESSION_SAMPLE,
  MIN_REGRESSION_SAMPLES,
  type RegressionPriceEstimate,
} from '#/lib/price-model'
import { comparablePriceEur } from '#/lib/search-stream'
import { cachedJson } from '#/server/cache.server'

import { getFilterSchema } from './filters.server'
import { searchAds } from './search.server'

export const PRICE_CONTEXT_TTL_SECONDS = 3600
/** Minimum comparable listings (after outlier trimming) required for a cohort. */
export const MIN_SAMPLE_SIZE = 4
/** Bounded stratified sample: first, middle and last price-sorted pages. */
export const MAX_PAGES_PER_TIER = 3
export const MAX_SAMPLE_PAGE = 500
export const MAX_COMPARABLE_PRICES = 60
export const MAX_REGRESSION_SAMPLES = MAX_REGRESSION_SAMPLE
export const PRICE_CONTEXT_ENGINE_VERSION = 2

export type PriceContextSearch = (params: SearchSourceParams) => Promise<SearchResult>
export type PriceContextSchemaLoader = (categoryId: number) => Promise<FilterSchema>

function buildSamplePages(totalPages: number): number[] {
  if (!Number.isFinite(totalPages) || totalPages < 1) return [1]
  const last = Math.min(Math.trunc(totalPages), MAX_SAMPLE_PAGE)
  if (last <= 1) return [1]
  const mid = Math.ceil(last / 2)
  return [...new Set([1, mid, last])].toSorted((left, right) => left - right)
}

export { buildSamplePages }

/** Keeps at most `max` prices evenly spread across the sorted collected sample. */
export function capComparablePrices(
  prices: readonly number[],
  max = MAX_COMPARABLE_PRICES,
): number[] {
  const sorted = prices.toSorted((left, right) => left - right)
  if (sorted.length <= max) return sorted
  if (max <= 0) return []
  if (max === 1) return sorted[0] === undefined ? [] : [sorted[0]]
  const picked: number[] = []
  for (let index = 0; index < max; index += 1) {
    const sourceIndex = Math.round((index * (sorted.length - 1)) / (max - 1))
    const value = sorted[sourceIndex]
    if (value !== undefined) picked.push(value)
  }
  return picked
}

interface RegressionEntry {
  item: AdSummary
  price: number
}

function capRegressionEntries(
  entries: readonly RegressionEntry[],
  max = MAX_REGRESSION_SAMPLES,
): RegressionEntry[] {
  const sorted = entries.toSorted(
    (left, right) => left.price - right.price || left.item.id - right.item.id,
  )
  if (sorted.length <= max) return sorted
  if (max <= 0) return []
  if (max === 1) {
    const first = sorted[0]
    return first ? [first] : []
  }
  const picked: RegressionEntry[] = []
  for (let index = 0; index < max; index += 1) {
    const sourceIndex = Math.round((index * (sorted.length - 1)) / (max - 1))
    const entry = sorted[sourceIndex]
    if (entry) picked.push(entry)
  }
  return picked
}

function tierBaseParams(
  categoryId: number,
  tier: ComparableTier,
): Omit<SearchSourceParams, 'page'> {
  return {
    q: '',
    categoryId,
    cityId: tier.cityId ?? null,
    priceFrom: null,
    priceTo: null,
    sort: 'price_asc',
    filters: { ...tier.filters },
  }
}

async function sampleTierPrices(
  adId: number,
  categoryId: number,
  tier: ComparableTier,
  search: PriceContextSearch,
): Promise<number[]> {
  const prices: number[] = []
  const seenIds = new Set<number>()
  const baseParams = tierBaseParams(categoryId, tier)
  const collect = (result: SearchResult): void => {
    prices.push(...collectComparablePrices(result.items, adId, seenIds))
  }
  const first = await search({ ...baseParams, page: 1 })
  collect(first)
  if (first.totalPages > 1) {
    const extraPages = buildSamplePages(first.totalPages).filter((page) => page !== 1)
    for (const page of extraPages) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded at two extra sampled pages per tier
      const next = await search({ ...baseParams, page })
      collect(next)
    }
  }
  return capComparablePrices(prices)
}

async function sampleRegressionEntries(
  input: {
    categoryId: number
    filters: Record<string, string>
    cityId: number | null
    excludeId: number
  },
  search: PriceContextSearch,
): Promise<RegressionEntry[]> {
  const seenIds = new Set<number>()
  const entries: RegressionEntry[] = []
  const baseParams: Omit<SearchSourceParams, 'page'> = {
    q: '',
    categoryId: input.categoryId,
    cityId: input.cityId,
    priceFrom: null,
    priceTo: null,
    sort: 'price_asc',
    filters: { ...input.filters },
  }
  const collect = (result: SearchResult): void => {
    for (const item of result.items) {
      if (item.id === input.excludeId || seenIds.has(item.id)) continue
      const price = comparablePriceEur(item.price)
      if (price === null) continue
      seenIds.add(item.id)
      entries.push({ item, price })
    }
  }
  const first = await search({ ...baseParams, page: 1 })
  collect(first)
  if (first.totalPages > 1) {
    const extraPages = buildSamplePages(first.totalPages).filter((page) => page !== 1)
    for (const page of extraPages) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded at two extra sampled pages per broad regression search
      const next = await search({ ...baseParams, page })
      collect(next)
    }
  }
  return capRegressionEntries(entries)
}

function buildComparableForTier(plan: ComparablePlan, tier: ComparableTier): ComparableFields {
  const { metadata } = plan
  return {
    category: metadata.category,
    ...(metadata.brand ? { brand: metadata.brand } : {}),
    ...(metadata.model ? { model: metadata.model } : {}),
    ...(metadata.year != null ? { year: metadata.year } : {}),
    ...(tier.yearRange ? { yearRange: tier.yearRange } : {}),
    level: plan.level,
    criteria: tier.criteria,
    filters: { ...tier.filters },
    ...(tier.cityId != null ? { cityId: tier.cityId } : {}),
    ...(tier.cityName ? { cityName: tier.cityName } : {}),
  }
}

function buildCohortContext(
  adPrice: number,
  categoryId: number,
  plan: ComparablePlan,
  tier: ComparableTier,
  stats: PriceStats,
): AdPriceContext {
  const reliability = assessPriceReliability(adPrice, reliabilityFencesFromStats(stats))
  return {
    ...stats,
    categoryId,
    comparable: buildComparableForTier(plan, tier),
    adPrice,
    position: pricePosition(adPrice, stats),
    reliability,
    basis: 'cohort',
  }
}

interface RegressionStrategy {
  cityId: number | null
  cityName?: string
  criteria: ComparableCriterion[]
}

function regressionFeatureCriteria(regression: ComparableRegressionPlan): ComparableCriterion[] {
  const criteria: ComparableCriterion[] = []
  if (regression.kind === 'car') {
    if (regression.targetYear != null) {
      criteria.push({
        key: 'feature:year',
        label: 'Година',
        labelEn: 'Year',
        value: String(regression.targetYear),
      })
    }
    if (regression.targetMileageKm != null) {
      criteria.push({
        key: 'feature:mileage',
        label: 'Километри',
        labelEn: 'Mileage',
        value: `${regression.targetMileageKm} km`,
      })
    }
  } else if (regression.targetAreaSqm != null) {
    const area = String(Number(regression.targetAreaSqm.toFixed(1)))
    criteria.push({
      key: 'feature:area',
      label: 'Површина',
      labelEn: 'Area',
      value: `${area} m²`,
    })
  }
  return criteria
}

function regressionTargetsValid(regression: ComparableRegressionPlan): boolean {
  if (regression.kind === 'car') {
    return regression.targetYear != null && regression.targetMileageKm != null
  }
  return regression.targetAreaSqm != null
}

function buildRegressionContext(
  adPrice: number,
  categoryId: number,
  plan: ComparablePlan,
  regression: ComparableRegressionPlan,
  strategy: RegressionStrategy,
  estimate: RegressionPriceEstimate,
): AdPriceContext {
  const stats: PriceStats = {
    sampleSize: estimate.sampleSize,
    min: estimate.min,
    median: estimate.median,
    max: estimate.max,
    typicalLow: estimate.typicalLow,
    typicalHigh: estimate.typicalHigh,
    currency: 'EUR',
  }
  const comparable: ComparableFields = {
    category: plan.metadata.category,
    ...(plan.metadata.brand ? { brand: plan.metadata.brand } : {}),
    ...(plan.metadata.model ? { model: plan.metadata.model } : {}),
    ...(plan.metadata.year != null ? { year: plan.metadata.year } : {}),
    level: plan.level,
    criteria: [
      ...regression.criteria,
      ...strategy.criteria,
      ...regressionFeatureCriteria(regression),
    ],
    filters: { ...regression.filters },
    ...(strategy.cityId != null ? { cityId: strategy.cityId } : {}),
    ...(strategy.cityName ? { cityName: strategy.cityName } : {}),
  }
  return {
    ...stats,
    categoryId,
    comparable,
    adPrice,
    position: pricePosition(adPrice, stats),
    reliability: assessPriceReliability(adPrice, reliabilityFencesFromStats(stats)),
    basis: 'model-regression',
  }
}

async function computeRegressionContext(
  ad: AdDetail,
  adPrice: number,
  categoryId: number,
  plan: ComparablePlan,
  search: PriceContextSearch,
): Promise<AdPriceContext | null> {
  const regression = plan.regression
  if (!regression || !regressionTargetsValid(regression)) return null
  const strategies: RegressionStrategy[] = []
  if (regression.kind === 'property' && regression.city) {
    strategies.push({
      cityId: regression.city.id,
      cityName: regression.city.name,
      criteria: [regression.city.criterion],
    })
  }
  strategies.push({ cityId: null, criteria: [] })

  for (const strategy of strategies) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- bounded regression strategies (city then category fallback)
    const entries = await sampleRegressionEntries(
      {
        categoryId,
        filters: regression.filters,
        cityId: strategy.cityId,
        excludeId: ad.id,
      },
      search,
    )
    if (entries.length < MIN_REGRESSION_SAMPLES) continue
    let estimate: RegressionPriceEstimate | null
    if (regression.kind === 'car') {
      const samples = entries.map((entry) => ({
        price: entry.price,
        year: parseVehicleYearFromSpecs(entry.item.specs),
        mileageKm: parseMileageKm(entry.item.specs),
      }))
      estimate = estimateCarPriceRegression(samples, {
        year: regression.targetYear ?? null,
        mileageKm: regression.targetMileageKm ?? null,
      })
    } else {
      const samples = entries.map((entry) => ({
        price: entry.price,
        areaSqm: parseAreaSqm(entry.item.specs),
      }))
      estimate = estimatePropertyPriceRegression(samples, {
        areaSqm: regression.targetAreaSqm ?? null,
      })
    }
    if (estimate)
      return buildRegressionContext(adPrice, categoryId, plan, regression, strategy, estimate)
  }
  return null
}

/**
 * Computes structured comparable price context for an ad. Fixed EUR and pegged
 * MKD prices are supported (converted to EUR for stats/adPrice). Tiers come
 * from the structured profile and stop at the first cohort with at least
 * MIN_SAMPLE_SIZE non-outlier comparables; sparse car/property cohorts may fall
 * back to robust model-level regression. The target ad and duplicate/invalid
 * prices are excluded; searches are sequential and bounded.
 */
export async function computePriceContext(
  ad: AdDetail,
  search: PriceContextSearch,
  loadSchema: PriceContextSchemaLoader = getFilterSchema,
): Promise<AdPriceContext | null> {
  const categoryId = ad.categoryId
  if (categoryId == null || !Number.isInteger(categoryId) || categoryId <= 0) return null
  const adPrice = comparablePriceEur(ad.price)
  if (adPrice === null) return null

  const schema = await loadSchema(categoryId)
  const plan = planComparableCohorts(ad, schema)
  if (!plan) return null

  for (const tier of plan.tiers) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- tiers run sequentially so later tiers only load when an earlier tier has fewer than 4 comparables
    const prices = await sampleTierPrices(ad.id, categoryId, tier, search)
    const stats = summarizePrices(prices)
    if (!stats || stats.sampleSize < MIN_SAMPLE_SIZE) continue
    return buildCohortContext(adPrice, categoryId, plan, tier, stats)
  }

  if (plan.regression) {
    return computeRegressionContext(ad, adPrice, categoryId, plan, search)
  }
  return null
}

export function priceContextCacheKey(ad: Pick<AdDetail, 'id' | 'price'>): string {
  const amountKey = ad.price.amount == null ? 'none' : String(ad.price.amount)
  return `price-context:v${PRICE_CONTEXT_ENGINE_VERSION}:${ad.id}:${ad.price.currency}:${amountKey}`
}

export async function getPriceContextForAd(ad: AdDetail): Promise<AdPriceContext | null> {
  return cachedJson(priceContextCacheKey(ad), PRICE_CONTEXT_TTL_SECONDS, () =>
    computePriceContext(ad, searchAds, getFilterSchema),
  )
}
