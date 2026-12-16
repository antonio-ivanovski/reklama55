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

/** Keep the unit separate so listing stickers can size it independently. */
export function displayPriceParts(price: Price, locale: Locale, display: DisplayCurrency) {
  const value =
    price.kind === 'fixed' && price.amount !== null
      ? convertCurrencyAmount(price.amount, price.currency, display)
      : null
  if (!value) return { text: formatPrice(price, locale), suffix: '', currency: null }

  const prefix = value.currency === 'EUR' && locale === 'en' ? '€' : ''
  return {
    text: `${value.converted ? '≈ ' : ''}${prefix}${formatNumber(value.amount, locale)}`,
    suffix: value.currency === 'MKD' ? ' ден' : prefix ? '' : ' €',
    currency: value.currency,
  }
}

/**
 * Formats a listing price in the user's display currency, marking conversions with `≈`.
 */
export function formatPriceInCurrency(
  price: Price,
  locale: Locale,
  display: DisplayCurrency,
): string {
  const { text, suffix } = displayPriceParts(price, locale, display)
  return text + suffix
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
