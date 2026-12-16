import type { DisplayCurrency } from './currency'
import { convertCurrencyAmount } from './currency'
import type { AdSpec, AdSummary, CurrencyCode, Locale } from './domain'
import { formatNumber } from './format'

/** Category ids treated as property listings for price-per-m² context. */
export const PROPERTY_CATEGORY_IDS: ReadonlySet<number> = new Set([
  157, 158, 159, 160, 161, 167, 168, 170, 172, 173, 174, 175, 176, 177, 2441,
])

const AREA_LABEL_PATTERN = /површин|квадратур|изградена|\barea\b|m²|m2/i
const AREA_STRING_PATTERN = /(\d+(?:[.,]\d+)*)\s*(?:m²|m2|м²|квадрати)/i

export const MIN_AREA_SQM = 5
export const MAX_AREA_SQM = 100_000
const DAY_MS = 86_400_000

function parseAreaToken(token: string): number | null {
  const hasComma = token.includes(',')
  const hasDot = token.includes('.')
  let normalized: string
  if (hasComma && hasDot) {
    const lastComma = token.lastIndexOf(',')
    const lastDot = token.lastIndexOf('.')
    normalized =
      lastComma > lastDot
        ? token.replaceAll('.', '').replaceAll(',', '.')
        : token.replaceAll(',', '')
  } else if (hasComma || hasDot) {
    const separator = hasComma ? ',' : '.'
    const parts = token.split(separator)
    if (parts.length === 2 && parts[1]?.length === 3 && (parts[0]?.length ?? 0) <= 3) {
      // e.g. "1.200" or "1,200" is a thousands-separated value, not 1.2.
      normalized = parts.join('')
    } else if (parts.length > 2) {
      normalized = parts.join('')
    } else {
      normalized = parts.join('.')
    }
  } else {
    normalized = token
  }
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function isPlausibleArea(value: number | null): value is number {
  return value !== null && value >= MIN_AREA_SQM && value <= MAX_AREA_SQM
}

function areaFromValue(raw: string): number | null {
  const match = raw.match(/\d+(?:[.,]\d+)*/)
  if (!match?.[0]) return null
  const value = parseAreaToken(match[0])
  return isPlausibleArea(value) ? value : null
}

/**
 * Extracts a plausible living/built area in m² from detail specs (label match)
 * or fallback string specs (value with m²/m2/квадрати). Returns null when no
 * credible area is present.
 */
export function parseAreaSqm(specs: string[], detailSpecs?: AdSpec[]): number | null {
  if (detailSpecs) {
    for (const spec of detailSpecs) {
      if (!AREA_LABEL_PATTERN.test(spec.label)) continue
      const value = areaFromValue(spec.value)
      if (value !== null) return value
    }
  }
  for (const raw of specs) {
    const match = raw.match(AREA_STRING_PATTERN)
    if (!match?.[1]) continue
    const value = parseAreaToken(match[1])
    if (isPlausibleArea(value)) return value
  }
  return null
}

export interface PricePerSqm {
  amount: number
  currency: CurrencyCode
}

/**
 * Computes price per square metre for fixed-price property listings. Returns
 * null for non-property categories, non-fixed/negotiable prices and listings
 * without a plausible area.
 */
export function listingPricePerSqm(
  ad: Pick<AdSummary, 'price' | 'specs' | 'categoryId'>,
  detailSpecs?: AdSpec[],
): PricePerSqm | null {
  if (ad.categoryId == null || !PROPERTY_CATEGORY_IDS.has(ad.categoryId)) return null
  if (ad.price.kind !== 'fixed') return null
  const price = ad.price.amount
  if (price === null || !Number.isFinite(price) || price <= 0) return null
  const area = parseAreaSqm(ad.specs, detailSpecs)
  if (area === null) return null
  return { amount: price / area, currency: ad.price.currency }
}

export function formatPricePerSqm(
  value: PricePerSqm,
  locale: Locale,
  display?: DisplayCurrency,
): string {
  let amountValue = value.amount
  let currency = value.currency
  let converted = false
  if (display) {
    const result = convertCurrencyAmount(value.amount, value.currency, display)
    if (result) {
      amountValue = result.amount
      currency = result.currency
      converted = result.converted
    }
  }
  const amount = formatNumber(amountValue, locale)
  let base: string
  switch (currency) {
    case 'EUR':
      base = locale === 'mk' ? `${amount} €/m²` : `€${amount}/m²`
      break
    case 'MKD':
      base = `${amount} ден/m²`
      break
    case 'USD':
      base = `$${amount}/m²`
      break
    default:
      base = `${amount}/m²`
  }
  return converted ? `≈ ${base}` : base
}

/** True when the listing was published within the last 24 hours. */
export function isPostedToday(publishedAt: string | null, now: Date = new Date()): boolean {
  if (!publishedAt) return false
  const published = new Date(publishedAt).getTime()
  const reference = now.getTime()
  if (!Number.isFinite(published) || !Number.isFinite(reference)) return false
  const diff = reference - published
  return diff >= 0 && diff < DAY_MS
}

/** Computes a truthful whole-percent discount from the previous price. */
export function discountPercent(
  price: Pick<AdSummary['price'], 'amount' | 'previousAmount'>,
): number | null {
  const { amount, previousAmount } = price
  if (amount === null || previousAmount === null) return null
  if (!Number.isFinite(amount) || !Number.isFinite(previousAmount)) return null
  if (amount <= 0 || previousAmount <= amount) return null
  return Math.round((1 - amount / previousAmount) * 100)
}
