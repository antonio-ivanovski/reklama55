import { describe, expect, test } from 'bun:test'

import {
  EUR_TO_MKD,
  convertCurrencyAmount,
  convertPricePerSqm,
  formatPriceInCurrency,
  isDisplayCurrency,
} from '#/lib/currency'
import type { Price } from '#/lib/domain'

function fixed(amount: number | null, currency: Price['currency']): Price {
  return { kind: 'fixed', amount, currency, previousAmount: null }
}

describe('currency helpers', () => {
  test('exposes the pegged EUR/MKD rate and guards display currency values', () => {
    expect(EUR_TO_MKD).toBe(61.5)
    expect(isDisplayCurrency('EUR')).toBe(true)
    expect(isDisplayCurrency('MKD')).toBe(true)
    expect(isDisplayCurrency('USD')).toBe(false)
    expect(isDisplayCurrency(null)).toBe(false)
  })

  test('convertCurrencyAmount converts EUR<->MKD with display rounding', () => {
    expect(convertCurrencyAmount(1000, 'EUR', 'MKD')).toEqual({
      amount: 61_500,
      currency: 'MKD',
      converted: true,
    })
    expect(convertCurrencyAmount(1000, 'MKD', 'EUR')).toEqual({
      amount: 16,
      currency: 'EUR',
      converted: true,
    })
    expect(convertCurrencyAmount(100, 'EUR', 'EUR')).toEqual({
      amount: 100,
      currency: 'EUR',
      converted: false,
    })
    expect(convertCurrencyAmount(500, 'USD', 'MKD')).toBeNull()
    expect(convertCurrencyAmount(500, 'UNKNOWN', 'EUR')).toBeNull()
  })
})

describe('formatPriceInCurrency', () => {
  test('delegates same-currency prices to the existing formatter without ≈', () => {
    expect(formatPriceInCurrency(fixed(33_500, 'EUR'), 'mk', 'EUR')).toBe('33.500 €')
    expect(formatPriceInCurrency(fixed(33_500, 'EUR'), 'en', 'EUR')).toBe('€33,500')
    expect(formatPriceInCurrency(fixed(50_000, 'MKD'), 'mk', 'MKD')).toBe('50.000 ден')
  })

  test('converts EUR to MKD and labels the conversion with ≈ in both locales', () => {
    expect(formatPriceInCurrency(fixed(1000, 'EUR'), 'mk', 'MKD')).toBe('≈ 61.500 ден')
    expect(formatPriceInCurrency(fixed(1000, 'EUR'), 'en', 'MKD')).toBe('≈ 61,500 ден')
    expect(formatPriceInCurrency(fixed(1234, 'EUR'), 'mk', 'MKD')).toBe('≈ 75.891 ден')
    // 61.5 rounds to 62.
    expect(formatPriceInCurrency(fixed(1, 'EUR'), 'en', 'MKD')).toBe('≈ 62 ден')
  })

  test('converts MKD to EUR and labels the conversion with ≈ in both locales', () => {
    expect(formatPriceInCurrency(fixed(61_500, 'MKD'), 'mk', 'EUR')).toBe('≈ 1.000 €')
    expect(formatPriceInCurrency(fixed(61_500, 'MKD'), 'en', 'EUR')).toBe('≈ €1,000')
    expect(formatPriceInCurrency(fixed(1000, 'MKD'), 'mk', 'EUR')).toBe('≈ 16 €')
    expect(formatPriceInCurrency(fixed(1000, 'MKD'), 'en', 'EUR')).toBe('≈ €16')
  })

  test('keeps negotiable, unknown, missing-amount and non-convertible prices unchanged', () => {
    const negotiable: Price = {
      kind: 'negotiable',
      amount: 1000,
      currency: 'EUR',
      previousAmount: null,
    }
    expect(formatPriceInCurrency(negotiable, 'mk', 'MKD')).toBe('По договор')
    expect(formatPriceInCurrency(negotiable, 'en', 'MKD')).toBe('Negotiable')

    expect(formatPriceInCurrency(fixed(null, 'EUR'), 'mk', 'MKD')).toBe('Цена по барање')
    expect(formatPriceInCurrency(fixed(null, 'MKD'), 'en', 'EUR')).toBe('Price on request')

    expect(formatPriceInCurrency(fixed(500, 'USD'), 'en', 'EUR')).toBe('$500')
    expect(formatPriceInCurrency(fixed(500, 'USD'), 'mk', 'MKD')).toBe('$500')
    expect(formatPriceInCurrency(fixed(500, 'UNKNOWN'), 'mk', 'MKD')).toBe('500')
  })
})

describe('convertPricePerSqm', () => {
  test('converts EUR/MKD per-m² values and passes through other currencies', () => {
    expect(convertPricePerSqm({ amount: 1000, currency: 'EUR' }, 'MKD')).toEqual({
      amount: 61_500,
      currency: 'MKD',
    })
    expect(convertPricePerSqm({ amount: 61_500, currency: 'MKD' }, 'EUR')).toEqual({
      amount: 1000,
      currency: 'EUR',
    })
    expect(convertPricePerSqm({ amount: 1000, currency: 'EUR' }, 'EUR')).toEqual({
      amount: 1000,
      currency: 'EUR',
    })
    expect(convertPricePerSqm({ amount: 1500, currency: 'USD' }, 'MKD')).toEqual({
      amount: 1500,
      currency: 'USD',
    })
  })
})
