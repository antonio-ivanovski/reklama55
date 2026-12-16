import { describe, expect, test } from 'bun:test'

import type { AdSummary, Price } from '#/lib/domain'
import {
  ELECTRONICS_ROOT_CATEGORY_IDS,
  PRICE_FAMILY_CEILING_EUR,
  PRICE_FAMILY_FLOOR_EUR,
  REAL_ESTATE_ROOT_CATEGORY_IDS,
  VEHICLE_ROOT_CATEGORY_IDS,
  applyPricePlausibility,
  classifyPriceFamily,
  isInvalidFixedPrice,
  type PricePlausibilityContext,
} from '#/lib/price-plausibility'

function fixed(
  amount: number,
  currency: Price['currency'] = 'EUR',
  previousAmount: number | null = null,
): Price {
  return { kind: 'fixed', amount, currency, previousAmount }
}

function negotiable(currency: Price['currency'] = 'EUR'): Price {
  return { kind: 'negotiable', amount: null, currency, previousAmount: null }
}

function makeAd(price: Price, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id: 1,
    title: 'Listing',
    price,
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 1,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

describe('classifyPriceFamily', () => {
  test('detects curated category roots and keyword fallbacks', () => {
    expect(classifyPriceFamily({ categoryId: VEHICLE_ROOT_CATEGORY_IDS[0] })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryIds: [1, 24] })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Автомобили' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Cars' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Мотоцикли' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Камиони' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Автобуси' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Трактори' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Приколки' })).toBe('vehicles')
    expect(classifyPriceFamily({ categoryName: 'Vehicles' })).toBe('vehicles')

    expect(classifyPriceFamily({ categoryId: REAL_ESTATE_ROOT_CATEGORY_IDS[0] })).toBe(
      'real_estate',
    )
    expect(classifyPriceFamily({ categoryIds: [157, 159] })).toBe('real_estate')
    expect(classifyPriceFamily({ categoryName: 'Недвижности' })).toBe('real_estate')
    expect(classifyPriceFamily({ categoryName: 'Property' })).toBe('real_estate')
    expect(classifyPriceFamily({ categoryName: 'Станови' })).toBe('real_estate')
    expect(classifyPriceFamily({ categoryName: 'Куќи' })).toBe('real_estate')

    for (const id of ELECTRONICS_ROOT_CATEGORY_IDS) {
      expect(classifyPriceFamily({ categoryId: id })).toBe('electronics')
    }
    expect(classifyPriceFamily({ categoryName: 'Мобилни телефони' })).toBe('electronics')
    expect(classifyPriceFamily({ categoryName: 'Laptops' })).toBe('electronics')
    expect(classifyPriceFamily({ categoryName: 'Телевизори' })).toBe('electronics')
    expect(classifyPriceFamily({ categoryName: 'TV & Photo' })).toBe('electronics')
    expect(classifyPriceFamily({ categoryName: 'Камери' })).toBe('electronics')

    expect(classifyPriceFamily({})).toBe('general')
    expect(classifyPriceFamily({ categoryName: 'Облека' })).toBe('general')
  })

  test('excludes parts, accessories, tyres and equipment from vehicle and electronics families', () => {
    const carParts: PricePlausibilityContext = {
      categoryIds: [1, 24, 241],
      categoryNames: ['Моторни возила', 'Автомобили', 'Делови'],
    }
    expect(classifyPriceFamily(carParts)).toBe('general')
    expect(classifyPriceFamily({ categoryIds: [1], categoryName: 'Tires' })).toBe('general')
    expect(classifyPriceFamily({ categoryName: 'Car parts' })).toBe('general')
    expect(classifyPriceFamily({ categoryName: 'Vehicle equipment' })).toBe('general')
    expect(classifyPriceFamily({ categoryName: 'Spare wheel' })).toBe('general')
    expect(
      classifyPriceFamily({ categoryIds: [558, 560], categoryName: 'Phone accessories' }),
    ).toBe('general')
    expect(classifyPriceFamily({ categoryIds: [558], categoryName: 'Додатоци' })).toBe('general')
    expect(classifyPriceFamily({ categoryName: 'Computer spare tools' })).toBe('general')
  })
})

describe('isInvalidFixedPrice', () => {
  test('rejects implausibly low fixed prices per family with pegged MKD conversion', () => {
    const cars: PricePlausibilityContext = { categoryIds: [1, 24], categoryName: 'Автомобили' }
    expect(isInvalidFixedPrice(fixed(13), cars)).toBe(true)
    expect(isInvalidFixedPrice(fixed(99.99), cars)).toBe(true)
    expect(isInvalidFixedPrice(fixed(100), cars)).toBe(false)
    expect(isInvalidFixedPrice(fixed(6149, 'MKD'), cars)).toBe(true)
    expect(isInvalidFixedPrice(fixed(6150, 'MKD'), cars)).toBe(false)

    const property: PricePlausibilityContext = { categoryId: 157, categoryName: 'Недвижности' }
    expect(isInvalidFixedPrice(fixed(499), property)).toBe(true)
    expect(isInvalidFixedPrice(fixed(500), property)).toBe(false)
    expect(isInvalidFixedPrice(fixed(30_749, 'MKD'), property)).toBe(true)
    expect(isInvalidFixedPrice(fixed(30_750, 'MKD'), property)).toBe(false)

    const phones: PricePlausibilityContext = {
      categoryIds: [558, 559],
      categoryName: 'Мобилни телефони',
    }
    expect(isInvalidFixedPrice(fixed(9.99), phones)).toBe(true)
    expect(isInvalidFixedPrice(fixed(10), phones)).toBe(false)
    expect(isInvalidFixedPrice(fixed(614, 'MKD'), phones)).toBe(true)
    expect(isInvalidFixedPrice(fixed(615, 'MKD'), phones)).toBe(false)

    expect(isInvalidFixedPrice(fixed(1), {})).toBe(true)
    expect(isInvalidFixedPrice(fixed(1.01), {})).toBe(false)
    expect(isInvalidFixedPrice(fixed(61.5, 'MKD'), {})).toBe(true)
    expect(isInvalidFixedPrice(fixed(62, 'MKD'), {})).toBe(false)
  })

  test('leaves parts, non-convertible currencies and non-fixed prices alone for low floors', () => {
    const carParts: PricePlausibilityContext = {
      categoryIds: [1, 24, 241],
      categoryNames: ['Моторни возила', 'Автомобили', 'Делови'],
    }
    expect(isInvalidFixedPrice(fixed(5), carParts)).toBe(false)
    expect(
      isInvalidFixedPrice(fixed(2), { categoryId: 558, categoryName: 'Phone accessories' }),
    ).toBe(false)
    expect(isInvalidFixedPrice(fixed(1, 'USD'), { categoryId: 1 })).toBe(false)
    expect(isInvalidFixedPrice(fixed(1, 'UNKNOWN'), { categoryId: 1 })).toBe(false)
    expect(isInvalidFixedPrice(negotiable(), { categoryId: 1 })).toBe(false)
    expect(
      isInvalidFixedPrice(
        { kind: 'unknown', amount: 1, currency: 'EUR', previousAmount: null },
        { categoryId: 1 },
      ),
    ).toBe(false)
    expect(isInvalidFixedPrice(fixed(Number.NaN), { categoryId: 1 })).toBe(false)
    expect(
      isInvalidFixedPrice(
        { kind: 'fixed', amount: null, currency: 'EUR', previousAmount: null },
        { categoryId: 1 },
      ),
    ).toBe(false)
  })

  test('rejects only conservative absurd high sentinels per family', () => {
    expect(PRICE_FAMILY_FLOOR_EUR).toEqual({
      general: 1,
      vehicles: 100,
      real_estate: 500,
      electronics: 10,
    })
    expect(PRICE_FAMILY_CEILING_EUR).toEqual({
      general: 100_000_000,
      vehicles: 10_000_000,
      real_estate: 100_000_000,
      electronics: 1_000_000,
    })

    expect(isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.vehicles), { categoryId: 1 })).toBe(
      false,
    )
    expect(
      isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.vehicles + 1), { categoryId: 1 }),
    ).toBe(true)
    expect(
      isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.real_estate + 1), { categoryId: 157 }),
    ).toBe(true)
    expect(
      isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.electronics + 1), { categoryId: 558 }),
    ).toBe(true)
    expect(isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.general + 1), {})).toBe(true)
    expect(isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.general), {})).toBe(false)
    expect(isInvalidFixedPrice(fixed(615_000_000, 'MKD'), { categoryId: 1 })).toBe(false)
    expect(isInvalidFixedPrice(fixed(615_000_001, 'MKD'), { categoryId: 1 })).toBe(true)
    // USD has no supported peg: only the extreme general ceiling applies.
    expect(isInvalidFixedPrice(fixed(20_000_000, 'USD'), { categoryId: 1 })).toBe(false)
    expect(
      isInvalidFixedPrice(fixed(PRICE_FAMILY_CEILING_EUR.general + 1, 'USD'), { categoryId: 1 }),
    ).toBe(true)
  })
})

describe('applyPricePlausibility', () => {
  test('normalizes invalid fixed prices while preserving currency and clearing discounts', () => {
    const placeholder = makeAd(fixed(13, 'EUR', 500))
    const normalized = applyPricePlausibility(placeholder, {
      categoryId: placeholder.categoryId,
      categoryName: placeholder.categoryName,
    })
    expect(normalized).not.toBe(placeholder)
    expect(normalized.price).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(placeholder.price).toEqual({
      kind: 'fixed',
      amount: 13,
      currency: 'EUR',
      previousAmount: 500,
    })
    expect(normalized.id).toBe(placeholder.id)
    expect(normalized.title).toBe(placeholder.title)

    const mkd = makeAd(fixed(800, 'MKD'), { categoryId: 157, categoryName: 'Недвижности' })
    expect(applyPricePlausibility(mkd, { categoryId: 157 }).price).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'MKD',
      previousAmount: null,
    })

    const sentinel = makeAd(fixed(20_000_000))
    expect(applyPricePlausibility(sentinel, { categoryId: 1 }).price.kind).toBe('negotiable')
  })

  test('returns the same object for valid, negotiable and unknown prices', () => {
    const valid = makeAd(fixed(100))
    expect(
      applyPricePlausibility(valid, {
        categoryId: valid.categoryId,
        categoryName: valid.categoryName,
      }),
    ).toBe(valid)

    const alreadyNegotiable = makeAd(negotiable())
    expect(applyPricePlausibility(alreadyNegotiable, { categoryId: 1 })).toBe(alreadyNegotiable)

    const unknown = makeAd({
      kind: 'unknown',
      amount: null,
      currency: 'UNKNOWN',
      previousAmount: null,
    })
    expect(applyPricePlausibility(unknown, { categoryId: 1 })).toBe(unknown)
  })
})
