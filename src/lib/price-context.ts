import type { AdDetail, AdSpec, AdSummary } from './domain'

export type ComparableLevel = 'model' | 'brand' | 'category'

export interface ComparableFields {
  category: string
  brand?: string
  model?: string
  year?: number
  level: ComparableLevel
}

export interface PriceStats {
  sampleSize: number
  min: number
  median: number
  max: number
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

/**
 * Builds summary statistics from positive finite EUR prices. The median of an
 * even-sized sample is rounded to the nearest whole currency unit so display
 * values stay deterministic across locales; min/max keep their source values.
 */
export function summarizePrices(prices: readonly number[]): PriceStats | null {
  const sorted = prices
    .filter((price) => Number.isFinite(price) && price > 0)
    .toSorted((left, right) => left - right)
  if (sorted.length === 0) return null

  const middle = Math.floor(sorted.length / 2)
  let median: number
  if (sorted.length % 2 === 1) {
    median = sorted[middle] ?? 0
  } else {
    median = Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2)
  }

  return {
    sampleSize: sorted.length,
    min: sorted[0] ?? 0,
    median,
    max: sorted[sorted.length - 1] ?? 0,
    currency: 'EUR',
  }
}

export function pricePosition(adPrice: number, stats: PriceStats): PricePosition {
  if (!Number.isFinite(adPrice) || stats.median <= 0) return 'around'
  if (adPrice < stats.median * (1 - PRICE_POSITION_BAND)) return 'below'
  if (adPrice > stats.median * (1 + PRICE_POSITION_BAND)) return 'above'
  return 'around'
}

/**
 * Keeps fixed, positive, finite EUR prices from comparable listings, skipping
 * the ad being evaluated and duplicate ad ids while preserving input order.
 */
export function pickComparablePrices(items: readonly AdSummary[], excludeId: number): number[] {
  const prices: number[] = []
  const seen = new Set<number>()
  for (const item of items) {
    if (item.id === excludeId || seen.has(item.id)) continue
    const { kind, currency, amount } = item.price
    if (kind !== 'fixed' || currency !== 'EUR') continue
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) continue
    seen.add(item.id)
    prices.push(amount)
  }
  return prices
}
