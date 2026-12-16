import type { AdDetail, AdSpec, AdSummary } from './domain'
import { comparablePriceEur } from './search-stream'

export type ComparableLevel = 'model' | 'property' | 'electronics' | 'generic'

export type PriceContextBasis = 'cohort' | 'model-regression'

export type PriceReliability = 'ok' | 'suspicious-low' | 'suspicious-high'

export interface ComparableCriterion {
  /** Filter key (e.g. f31, f33_from) or synthesized feature key (e.g. feature:year). */
  key: string
  label: string
  labelEn?: string
  value: string
  valueEn?: string
}

export interface ComparableYearRange {
  from: number
  to: number
}

export interface ComparableFields {
  category: string
  brand?: string
  model?: string
  year?: number
  yearRange?: ComparableYearRange
  level: ComparableLevel
  /** Structured constraints applied to the comparable cohort, in display order. */
  criteria: ComparableCriterion[]
  /** Raw schema-validated filter map used for search links and reproducible queries. */
  filters: Record<string, string>
  cityId?: number
  cityName?: string
}

export interface PriceStats {
  sampleSize: number
  min: number
  median: number
  max: number
  typicalLow: number
  typicalHigh: number
  currency: 'EUR'
}

/**
 * Price position relative to the comparable median. Listings within ±10% of
 * the median count as `around`; outside that band they are `below` or `above`.
 */
export type PricePosition = 'below' | 'around' | 'above'

export const PRICE_POSITION_BAND = 0.1

export interface AdPriceContext extends PriceStats {
  categoryId: number
  comparable: ComparableFields
  adPrice: number
  position: PricePosition
  /**
   * Reliability of the current ad price against conservative cohort/model
   * analysis fences. `suspicious-*` must not be presented as a fair-price
   * claim; the ad-page card hides it and agents/API/MCP must warn.
   */
  reliability: PriceReliability
  basis: PriceContextBasis
}

export interface ExtractedComparableFields {
  category: string
  brand?: string
  model?: string
  year?: number
}

const BRAND_PROPERTY_IDS = [31]
const MODEL_PROPERTY_IDS = [32]
const YEAR_PROPERTY_IDS = [33]

const BRAND_LABEL_PATTERN = /марка|brand/i
const MODEL_LABEL_PATTERN = /модел|model/i
const YEAR_LABEL_PATTERN = /година|year/i

function readSpecValue(
  specs: readonly AdSpec[],
  propertyIds: readonly number[],
  labelPattern: RegExp,
): string | undefined {
  for (const spec of specs) {
    const byPropertyId = spec.propertyId != null && propertyIds.includes(spec.propertyId)
    if (!byPropertyId && !labelPattern.test(spec.label)) continue
    const value = spec.value.trim()
    if (value) return value
  }
  return undefined
}

function parseYear(value: string | undefined): number | undefined {
  if (!value) return undefined
  const match = /\b(\d{4})\b/.exec(value)
  const raw = match?.[1]
  if (!raw) return undefined
  const year = Number(raw)
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return undefined
  return year
}

export function extractComparableFields(
  ad: Pick<AdDetail, 'specs' | 'categoryName' | 'categoryText'>,
): ExtractedComparableFields {
  const category = ad.categoryName?.trim() || ad.categoryText?.trim() || ''
  const brand = readSpecValue(ad.specs, BRAND_PROPERTY_IDS, BRAND_LABEL_PATTERN)
  const model = readSpecValue(ad.specs, MODEL_PROPERTY_IDS, MODEL_LABEL_PATTERN)
  const year = parseYear(readSpecValue(ad.specs, YEAR_PROPERTY_IDS, YEAR_LABEL_PATTERN))

  return {
    category,
    ...(brand ? { brand } : {}),
    ...(model ? { model } : {}),
    ...(year != null ? { year } : {}),
  }
}

export function pricePosition(adPrice: number, stats: Pick<PriceStats, 'median'>): PricePosition {
  if (!Number.isFinite(adPrice) || stats.median <= 0) return 'around'
  if (adPrice < stats.median * (1 - PRICE_POSITION_BAND)) return 'below'
  if (adPrice > stats.median * (1 + PRICE_POSITION_BAND)) return 'above'
  return 'around'
}

/**
 * Collects fixed comparable prices from search results in EUR (pegged MKD is
 * converted, USD/UNKNOWN/negotiable/invalid amounts are skipped), excluding
 * the evaluated ad and duplicate ids. `seenIds` is shared across pages/tiers.
 */
export function collectComparablePrices(
  items: readonly AdSummary[],
  excludeId: number,
  seenIds: Set<number>,
): number[] {
  const prices: number[] = []
  for (const item of items) {
    if (item.id === excludeId || seenIds.has(item.id)) continue
    const price = comparablePriceEur(item.price)
    if (price === null) continue
    seenIds.add(item.id)
    prices.push(price)
  }
  return prices
}

/**
 * Convenience wrapper for one page of results. Keeps comparable EUR prices
 * (including converted pegged MKD) and skips duplicates within the input order.
 */
export function pickComparablePrices(items: readonly AdSummary[], excludeId: number): number[] {
  return collectComparablePrices(items, excludeId, new Set())
}
