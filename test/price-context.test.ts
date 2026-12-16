import { describe, expect, test } from 'bun:test'

import type {
  AdDetail,
  AdSpec,
  AdSummary,
  Price,
  SearchResult,
  SearchSourceParams,
} from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import {
  assessPriceReliability,
  reliabilityFencesFromStats,
  summarizePrices,
  trimPriceOutliers,
} from '#/lib/price-analysis'
import { planComparableCohorts } from '#/lib/price-cohorts'
import { pickComparablePrices, pricePosition, type PriceStats } from '#/lib/price-context'
import {
  parseMileageKm,
  parseVehicleYearFromSpecs,
  estimateCarPriceRegression,
  estimatePropertyPriceRegression,
} from '#/lib/price-model'
import {
  buildSamplePages,
  capComparablePrices,
  computePriceContext,
  MAX_PAGES_PER_TIER,
  MAX_SAMPLE_PAGE,
  MIN_SAMPLE_SIZE,
  PRICE_CONTEXT_ENGINE_VERSION,
  PRICE_CONTEXT_TTL_SECONDS,
  priceContextCacheKey,
} from '#/server/services/price-context.server'

function eurFixed(amount: number): Price {
  return { kind: 'fixed', amount, currency: 'EUR', previousAmount: null }
}

function mkdFixed(amount: number): Price {
  return { kind: 'fixed', amount, currency: 'MKD', previousAmount: null }
}

function makeSummary(
  id: number,
  price: Price = eurFixed(1000 + id),
  specs: string[] = [],
): AdSummary {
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
    specs,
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

const carSchema: FilterSchema = {
  categoryId: 24,
  controls: [
    {
      kind: 'select',
      key: 'f31',
      propertyId: 31,
      label: 'Марка',
      labelEn: 'Brand',
      multiple: false,
      options: [
        { value: '84', label: 'BMW' },
        { value: '85', label: 'Audi' },
      ],
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f32',
      propertyId: 32,
      label: 'Модел',
      labelEn: 'Model',
      multiple: false,
      options: [
        { value: '321', label: '118', parentValue: '84' },
        { value: '322', label: 'A4', parentValue: '85' },
        { value: '323', label: '320', parentValue: '84' },
      ],
      dependsOn: 'f31',
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'range',
      fromKey: 'f33_from',
      toKey: 'f33_to',
      propertyId: 33,
      label: 'Година',
      labelEn: 'Year',
      presets: [],
      group: 'more',
    },
    {
      kind: 'range',
      fromKey: 'f36_from',
      toKey: 'f36_to',
      propertyId: 36,
      label: 'Километри',
      labelEn: 'Mileage',
      unit: 'km',
      presets: [],
      group: 'more',
    },
    {
      kind: 'select',
      key: 'f54',
      propertyId: 54,
      label: 'Гориво',
      labelEn: 'Fuel',
      multiple: false,
      options: [
        { value: '1', label: 'Бензин', labelEn: 'Petrol' },
        { value: '2', label: 'Дизел', labelEn: 'Diesel' },
      ],
      display: 'chips',
      group: 'more',
    },
    {
      kind: 'select',
      key: 'f55',
      propertyId: 55,
      label: 'Менувач',
      labelEn: 'Transmission',
      multiple: false,
      options: [
        { value: '1', label: 'Рачен', labelEn: 'Manual' },
        { value: '2', label: 'Автомат', labelEn: 'Automatic' },
      ],
      display: 'chips',
      group: 'more',
    },
  ],
}

const propertySchema: FilterSchema = {
  categoryId: 159,
  controls: [
    {
      kind: 'range',
      fromKey: 'f42_from',
      toKey: 'f42_to',
      propertyId: 42,
      label: 'Површина',
      labelEn: 'Area',
      unit: 'm²',
      presets: [],
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f10017',
      propertyId: 10017,
      label: 'Соби',
      labelEn: 'Rooms',
      multiple: false,
      options: [
        { value: '1', label: '1 соба', labelEn: '1 room' },
        { value: '2', label: '2 соби', labelEn: '2 rooms' },
        { value: '3', label: '3 соби', labelEn: '3 rooms' },
      ],
      display: 'chips',
      group: 'primary',
    },
  ],
}

const electronicsSchema: FilterSchema = {
  categoryId: 558,
  controls: [
    {
      kind: 'select',
      key: 'f101',
      propertyId: 101,
      label: 'Марка',
      labelEn: 'Brand',
      multiple: false,
      options: [
        { value: '1', label: 'Apple' },
        { value: '2', label: 'Samsung' },
      ],
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f102',
      propertyId: 102,
      label: 'Модел',
      labelEn: 'Model',
      multiple: false,
      options: [
        { value: '10', label: 'iPhone 13', parentValue: '1' },
        { value: '11', label: 'Galaxy S21', parentValue: '2' },
      ],
      dependsOn: 'f101',
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f103',
      propertyId: 103,
      label: 'Меморија',
      labelEn: 'Storage',
      multiple: false,
      options: [
        { value: '1', label: '128 GB' },
        { value: '2', label: '256 GB' },
      ],
      display: 'chips',
      group: 'more',
    },
    {
      kind: 'select',
      key: 'f104',
      propertyId: 104,
      label: 'Состојба',
      labelEn: 'Condition',
      multiple: false,
      options: [
        { value: '1', label: 'Нов', labelEn: 'New' },
        { value: '2', label: 'Половен', labelEn: 'Used' },
      ],
      display: 'chips',
      group: 'more',
    },
  ],
}

const emptySchema: FilterSchema = { categoryId: 24, controls: [] }
const propertyNoAreaSchema: FilterSchema = {
  categoryId: 159,
  controls: propertySchema.controls.filter((control) => control.kind !== 'range'),
}

const genericSchema: FilterSchema = {
  categoryId: 999,
  controls: [
    {
      kind: 'select',
      key: 'f31',
      propertyId: 31,
      label: 'Марка',
      labelEn: 'Brand',
      multiple: false,
      options: [
        { value: '1', label: 'Brand A' },
        { value: '2', label: 'Brand B' },
      ],
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f32',
      propertyId: 32,
      label: 'Модел',
      labelEn: 'Model',
      multiple: false,
      options: [{ value: '10', label: 'Model X', parentValue: '1' }],
      dependsOn: 'f31',
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f50',
      propertyId: 50,
      label: 'Боја',
      labelEn: 'Color',
      multiple: false,
      options: [
        { value: '1', label: 'Црна', labelEn: 'Black' },
        { value: '2', label: 'Бела', labelEn: 'White' },
      ],
      display: 'chips',
      group: 'more',
    },
  ],
}

const CAR_SPECS: AdSpec[] = [
  { propertyId: 31, label: 'Марка', value: 'BMW', valueId: '84' },
  { propertyId: 32, label: 'Модел', value: '118', valueId: '321' },
  { propertyId: 33, label: 'Година', value: '2010' },
  { propertyId: 36, label: 'Километри', value: '190.000 km' },
  { propertyId: 54, label: 'Гориво', value: 'Дизел', valueId: '2' },
  { propertyId: 55, label: 'Менувач', value: 'Рачен', valueId: '1' },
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
    categoryId: 24,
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

function makePropertyAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return makeAd({
    id: 100,
    title: 'Стан 80 m²',
    price: eurFixed(40000),
    categoryId: 159,
    categoryName: 'Недвижности / Станови',
    categoryText: 'Недвижности / Станови',
    specs: [
      { propertyId: 42, label: 'Површина', value: '80 m²' },
      { propertyId: 10017, label: 'Соби', value: '2 соби', valueId: '2' },
    ],
    ...overrides,
  })
}

function makeElectronicsAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return makeAd({
    id: 100,
    title: 'iPhone 13',
    price: eurFixed(600),
    categoryId: 559,
    categoryName: 'Мобилни телефони',
    categoryText: 'Мобилни телефони',
    specs: [
      { propertyId: 101, label: 'Марка', value: 'Apple', valueId: '1' },
      { propertyId: 102, label: 'Модел', value: 'iPhone 13', valueId: '10' },
      { propertyId: 103, label: 'Меморија', value: '128 GB', valueId: '1' },
      { propertyId: 104, label: 'Состојба', value: 'Половен', valueId: '2' },
    ],
    ...overrides,
  })
}

describe('robust price statistics and reliability', () => {
  test('computes quartiles and typical range with deterministic rounding', () => {
    expect(
      summarizePrices([3000, 0, 1000, -50, Number.NaN, 2000, Number.POSITIVE_INFINITY]),
    ).toEqual({
      sampleSize: 3,
      min: 1000,
      median: 2000,
      max: 3000,
      typicalLow: 1500,
      typicalHigh: 2500,
      currency: 'EUR',
    })
    expect(summarizePrices([4000, 1000, 2001, 2000])).toEqual({
      sampleSize: 4,
      min: 1000,
      median: 2001,
      max: 4000,
      typicalLow: 1750,
      typicalHigh: 2501,
      currency: 'EUR',
    })
    expect(summarizePrices([1000, 1000])?.median).toBe(1000)
    const fractional = summarizePrices([1000.1, 1000.2])
    expect(fractional).not.toBeNull()
    expect(fractional?.min).toBeLessThanOrEqual(fractional?.median ?? 0)
    expect(fractional?.median).toBeLessThanOrEqual(fractional?.max ?? 0)
    expect(fractional?.typicalLow).toBeLessThanOrEqual(fractional?.median ?? 0)
    expect(fractional?.median).toBeLessThanOrEqual(fractional?.typicalHigh ?? 0)
    expect(summarizePrices([])).toBeNull()
    expect(summarizePrices([0, -1, Number.NaN, Number.POSITIVE_INFINITY])).toBeNull()
  })

  test('trims wide log-price outliers before final stats', () => {
    expect(trimPriceOutliers([1000, 1500, 2000, 2500, 50_000])).toEqual([1000, 1500, 2000, 2500])
    expect(summarizePrices([1000, 1500, 2000, 2500, 50_000])).toMatchObject({
      sampleSize: 4,
      min: 1000,
      median: 1750,
      max: 2500,
    })
    // Degenerate tied sample falls back to a wide 10× median fence.
    expect(trimPriceOutliers([1000, 1000, 1000, 1000, 100_000])).toEqual([1000, 1000, 1000, 1000])
  })

  test('assesses ok, suspicious-low and suspicious-high reliability', () => {
    const stats: Pick<PriceStats, 'typicalLow' | 'typicalHigh'> = {
      typicalLow: 5000,
      typicalHigh: 7000,
    }
    const fences = reliabilityFencesFromStats(stats)
    expect(fences).toEqual({ lower: 1250, upper: 28000 })
    expect(assessPriceReliability(1250, fences)).toBe('ok')
    expect(assessPriceReliability(1000, fences)).toBe('suspicious-low')
    expect(assessPriceReliability(28000, fences)).toBe('ok')
    expect(assessPriceReliability(28001, fences)).toBe('suspicious-high')
    expect(assessPriceReliability(0, fences)).toBe('suspicious-low')
  })

  test('compares position within ±10% of the median', () => {
    const stats: PriceStats = {
      sampleSize: 4,
      min: 100,
      median: 1000,
      max: 2000,
      typicalLow: 500,
      typicalHigh: 1500,
      currency: 'EUR',
    }
    expect(pricePosition(899, stats)).toBe('below')
    expect(pricePosition(900, stats)).toBe('around')
    expect(pricePosition(1000, stats)).toBe('around')
    expect(pricePosition(1100, stats)).toBe('around')
    expect(pricePosition(1101, stats)).toBe('above')
    expect(pricePosition(Number.NaN, stats)).toBe('around')
  })

  test('picks comparable fixed prices including pegged MKD, excluding self/dupes/invalid', () => {
    const items: AdSummary[] = [
      makeSummary(1, eurFixed(5000)),
      makeSummary(2, mkdFixed(307_500)),
      makeSummary(3, { kind: 'negotiable', amount: 7000, currency: 'EUR', previousAmount: null }),
      makeSummary(4, { kind: 'fixed', amount: 8000, currency: 'USD', previousAmount: null }),
      makeSummary(5, { kind: 'unknown', amount: null, currency: 'EUR', previousAmount: null }),
      makeSummary(6, eurFixed(0)),
      makeSummary(8, eurFixed(9000)),
      makeSummary(1, eurFixed(5500)),
      makeSummary(9, eurFixed(12000)),
    ]
    expect(pickComparablePrices(items, 8)).toEqual([5000, 307_500 / 61.5, 12000])
  })
})

const CAR_REGRESSION_POINTS: ReadonlyArray<readonly [number, number]> = [
  [2007, 180_000],
  [2008, 90_000],
  [2008, 160_000],
  [2009, 70_000],
  [2009, 140_000],
  [2010, 110_000],
  [2011, 60_000],
  [2011, 170_000],
  [2012, 80_000],
  [2012, 130_000],
  [2013, 100_000],
  [2014, 50_000],
]

function carRegressionSamples(
  points: ReadonlyArray<readonly [number, number]> = CAR_REGRESSION_POINTS,
) {
  return points.map(([year, mileageKm]) => ({
    year,
    mileageKm,
    price: Math.round(14_000 * Math.exp(0.08 * (year - 2015) - 0.14 * (mileageKm / 100_000))),
  }))
}

describe('robust log-linear regression fallback', () => {
  test('fits car year/mileage samples and predicts bounded typical range', () => {
    const samples = carRegressionSamples()
    const estimate = estimateCarPriceRegression(samples, { year: 2010, mileageKm: 100_000 })
    expect(estimate).not.toBeNull()
    if (!estimate) return
    const expected = Math.round(14_000 * Math.exp(0.08 * (2010 - 2015) - 0.14))
    expect(estimate.sampleSize).toBe(12)
    expect(Math.abs(estimate.median - expected) / expected).toBeLessThan(0.03)
    expect(estimate.typicalLow).toBeLessThan(estimate.median)
    expect(estimate.typicalHigh).toBeGreaterThan(estimate.median)
    expect(estimate.min).toBe(estimate.typicalLow)
    expect(estimate.max).toBe(estimate.typicalHigh)
    const withOutlier = [...samples, { year: 2011, mileageKm: 120_000, price: 250_000 }]
    const robust = estimateCarPriceRegression(withOutlier, { year: 2010, mileageKm: 100_000 })
    expect(robust?.sampleSize).toBe(12)
    expect(Math.abs((robust?.median ?? 0) - expected) / expected).toBeLessThan(0.03)
  })

  test('rejects sparse samples, missing distinctness, implausible slopes and extrapolation', () => {
    const base = carRegressionSamples()
    expect(
      estimateCarPriceRegression(base.slice(0, 7), { year: 2010, mileageKm: 100_000 }),
    ).toBeNull()
    const sameYear = base.map((sample) => ({ ...sample, year: 2010 }))
    expect(estimateCarPriceRegression(sameYear, { year: 2010, mileageKm: 100_000 })).toBeNull()
    const invertedSlopes = base.map((sample, index) => ({
      ...sample,
      price: Math.round(10_000 * Math.exp(0.15 * index)),
    }))
    expect(
      estimateCarPriceRegression(invertedSlopes, { year: 2010, mileageKm: 100_000 }),
    ).toBeNull()
    expect(estimateCarPriceRegression(base, { year: 2010, mileageKm: 100_000 })).not.toBeNull()
    expect(estimateCarPriceRegression(base, { year: 2035, mileageKm: 100_000 })).toBeNull()
    expect(estimateCarPriceRegression(base, { year: 2010, mileageKm: null })).toBeNull()
  })

  test('fits property log-area samples and rejects extreme extrapolation', () => {
    const samples = Array.from({ length: 10 }, (_, index) => {
      const areaSqm = 40 + index * 12
      return { areaSqm, price: Math.round(48_000 * (areaSqm / 80) ** 0.8) }
    })
    const estimate = estimatePropertyPriceRegression(samples, { areaSqm: 80 })
    expect(estimate).not.toBeNull()
    if (!estimate) return
    expect(estimate.sampleSize).toBe(10)
    expect(Math.abs(estimate.median - 48_000) / 48_000).toBeLessThan(0.04)
    expect(estimate.typicalLow).toBeLessThanOrEqual(estimate.median)
    expect(estimate.typicalHigh).toBeGreaterThanOrEqual(estimate.median)
    expect(estimatePropertyPriceRegression(samples, { areaSqm: 500 })).toBeNull()
    expect(estimatePropertyPriceRegression(samples.slice(0, 7), { areaSqm: 80 })).toBeNull()
  })

  test('parses car summary and detail specs tolerantly', () => {
    expect(parseVehicleYearFromSpecs(['2015 • 190.000 km'])).toBe(2015)
    expect(parseMileageKm(['2015 • 190.000 km'])).toBe(190_000)
    expect(
      parseVehicleYearFromSpecs([], [{ propertyId: 33, label: 'Година', value: '2018 г.' }]),
    ).toBe(2018)
    expect(parseMileageKm([], [{ propertyId: 36, label: 'Километри', value: '150.000 km' }])).toBe(
      150_000,
    )
  })
})

describe('structured comparable cohort plans', () => {
  test('maps car brand/model, year range, fuel and transmission into ordered tiers', () => {
    const plan = planComparableCohorts(makeAd(), carSchema)
    expect(plan).not.toBeNull()
    if (!plan) return
    expect(plan.profile).toBe('cars')
    expect(plan.level).toBe('model')
    expect(plan.metadata).toEqual({
      category: 'Автомобили',
      brand: 'BMW',
      model: '118',
      year: 2010,
    })
    expect(plan.tiers.map((tier) => tier.filters)).toEqual([
      {
        f31: '84',
        f32: '321',
        f33_from: '2008',
        f33_to: '2012',
        f54: '2',
        f55: '1',
      },
      { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012' },
      { f31: '84', f32: '321', f54: '2', f55: '1' },
      { f31: '84', f32: '321' },
    ])
    expect(plan.tiers[0]?.yearRange).toEqual({ from: 2008, to: 2012 })
    expect(plan.tiers[0]?.criteria).toEqual([
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
      { key: 'f33_from', label: 'Година', labelEn: 'Year', value: '2008 – 2012' },
      { key: 'f54', label: 'Гориво', labelEn: 'Fuel', value: 'Дизел', valueEn: 'Diesel' },
      { key: 'f55', label: 'Менувач', labelEn: 'Transmission', value: 'Рачен', valueEn: 'Manual' },
    ])
    expect(plan.tiers[1]?.yearRange).toEqual({ from: 2008, to: 2012 })
    expect(plan.regression).toMatchObject({
      kind: 'car',
      filters: { f31: '84', f32: '321' },
      targetYear: 2010,
      targetMileageKm: 190_000,
    })
  })

  test('matches model labels and skips unmapped optional controls', () => {
    const specs: AdSpec[] = [
      { propertyId: 31, label: 'Марка', value: 'BMW' },
      { propertyId: 32, label: 'Модел', value: '118' },
      { propertyId: 33, label: 'Година', value: '2010' },
      // Unknown/unsupported fuel label should not create a fake fuel constraint.
      { propertyId: 54, label: 'Гориво', value: 'Непознато' },
    ]
    const plan = planComparableCohorts(makeAd({ specs }), carSchema)
    expect(plan?.tiers.map((tier) => tier.filters)).toEqual([
      { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012' },
      { f31: '84', f32: '321' },
    ])
    expect(plan?.tiers.every((tier) => !('f54' in tier.filters))).toBe(true)
  })

  test('requires model identity and dependency match for cars', () => {
    const brandOnly = makeAd({
      specs: [{ propertyId: 31, label: 'Марка', value: 'BMW', valueId: '84' }],
    })
    expect(planComparableCohorts(brandOnly, carSchema)).toBeNull()
    const wrongParent = makeAd({
      specs: [
        { propertyId: 31, label: 'Марка', value: 'Audi', valueId: '85' },
        { propertyId: 32, label: 'Модел', value: '118', valueId: '321' },
      ],
    })
    expect(planComparableCohorts(wrongParent, carSchema)).toBeNull()
    // Missing schema controls degrade without inventing constraints.
    const minimalSchema: FilterSchema = {
      categoryId: 24,
      controls: carSchema.controls.filter((control) =>
        control.kind === 'select' ? ['f31', 'f32'].includes(control.key) : false,
      ),
    }
    const plan = planComparableCohorts(makeAd(), minimalSchema)
    expect(plan?.tiers).toHaveLength(1)
    expect(plan?.tiers[0]?.filters).toEqual({ f31: '84', f32: '321' })
    expect(plan?.tiers[0]?.criteria.map((item) => item.key)).toEqual(['f31', 'f32'])
  })

  test('builds property city/area/rooms tiers and requires an area control', () => {
    const plan = planComparableCohorts(makePropertyAd(), propertySchema)
    expect(plan).not.toBeNull()
    if (!plan) return
    expect(plan.profile).toBe('property')
    expect(plan.level).toBe('property')
    expect(plan.tiers.map((tier) => ({ filters: tier.filters, cityId: tier.cityId }))).toEqual([
      {
        filters: { f42_from: '64', f42_to: '96', f10017: '2' },
        cityId: 1,
      },
      { filters: { f42_from: '64', f42_to: '96' }, cityId: 1 },
      { filters: { f42_from: '64', f42_to: '96', f10017: '2' }, cityId: undefined },
      { filters: { f42_from: '64', f42_to: '96' }, cityId: undefined },
    ])
    expect(plan.tiers[0]?.criteria).toEqual([
      { key: 'city', label: 'Локација', labelEn: 'Location', value: 'Скопје' },
      {
        key: 'f42_from',
        label: 'Површина',
        labelEn: 'Area',
        value: '64 – 96 m²',
      },
      { key: 'f10017', label: 'Соби', labelEn: 'Rooms', value: '2 соби', valueEn: '2 rooms' },
    ])
    expect(plan.regression).toMatchObject({
      kind: 'property',
      filters: {},
      targetAreaSqm: 80,
      city: { id: 1, name: 'Скопје' },
    })
    const noAreaSchema: FilterSchema = {
      categoryId: 159,
      controls: propertySchema.controls.filter((control) => control.kind !== 'range'),
    }
    expect(planComparableCohorts(makePropertyAd(), noAreaSchema)).toBeNull()
  })

  test('builds electronics model-first tiers and generic multi-attribute tiers', () => {
    const electronics = planComparableCohorts(makeElectronicsAd(), electronicsSchema)
    expect(electronics?.level).toBe('electronics')
    expect(electronics?.tiers.map((tier) => tier.filters)).toEqual([
      { f101: '1', f102: '10', f103: '1', f104: '2' },
      { f101: '1', f102: '10', f103: '1' },
      { f101: '1', f102: '10' },
    ])
    expect(planComparableCohorts(makeElectronicsAd({ specs: [] }), electronicsSchema)).toBeNull()

    const genericAd = makeAd({
      id: 100,
      categoryId: 999,
      categoryName: 'Спорт и рекреација',
      categoryText: 'Спорт и рекреација',
      specs: [
        { propertyId: 31, label: 'Марка', value: 'Brand A', valueId: '1' },
        { propertyId: 32, label: 'Модел', value: 'Model X', valueId: '10' },
        { propertyId: 50, label: 'Боја', value: 'Бела', valueId: '2' },
      ],
    })
    const generic = planComparableCohorts(genericAd, genericSchema)
    expect(generic?.level).toBe('generic')
    expect(generic?.tiers.map((tier) => tier.filters)).toEqual([
      { f31: '1', f32: '10', f50: '2' },
      { f31: '1', f32: '10' },
    ])
    const oneAttributeSchema: FilterSchema = {
      categoryId: 999,
      controls: genericSchema.controls.filter(
        (control) => control.kind === 'select' && control.key === 'f50',
      ),
    }
    expect(planComparableCohorts(genericAd, oneAttributeSchema)).toBeNull()
  })

  test('returns null for empty schemas without fake criteria', () => {
    const empty: FilterSchema = { categoryId: 24, controls: [] }
    expect(planComparableCohorts(makeAd(), empty)).toBeNull()
    expect(planComparableCohorts(makePropertyAd(), empty)).toBeNull()
    expect(planComparableCohorts(makeElectronicsAd(), empty)).toBeNull()
  })
})

describe('computePriceContext', () => {
  test('uses documented constants and v2 cache key', () => {
    expect(PRICE_CONTEXT_TTL_SECONDS).toBe(3600)
    expect(MIN_SAMPLE_SIZE).toBe(4)
    expect(MAX_PAGES_PER_TIER).toBe(3)
    expect(PRICE_CONTEXT_ENGINE_VERSION).toBe(2)
    expect(priceContextCacheKey(makeAd({ price: eurFixed(5000) }))).toBe(
      'price-context:v2:100:EUR:5000',
    )
    expect(buildSamplePages(10)).toEqual([1, 5, 10])
    expect(buildSamplePages(2000)).toEqual([1, 250, 500])
    expect(MAX_SAMPLE_PAGE).toBe(500)
    const capped = capComparablePrices(
      Array.from({ length: 70 }, (_, index) => 1000 + index * 10),
      60,
    )
    expect(capped).toHaveLength(60)
    expect(capped[0]).toBe(1000)
    expect(capped[capped.length - 1]).toBe(1690)
  })

  test('returns null without searching for ineligible ads or unmappable profiles', async () => {
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf([])
    }
    const ineligible = [
      makeAd({ categoryId: null }),
      makeAd({
        price: { kind: 'negotiable', amount: 5000, currency: 'EUR', previousAmount: null },
      }),
      makeAd({ price: { kind: 'unknown', amount: null, currency: 'EUR', previousAmount: null } }),
      makeAd({ price: eurFixed(0) }),
      makeAd({ specs: [{ propertyId: 31, label: 'Марка', value: 'BMW', valueId: '84' }] }),
    ]
    const results = await Promise.all(
      ineligible.map((ad) => computePriceContext(ad, search, async () => carSchema)),
    )
    expect(results).toEqual(ineligible.map(() => null))
    expect(await computePriceContext(makeAd(), search, async () => emptySchema)).toBeNull()
    expect(
      await computePriceContext(makePropertyAd(), search, async () => propertyNoAreaSchema),
    ).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('walks car tiers in order, excludes self/dupes/invalid prices and stops when enough', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5200) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if (calls.length === 1) {
        return resultOf([
          makeSummary(100, eurFixed(3000)),
          makeSummary(201, eurFixed(4000)),
          makeSummary(201, eurFixed(4500)),
          makeSummary(202, {
            kind: 'negotiable',
            amount: 5000,
            currency: 'EUR',
            previousAmount: null,
          }),
          makeSummary(203, { kind: 'fixed', amount: 6000, currency: 'USD', previousAmount: null }),
          makeSummary(204, eurFixed(0)),
        ])
      }
      return resultOf(makeAds(301, [4000, 5000, 6000, 7000]))
    }
    const context = await computePriceContext(ad, search, async () => carSchema)
    expect(context).toMatchObject({
      sampleSize: 4,
      min: 4000,
      median: 5500,
      max: 7000,
      typicalLow: 4750,
      typicalHigh: 6250,
      currency: 'EUR',
      categoryId: 24,
      adPrice: 5200,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
    })
    expect(context?.comparable).toMatchObject({
      category: 'Автомобили',
      brand: 'BMW',
      model: '118',
      year: 2010,
      yearRange: { from: 2008, to: 2012 },
      level: 'model',
      filters: { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012' },
    })
    expect(context?.comparable.criteria).toEqual([
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
      { key: 'f33_from', label: 'Година', labelEn: 'Year', value: '2008 – 2012' },
    ])
    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      q: '',
      categoryId: 24,
      cityId: null,
      sort: 'price_asc',
      page: 1,
      filters: { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012', f54: '2', f55: '1' },
    })
    expect(calls[1]).toMatchObject({
      q: '',
      page: 1,
      filters: { f31: '84', f32: '321', f33_from: '2008', f33_to: '2012' },
    })
  })

  test('samples middle and last pages per tier and spends at most 3 pages per tier', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(5200) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      const page = params.page ?? 1
      return resultOf(makeAds(page * 100, [4000]), { total: 200, totalPages: 5, page })
    }
    // Drop mileage so the car profile has no regression fallback after tiers.
    ad.specs = CAR_SPECS.filter((spec) => spec.propertyId !== 36)
    const context = await computePriceContext(ad, search, async () => carSchema)
    expect(context).toBeNull()
    expect(calls).toHaveLength(4 * MAX_PAGES_PER_TIER)
    expect(calls.map((call) => call.page)).toEqual([1, 3, 5, 1, 3, 5, 1, 3, 5, 1, 3, 5])
    expect(calls.every((call) => call.sort === 'price_asc' && call.categoryId === 24)).toBe(true)
    const tierFilters = new Set(
      calls.map((call) =>
        Object.entries(call.filters)
          .toSorted(([left], [right]) => left.localeCompare(right))
          .map(([k, v]) => `${k}=${v}`)
          .join('&'),
      ),
    )
    expect(tierFilters.size).toBe(4)
  })

  test('uses structured property cohort including city and area/rooms criteria', async () => {
    const ad = makePropertyAd({ id: 100, price: eurFixed(41_000) })
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf(makeAds(401, [36_000, 40_000, 44_000, 48_000]))
    }
    const context = await computePriceContext(ad, search, async () => propertySchema)
    expect(context).toMatchObject({
      sampleSize: 4,
      min: 36_000,
      median: 42_000,
      max: 48_000,
      typicalLow: 39_000,
      typicalHigh: 45_000,
      adPrice: 41_000,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
      categoryId: 159,
    })
    expect(context?.comparable).toMatchObject({
      level: 'property',
      cityId: 1,
      cityName: 'Скопје',
      filters: { f42_from: '64', f42_to: '96', f10017: '2' },
    })
    expect(context?.comparable.criteria.map((item) => item.key)).toEqual([
      'city',
      'f42_from',
      'f10017',
    ])
    expect(calls).toEqual([
      {
        q: '',
        categoryId: 159,
        cityId: 1,
        priceFrom: null,
        priceTo: null,
        sort: 'price_asc',
        page: 1,
        filters: { f42_from: '64', f42_to: '96', f10017: '2' },
      },
    ])
  })

  test('converts pegged MKD target and samples to EUR and flags suspicious prices', async () => {
    const mkdAd = makeElectronicsAd({ id: 100, price: mkdFixed(36_900) }) // €600
    const search = async (): Promise<SearchResult> =>
      resultOf([
        makeSummary(201, eurFixed(500)),
        makeSummary(202, mkdFixed(36_900)), // €600
        makeSummary(203, eurFixed(700)),
        makeSummary(204, eurFixed(800)),
      ])
    const context = await computePriceContext(mkdAd, search, async () => electronicsSchema)
    expect(context).toMatchObject({
      adPrice: 600,
      currency: 'EUR',
      sampleSize: 4,
      min: 500,
      median: 650,
      max: 800,
      reliability: 'ok',
      basis: 'cohort',
      comparable: { level: 'electronics' },
    })
    expect(context?.comparable.criteria.map((item) => item.key)).toEqual([
      'f101',
      'f102',
      'f103',
      'f104',
    ])

    const cheapAd = makeElectronicsAd({ id: 100, price: eurFixed(20) })
    const lowContext = await computePriceContext(cheapAd, search, async () => electronicsSchema)
    expect(lowContext?.reliability).toBe('suspicious-low')
    const expensiveAd = makeElectronicsAd({ id: 100, price: eurFixed(5000) })
    const highContext = await computePriceContext(
      expensiveAd,
      search,
      async () => electronicsSchema,
    )
    expect(highContext?.reliability).toBe('suspicious-high')
  })

  test('falls back to robust property model regression only when cohorts are sparse and gated', async () => {
    const ad = makePropertyAd({
      id: 100,
      price: eurFixed(48_000),
      cityId: 1,
      cityName: 'Скопје',
      specs: [{ propertyId: 42, label: 'Површина', value: '80 m²' }],
    })
    const broadItems = [40, 50, 60, 70, 80, 90, 100, 110, 120, 140].map((area, index) =>
      makeSummary(201 + index, eurFixed(Math.round(48_000 * (area / 80) ** 0.8)), [`${area} m²`]),
    )
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if ('f42_from' in params.filters) return resultOf(makeAds(301, [40_000, 42_000, 44_000]))
      return resultOf(broadItems)
    }
    const context = await computePriceContext(ad, search, async () => propertySchema)
    expect(context).toMatchObject({
      basis: 'model-regression',
      reliability: 'ok',
      categoryId: 159,
      adPrice: 48_000,
      sampleSize: 10,
    })
    expect(context?.reliability).toBe('ok')
    expect(context?.comparable).toMatchObject({
      level: 'property',
      filters: {},
      cityId: 1,
      cityName: 'Скопје',
    })
    expect(context?.comparable.criteria.map((item) => item.key)).toEqual(['city', 'feature:area'])
    expect(context?.median).toBeGreaterThan(30_000)
    expect(context?.typicalLow).toBeLessThanOrEqual(context?.median ?? 0)
    expect(context?.typicalHigh).toBeGreaterThanOrEqual(context?.median ?? 0)
    expect(calls.map((call) => ({ filters: call.filters, cityId: call.cityId }))).toEqual([
      { filters: { f42_from: '64', f42_to: '96' }, cityId: 1 },
      { filters: { f42_from: '64', f42_to: '96' }, cityId: null },
      { filters: {}, cityId: 1 },
    ])

    const gatedCalls: SearchSourceParams[] = []
    const gatedSearch = async (params: SearchSourceParams): Promise<SearchResult> => {
      gatedCalls.push(params)
      if ('f42_from' in params.filters) return resultOf(makeAds(301, [40_000]))
      return resultOf(broadItems.slice(0, 7))
    }
    expect(await computePriceContext(ad, gatedSearch, async () => propertySchema)).toBeNull()
    expect(gatedCalls.map((call) => ({ filters: call.filters, cityId: call.cityId }))).toEqual([
      { filters: { f42_from: '64', f42_to: '96' }, cityId: 1 },
      { filters: { f42_from: '64', f42_to: '96' }, cityId: null },
      { filters: {}, cityId: 1 },
      { filters: {}, cityId: null },
    ])
  })

  test('falls back to robust car model regression after sparse tier ladder', async () => {
    const ad = makeAd({ id: 100, price: eurFixed(8000) })
    const calls: SearchSourceParams[] = []
    const carRegressionItems = CAR_REGRESSION_POINTS.map(([year, mileageKm], index) =>
      makeSummary(
        201 + index,
        eurFixed(
          Math.round(14_000 * Math.exp(0.08 * (year - 2015) - 0.14 * (mileageKm / 100_000))),
        ),
        [`${year}`, `${String(mileageKm).replace(/\B(?=(\d{3})+(?!\d))/g, '.')} km`],
      ),
    )
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      if (calls.length <= 4) return resultOf(makeAds(500 + calls.length * 10, [4000, 5000]))
      return resultOf(carRegressionItems)
    }
    const context = await computePriceContext(ad, search, async () => carSchema)
    expect(context).toMatchObject({
      basis: 'model-regression',
      categoryId: 24,
      sampleSize: 12,
      reliability: 'ok',
    })
    expect(context?.comparable).toMatchObject({
      level: 'model',
      brand: 'BMW',
      model: '118',
      year: 2010,
      filters: { f31: '84', f32: '321' },
    })
    expect(context?.comparable.criteria).toEqual([
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
      { key: 'feature:year', label: 'Година', labelEn: 'Year', value: '2010' },
      { key: 'feature:mileage', label: 'Километри', labelEn: 'Mileage', value: '190000 km' },
    ])
    expect(calls).toHaveLength(5)
    expect(calls[4]).toMatchObject({
      categoryId: 24,
      cityId: null,
      filters: { f31: '84', f32: '321' },
    })
  })

  test('returns null for electronics sparse cohort without category/brand fallback', async () => {
    const ad = makeElectronicsAd()
    const calls: SearchSourceParams[] = []
    const search = async (params: SearchSourceParams): Promise<SearchResult> => {
      calls.push(params)
      return resultOf(makeAds(501, [500, 700]))
    }
    expect(await computePriceContext(ad, search, async () => electronicsSchema)).toBeNull()
    expect(calls).toHaveLength(3)
    expect(calls.every((call) => call.categoryId === 559 && call.q === '')).toBe(true)
    expect(calls[0]?.filters).toEqual({ f101: '1', f102: '10', f103: '1', f104: '2' })
    expect(calls[1]?.filters).toEqual({ f101: '1', f102: '10', f103: '1' })
    expect(calls[2]?.filters).toEqual({ f101: '1', f102: '10' })
  })
})
