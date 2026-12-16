import { describe, expect, test } from 'bun:test'

import type { AdSpec, AdSummary, Price } from '#/lib/domain'
import {
  discountPercent,
  formatPricePerSqm,
  isPostedToday,
  listingPricePerSqm,
  parseAreaSqm,
} from '#/lib/listing-facts'

function fixedPrice(amount: number | null, currency: Price['currency'] = 'EUR'): Price {
  return { kind: 'fixed', amount, currency, previousAmount: null }
}

describe('parseAreaSqm', () => {
  test('parses area from string specs with units', () => {
    expect(parseAreaSqm(['85 m²'])).toBe(85)
    expect(parseAreaSqm(['2020', '64,5 m2'])).toBe(64.5)
    expect(parseAreaSqm(['1.200 m²'])).toBe(1200)
    expect(parseAreaSqm(['Површина 72 квадрати'])).toBe(72)
    expect(parseAreaSqm(['120 м²'])).toBe(120)
  })

  test('ignores non-area specs and implausible values', () => {
    expect(parseAreaSqm([])).toBeNull()
    expect(parseAreaSqm(['2020', '200,000 km'])).toBeNull()
    expect(parseAreaSqm(['2 m²'])).toBeNull()
    expect(parseAreaSqm(['150.000 m²'])).toBeNull()
    expect(parseAreaSqm(['85 m²', '92 m²'])).toBe(85)
  })

  test('prefers matching detail spec labels and falls back to string specs', () => {
    const detailSpecs: AdSpec[] = [
      { propertyId: 1, label: 'Година', value: '2020' },
      { propertyId: 2, label: 'Површина', value: '85 m²' },
    ]
    expect(parseAreaSqm([], detailSpecs)).toBe(85)
    expect(parseAreaSqm([], [{ propertyId: 3, label: 'Area', value: '72,5' }])).toBe(72.5)
    expect(parseAreaSqm([], [{ propertyId: 4, label: 'Квадратура', value: '1.200' }])).toBe(1200)
    expect(parseAreaSqm(['95 m²'], detailSpecs)).toBe(85)
    expect(parseAreaSqm(['95 m²'], [{ propertyId: 5, label: 'Боја', value: 'Бела' }])).toBe(95)
    expect(parseAreaSqm([], [{ propertyId: 6, label: 'Површина', value: 'непознато' }])).toBeNull()
  })
})

function summary(overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id: 1,
    title: 'Стан',
    price: fixedPrice(85000),
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: null,
    cityName: null,
    categoryId: 157,
    categoryName: 'Недвижности',
    publishedAt: null,
    dateLabel: null,
    specs: ['85 m²'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

describe('listingPricePerSqm', () => {
  test('computes price per m² for fixed-price property listings', () => {
    expect(listingPricePerSqm(summary())).toEqual({ amount: 1000, currency: 'EUR' })
    expect(listingPricePerSqm(summary({ price: fixedPrice(90000, 'MKD') }))).toEqual({
      amount: 90000 / 85,
      currency: 'MKD',
    })
  })

  test('uses detail specs when string specs have no area', () => {
    const ad = summary({ specs: [] })
    const detailSpecs: AdSpec[] = [{ propertyId: 2, label: 'Квадратура', value: '50 m²' }]
    expect(listingPricePerSqm(ad, detailSpecs)).toEqual({ amount: 1700, currency: 'EUR' })
  })

  test('returns null for non-property categories, non-fixed prices and missing area', () => {
    expect(listingPricePerSqm(summary({ categoryId: 24 }))).toBeNull()
    expect(listingPricePerSqm(summary({ categoryId: null }))).toBeNull()
    expect(
      listingPricePerSqm(
        summary({
          price: { kind: 'negotiable', amount: 85000, currency: 'EUR', previousAmount: null },
        }),
      ),
    ).toBeNull()
    expect(
      listingPricePerSqm(
        summary({
          price: { kind: 'unknown', amount: null, currency: 'EUR', previousAmount: null },
        }),
      ),
    ).toBeNull()
    expect(listingPricePerSqm(summary({ price: fixedPrice(0) }))).toBeNull()
    expect(listingPricePerSqm(summary({ specs: [] }))).toBeNull()
    expect(listingPricePerSqm(summary({ specs: ['3 m²'] }))).toBeNull()
  })
})

describe('formatPricePerSqm', () => {
  test('formats per-square-metre prices per locale and currency', () => {
    expect(formatPricePerSqm({ amount: 1234, currency: 'EUR' }, 'mk')).toBe('1.234 €/m²')
    expect(formatPricePerSqm({ amount: 1234, currency: 'EUR' }, 'en')).toBe('€1,234/m²')
    expect(formatPricePerSqm({ amount: 50000, currency: 'MKD' }, 'mk')).toBe('50.000 ден/m²')
    expect(formatPricePerSqm({ amount: 1500, currency: 'USD' }, 'en')).toBe('$1,500/m²')
    expect(formatPricePerSqm({ amount: 800, currency: 'UNKNOWN' }, 'mk')).toBe('800/m²')
  })

  test('converts per-square-metre prices to the display currency with ≈', () => {
    expect(formatPricePerSqm({ amount: 1234, currency: 'EUR' }, 'mk', 'MKD')).toBe(
      '≈ 75.891 ден/m²',
    )
    expect(formatPricePerSqm({ amount: 1234, currency: 'EUR' }, 'en', 'MKD')).toBe(
      '≈ 75,891 ден/m²',
    )
    expect(formatPricePerSqm({ amount: 61_500, currency: 'MKD' }, 'mk', 'EUR')).toBe('≈ 1.000 €/m²')
    expect(formatPricePerSqm({ amount: 61_500, currency: 'MKD' }, 'en', 'EUR')).toBe('≈ €1,000/m²')
    // Same currency and non-convertible sources stay unprefixed.
    expect(formatPricePerSqm({ amount: 1234, currency: 'EUR' }, 'mk', 'EUR')).toBe('1.234 €/m²')
    expect(formatPricePerSqm({ amount: 1500, currency: 'USD' }, 'en', 'MKD')).toBe('$1,500/m²')
  })
})

describe('isPostedToday', () => {
  const now = new Date('2026-12-16T12:00:00.000Z')

  test('returns true only within the last 24 hours', () => {
    expect(isPostedToday('2026-12-16T11:59:00.000Z', now)).toBe(true)
    expect(isPostedToday('2026-12-15T12:00:01.000Z', now)).toBe(true)
    expect(isPostedToday('2026-12-15T12:00:00.000Z', now)).toBe(false)
    expect(isPostedToday('2026-12-14T23:59:59.000Z', now)).toBe(false)
    expect(isPostedToday('2026-12-16T12:00:01.000Z', now)).toBe(false)
  })

  test('handles missing or invalid timestamps safely', () => {
    expect(isPostedToday(null, now)).toBe(false)
    expect(isPostedToday('', now)).toBe(false)
    expect(isPostedToday('not-a-date', now)).toBe(false)
    expect(isPostedToday(new Date(Date.now() - 60_000).toISOString())).toBe(true)
  })
})

describe('discountPercent', () => {
  test('computes a truthful whole-percent discount only when price dropped', () => {
    expect(discountPercent({ amount: 8800, previousAmount: 10000 })).toBe(12)
    expect(discountPercent({ amount: 9990, previousAmount: 10000 })).toBe(0)
    expect(discountPercent({ amount: 10000, previousAmount: 10000 })).toBeNull()
    expect(discountPercent({ amount: 12000, previousAmount: 10000 })).toBeNull()
    expect(discountPercent({ amount: null, previousAmount: 10000 })).toBeNull()
    expect(discountPercent({ amount: 8000, previousAmount: null })).toBeNull()
    expect(discountPercent({ amount: 0, previousAmount: 10000 })).toBeNull()
  })
})
