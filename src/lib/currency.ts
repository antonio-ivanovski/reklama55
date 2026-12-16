import type { CurrencyCode, Locale, Price } from './domain'
import { formatNumber, formatPrice } from './format'
import type { PricePerSqm } from './listing-facts'
import { useLocalStore } from './use-local-store'

export type DisplayCurrency = 'EUR' | 'MKD'

/** Pegged display rate; conversions are presentation-only and never stored upstream. */
export const EUR_TO_MKD = 61.5

export function isDisplayCurrency(value: unknown): value is DisplayCurrency {
  return value === 'EUR' || value === 'MKD'
}

export interface ConvertedCurrencyAmount {
  amount: number
  currency: DisplayCurrency
  converted: boolean
}

/**
 * Converts a supported source amount into the display currency. Returns null for
 * USD/UNKNOWN sources, which are always shown unchanged.
 */
export function convertCurrencyAmount(
  amount: number,
  from: CurrencyCode,
  display: DisplayCurrency,
): ConvertedCurrencyAmount | null {
  if (from !== 'EUR' && from !== 'MKD') return null
  if (!Number.isFinite(amount)) return null
  if (from === display) return { amount, currency: display, converted: false }
  if (display === 'MKD') {
    return { amount: Math.round(amount * EUR_TO_MKD), currency: 'MKD', converted: true }
  }
  return { amount: Math.round(amount / EUR_TO_MKD), currency: 'EUR', converted: true }
}

function formatConvertedAmount(converted: ConvertedCurrencyAmount, locale: Locale): string {
  const amount = formatNumber(converted.amount, locale)
  const base =
    converted.currency === 'MKD' ? `${amount} ден` : locale === 'mk' ? `${amount} €` : `€${amount}`
  return converted.converted ? `≈ ${base}` : base
}

/**
 * Formats a listing price in the user's display currency. Same-currency,
 * negotiable, unknown and non-convertible (USD/UNKNOWN) prices delegate to the
 * existing formatter; converted amounts are prefixed with `≈`.
 */
export function formatPriceInCurrency(
  price: Price,
  locale: Locale,
  display: DisplayCurrency,
): string {
  if (price.kind !== 'fixed' || price.amount === null) return formatPrice(price, locale)
  if (price.currency === display) return formatPrice(price, locale)
  const converted = convertCurrencyAmount(price.amount, price.currency, display)
  if (!converted) return formatPrice(price, locale)
  return formatConvertedAmount(converted, locale)
}

/** Converts a price-per-m² value for display; unsupported sources pass through. */
export function convertPricePerSqm(value: PricePerSqm, display: DisplayCurrency): PricePerSqm {
  const converted = convertCurrencyAmount(value.amount, value.currency, display)
  if (!converted) return value
  return { amount: converted.amount, currency: converted.currency }
}

/** Reads the persisted display currency preference (default EUR, SSR-safe). */
export function useDisplayCurrency(): DisplayCurrency {
  const store = useLocalStore()
  return store.displayCurrency ?? 'EUR'
}
