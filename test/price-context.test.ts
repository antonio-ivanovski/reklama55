import { describe, expect, test } from 'bun:test'

import type {
  AdDetail,
  AdSpec,
  AdSummary,
  Price,
  SearchResult,
  SearchSourceParams,
} from '#/lib/domain'
import {
  extractComparableFields,
  pickComparablePrices,
  pricePosition,
  summarizePrices,
  type PriceStats,
} from '#/lib/price-context'
import {
  buildComparableTiers,
  buildSamplePages,
  capComparablePrices,
  computePriceContext,
  MAX_COMPARABLE_PRICES,
  MAX_PAGES_PER_TIER,
  MIN_SAMPLE_SIZE,
  PRICE_CONTEXT_TTL_SECONDS,
} from '#/server/services/price-context.server'

function eurFixed(amount: number): Price {
  return { kind: 'fixed', amount, currency: 'EUR', previousAmount: null }
}

function makeSummary(id: number, price: Price = eurFixed(1000 + id)): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price,
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 10,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function makeAds(startId: number, amounts: number[]): AdSummary[] {
  return amounts.map((amount, index) => makeSummary(startId + index, eurFixed(amount)))
}

function resultOf(items: AdSummary[], overrides: Partial<SearchResult> = {}): SearchResult {
  const promoted = items.filter((item) => item.badges.promoted)
  const organic = items.filter((item) => !item.badges.promoted)
  return {
    items,
    total: items.length,
    totalPages: 1,
    page: 1,
    pageSize: 45,
    promoted,
    organic,
    ...overrides,
  }
}

const CAR_SPECS: AdSpec[] = [
  { propertyId: 31, label: 'Марка', value: 'BMW' },
  { propertyId: 32, label: 'Модел', value: '118' },
  { propertyId: 33, label: 'Година', value: '2010' },
]

function makeAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 100,
    title: 'BMW 118',
    price: eurFixed(5000),
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 10,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    specs: CAR_SPECS,
    description: '',
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: 'Автомобили',
    seller: null,
    originalUrl: 'https://reklama5.mk/AdDetails?ad=100',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

describe('summarizePrices', () => {
  test('computes min, median, max for odd samples and ignores invalid prices', () => {
    const stats = summarizePrices([3000, 0, 1000, -50, Number.NaN, 2000, Number.POSITIVE_INFINITY])
    expect(stats).toEqual({
      sampleSize: 3,
      min: 1000,
      median: 2000,
      max: 3000,
      currency: 'EUR',
    })
  })

  test('rounds the even-sample median to the nearest whole unit', () => {
    expect(summarizePrices([4000, 1000, 2001, 2000])).toEqual({
      sampleSize: 4,
      min: 1000,
      median: 2001,
      max: 4000,
      currency: 'EUR',
    })
    expect(summarizePrices([1000, 1000])?.median).toBe(1000)
  })

  test('returns null when no positive finite prices remain', () => {
    expect(summarizePrices([])).toBeNull()
    expect(summarizePrices([0, -1, Number.NaN, Number.POSITIVE_INFINITY])).toBeNull()
  })
})

describe('pricePosition', () => {
  const stats: PriceStats = {
    sampleSize: 4,
    min: 100,
    median: 1000,
    max: 2000,
    currency: 'EUR',
  }

  test('treats prices within ±10% of the median as around', () => {
    expect(pricePosition(899, stats)).toBe('below')
    expect(pricePosition(900, stats)).toBe('around')
    expect(pricePosition(1000, stats)).toBe('around')
    expect(pricePosition(1100, stats)).toBe('around')
    expect(pricePosition(1101, stats)).toBe('above')
    expect(pricePosition(Number.NaN, stats)).toBe('around')
  })
})

describe('extractComparableFields', () => {
  test('reads brand, model and year by property id', () => {
    expect(
      extractComparableFields({
        specs: CAR_SPECS,
        categoryName: 'Автомобили',
        categoryText: 'Автомобили / Патнички автомобили',
      }),
    ).toEqual({ category: 'Автомобили', brand: 'BMW', model: '118', year: 2010 })
  })

  test('falls back to spec labels and trims values', () => {
    const fields = extractComparableFields({
      specs: [
        { propertyId: null, label: 'Brand', value: ' Volkswagen ' },
        { propertyId: 99, label: 'Модел', value: ' Golf 7 ' },
        { propertyId: null, label: 'Година', value: '2018 г.' },
      ],
      categoryName: '  Автомобили  ',
      categoryText: null,
    })
    expect(fields).toEqual({
      category: 'Автомобили',
      brand: 'Volkswagen',
      model: 'Golf 7',
      year: 2018,
    })
  })

  test('omits missing fields and rejects impossible years', () => {
    const fields = extractComparableFields({
      specs: [
        { propertyId: 50, label: 'Квадратура', value: '60' },
        { propertyId: 33, label: 'Година', value: '1850' },
        { propertyId: 31, label: 'Марка', value: '   ' },
      ],
      categoryName: null,
      categoryText: '  Недвижности / Станови  ',
    })
    expect(fields).toEqual({ category: 'Недвижности / Станови' })
    expect('brand' in fields).toBe(false)
    expect('model' in fields).toBe(false)
    expect('year' in fields).toBe(false)
  })
})

describe('pickComparablePrices', () => {
  const items: AdSummary[] = [
    makeSummary(1, eurFixed(5000)),
    makeSummary(2, { kind: 'fixed', amount: 6000, currency: 'MKD', previousAmount: null }),
    makeSummary(3, { kind: 'negotiable', amount: 7000, currency: 'EUR', previousAmount: null }),
    makeSummary(4, { kind: 'fixed', amount: 8000, currency: 'USD', previousAmount: null }),
    makeSummary(5, { kind: 'unknown', amount: null, currency: 'EUR', previousAmount: null }),
    makeSummary(6, eurFixed(0)),
    makeSummary(7, { kind: 'fixed', amount: -100, currency: 'EUR', previousAmount: null }),
    makeSummary(10, { kind: 'fixed', amount: Number.NaN, currency: 'EUR', previousAmount: null }),
    makeSummary(8, eurFixed(9000)),
    makeSummary(1, eurFixed(5500)),
    makeSummary(9, eurFixed(12000)),
  ]

  test('keeps fixed EUR prices in order, excludes the ad and dedupes ids', () => {
    expect(pickComparablePrices(items, 8)).toEqual([5000, 12000])
    expect(pickComparablePrices(items, 999)).toEqual([5000, 9000, 12000])
  })
})

describe('buildComparableTiers', () => {
  test('orders model, brand and category tiers as fields allow', () => {
    expect(buildComparableTiers({ brand: 'BMW', model: '118' })).toEqual([
      { level: 'model', q: 'BMW 118' },
      { level: 'brand', q: 'BMW' },
      { level: 'category', q: '' },
    ])
    expect(buildComparableTiers({ brand: 'BMW' })).toEqual([
      { level: 'brand', q: 'BMW' },
      { level: 'category', q: '' },
    ])
    expect(buildComparableTiers({})).toEqual([{ level: 'category', q: '' }])
  })
})

describe('computePriceContext', () => {
  test('uses documented constants', () => {
    expect(PRICE_CONTEXT_TTL_SECONDS).toBe(3600)
    expect(MIN_SAMPLE_SIZE).toBe(4)
    expect(MAX_PAGES_PER_TIER).toBe(3)
  })

  test('builds stratified sample pages across the result set', () => {
    expect(buildSamplePages(0)).toEqual([1])
    expect(buildSamplePages(1)).toEqual([1])
    expect(buildSamplePages(2)).toEqual([1, 2])
    expect(buildSamplePages(3)).toEqual([1, 2, 3])
    expect(buildSamplePages(5)).toEqual([1, 3, 5])
    expect(buildSamplePages(10)).toEqual([1, 5, 10])
    expect(buildSamplePages(2000)).toEqual([1, 250, 500])
  })

  test('caps large samples evenly across the sorted price range', () => {
    const prices = Array.from({ length: 70 }, (_, index) => 1000 + index * 10)
    const capped = capComparablePrices(prices, 60)
    expect(capped).toHaveLength(60)
    expect(capped[0]).toBe(1000)
    expect(capped[capped.length - 1]).toBe(1690)
    expect(capComparablePrices([500, 100, 300], 10)).toEqual([100, 300, 500])
  })

  test('returns null without searching when category or EUR price is missing', async () => {
    const cases: AdDetail[] = [
      makeAd({ categoryId: null }),
      makeAd({
        price: { kind: 'negotiable', amount: 5000, currency: 'EUR', previousAmount: null },
      }),
      makeAd({ price: { kind: 'fixed', amount: 5000, currency: 'MKD', previousAmount: null } }),
      makeAd({ price: { kind: 'unknown', amount: null, currency: 'EUR', previousAmount: null } }),
      makeAd({ price: eurFixed(0) }),
    ]
    let calls = 0
    const search = async (): Promise<SearchResult> => {
      calls += 1
      return resultOf([])
    }
    const contexts = await Promise.all(cases.map((ad) => computePriceContext(ad, search)))
    expect(contexts).toEqual(cases.map(() => null))
    expect(calls).toBe(0)
  })

  test('accepts model-tier comparables from one page and discloses fields', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5200) })
    const calls: SearchSourceParams[] = []
    const pageItems = [
      makeSummary(100, eurFixed(3000)),
      makeSummary(201, eurFixed(4000)),
      makeSummary(202, { kind: 'fixed', amount: 4500, currency: 'MKD', previousAmount: null }),
      makeSummary(203, eurFixed(5000)),
      makeSummary(204, { kind: 'negotiable', amount: 5500, currency: 'EUR', previousAmount: null }),
      makeSummary(205, eurFixed(6000)),
      makeSummary(206, eurFixed(7000)),
    ]
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf(pageItems, { total: 120, totalPages: 3 })
    }

    const context = await computePriceContext(ad, search)
    expect(context).toEqual({
      sampleSize: 4,
      min: 4000,
      median: 5500,
      max: 7000,
      currency: 'EUR',
      categoryId: 10,
      adPrice: 5200,
      position: 'around',
      comparable: {
        category: 'Автомобили',
        brand: 'BMW',
        model: '118',
        year: 2010,
        level: 'model',
      },
    })
    expect(calls).toEqual([
      {
        q: 'BMW 118',
        categoryId: 10,
        cityId: null,
        priceFrom: null,
        priceTo: null,
        sort: 'price_asc',
        page: 1,
        filters: {},
      },
      {
        q: 'BMW 118',
        categoryId: 10,
        cityId: null,
        priceFrom: null,
        priceTo: null,
        sort: 'price_asc',
        page: 2,
        filters: {},
      },
      {
        q: 'BMW 118',
        categoryId: 10,
        cityId: null,
        priceFrom: null,
        priceTo: null,
        sort: 'price_asc',
        page: 3,
        filters: {},
      },
    ])
  })

  test('fetches page 2 of the same tier only when page 1 is short and dedupes ids', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(4300) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if (params.page === 1) {
        return resultOf([makeSummary(301, eurFixed(3000)), makeSummary(302, eurFixed(3500))], {
          total: 60,
          totalPages: 2,
        })
      }
      return resultOf(
        [
          makeSummary(302, eurFixed(3500)),
          makeSummary(303, eurFixed(4500)),
          makeSummary(304, eurFixed(5000)),
          makeSummary(305, eurFixed(5500)),
        ],
        { total: 60, totalPages: 2, page: 2 },
      )
    }

    const context = await computePriceContext(ad, search)
    expect(context).toMatchObject({
      sampleSize: 5,
      min: 3000,
      median: 4500,
      max: 5500,
      comparable: { level: 'model' },
    })
    expect(calls.map((call) => [call.q, call.page])).toEqual([
      ['BMW 118', 1],
      ['BMW 118', 2],
    ])
  })

  test('falls back from model to brand tier and stops when enough', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5200) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if (params.q === 'BMW 118' && params.page === 1) {
        return resultOf(makeAds(401, [3000, 3500]), { total: 60, totalPages: 2 })
      }
      if (params.q === 'BMW 118' && params.page === 2) {
        return resultOf(makeAds(411, [4000]), { total: 60, totalPages: 2, page: 2 })
      }
      if (params.q === 'BMW' && params.page === 1) {
        return resultOf(makeAds(421, [4000, 4500, 5000, 5500]))
      }
      throw new Error(`unexpected search ${params.q} page ${params.page}`)
    }

    const context = await computePriceContext(ad, search)
    expect(context).toMatchObject({
      sampleSize: 4,
      min: 4000,
      median: 4750,
      max: 5500,
      comparable: { level: 'brand', brand: 'BMW', model: '118', year: 2010 },
    })
    expect(calls.map((call) => [call.q, call.page])).toEqual([
      ['BMW 118', 1],
      ['BMW 118', 2],
      ['BMW', 1],
    ])
  })

  test('uses only the category tier when no brand or model specs exist', async () => {
    const ad = makeAd({
      id: 100,
      price: eurFixed(300),
      specs: [],
      categoryName: 'Мобилни телефони',
      categoryText: 'Мобилни телефони',
    })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf(makeAds(501, [200, 250, 300, 350]))
    }

    const context = await computePriceContext(ad, search)
    expect(context).toMatchObject({
      sampleSize: 4,
      min: 200,
      median: 275,
      max: 350,
      categoryId: 10,
      comparable: { category: 'Мобилни телефони', level: 'category' },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ q: '', categoryId: 10, sort: 'price_asc', page: 1 })
  })

  test('tries brand then category for brand-only ads and skips page 2 when none exists', async () => {
    const ad = makeAd({
      id: 100,
      price: eurFixed(8000),
      specs: [{ propertyId: 31, label: 'Марка', value: 'Volkswagen' }],
    })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if (params.q === 'Volkswagen') return resultOf(makeAds(601, [6000, 7000]))
      if (params.q === '') return resultOf(makeAds(621, [6500, 7500, 8000, 9000]))
      throw new Error(`unexpected search ${params.q} page ${params.page}`)
    }

    const context = await computePriceContext(ad, search)
    expect(context).toMatchObject({
      sampleSize: 4,
      min: 6500,
      median: 7750,
      max: 9000,
      comparable: { level: 'category', brand: 'Volkswagen' },
    })
    expect(calls.map((call) => [call.q, call.page])).toEqual([
      ['Volkswagen', 1],
      ['', 1],
    ])
  })

  test('samples middle and last pages across a multi-page tier instead of the cheapest prefix', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(6000) })
    const calls: SearchSourceParams[] = []
    const pagePrices: Record<number, number[]> = {
      1: [1000, 1500, 2000, 2500],
      5: [5000, 5500, 6000, 6500],
      10: [9000, 9500, 10000, 11000],
    }
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      const page = params.page ?? 1
      const prices = pagePrices[page] ?? []
      return resultOf(makeAds(page * 100 + 1000, prices), {
        total: 450,
        totalPages: 10,
        page,
      })
    }

    const context = await computePriceContext(ad, search)
    expect(calls.map((call) => call.page)).toEqual([1, 5, 10])
    expect(context).toMatchObject({ sampleSize: 12, min: 1000, max: 11000 })
    // Median comes from the full stratified sample rather than the cheapest page.
    expect(context?.median).toBeGreaterThan(4000)
  })

  test('returns null and spends at most three sampled pages per tier when every tier is short', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5200) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf(makeAds(700 + (params.page ?? 1), [4000]), { total: 200, totalPages: 5 })
    }

    const context = await computePriceContext(ad, search)
    expect(context).toBeNull()
    expect(calls).toHaveLength(3 * MAX_PAGES_PER_TIER)
    expect(calls.map((call) => [call.q, call.page])).toEqual([
      ['BMW 118', 1],
      ['BMW 118', 3],
      ['BMW 118', 5],
      ['BMW', 1],
      ['BMW', 3],
      ['BMW', 5],
      ['', 1],
      ['', 3],
      ['', 5],
    ])
    expect(calls.every((call) => call.sort === 'price_asc' && call.categoryId === 10)).toBe(true)
  })

  test('caps the comparable sample at the configured maximum, evenly across the range', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5000) })
    const amounts = Array.from({ length: 70 }, (_, index) => 1000 + index * 10)
    const search = async (): Promise<SearchResult> => resultOf(makeAds(800, amounts))

    const context = await computePriceContext(ad, search)
    expect(context).toMatchObject({
      sampleSize: MAX_COMPARABLE_PRICES,
      min: 1000,
      median: 1345,
      max: 1690,
      comparable: { level: 'model' },
    })
  })
})
