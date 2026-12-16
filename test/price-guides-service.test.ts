import { afterEach, describe, expect, test } from 'bun:test'

import type { AdSummary, Price, SearchResult, SearchSourceParams } from '#/lib/domain'
import type { FilterOption, FilterSchema } from '#/lib/filters'
import { resolvePriceGuide, type PriceGuideSeed } from '#/lib/price-guides'
import {
  PRICE_GUIDE_ENGINE_VERSION,
  PRICE_GUIDE_MAX_ACTIVE_LISTINGS,
  PRICE_GUIDE_MAX_COMPARABLE_PRICES,
  PRICE_GUIDE_MAX_PAGES_PER_COHORT,
  PRICE_GUIDE_MAX_SAMPLE_PAGE,
  PRICE_GUIDE_MAX_SEARCH_CALLS,
  PRICE_GUIDE_TTL_SECONDS,
  computePriceGuideData,
  getPriceGuideForSlug,
  priceGuideCacheKey,
  resolvePriceGuideModel,
  type PriceGuideSearch,
} from '#/server/services/price-guides.server'

const originalFetch = globalThis.fetch
const originalConsoleError = console.error

afterEach(() => {
  globalThis.fetch = originalFetch
  console.error = originalConsoleError
})

function silenceConsoleError(): void {
  console.error = () => {}
}

function seedOf(slug: string): PriceGuideSeed {
  const seed = resolvePriceGuide(slug)
  if (!seed) throw new Error(`missing guide fixture: ${slug}`)
  return seed
}

function eurFixed(amount: number): Price {
  return { kind: 'fixed', amount, currency: 'EUR', previousAmount: null }
}

function makeAd(id: number, amount: number, promoted = false): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: eurFixed(amount),
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted, highlighted: false, company: false, isNew: false, urgent: false },
  }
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

function makeSearch(
  handler: (params: SearchSourceParams) => SearchResult | Promise<SearchResult>,
): { search: PriceGuideSearch; calls: SearchSourceParams[] } {
  const calls: SearchSourceParams[] = []
  const search: PriceGuideSearch = async (params) => {
    calls.push(params)
    return await handler(params)
  }
  return { search, calls }
}

const BRAND_OPTIONS: FilterOption[] = [
  { value: '84', label: 'BMW' },
  { value: '81', label: 'Audi' },
  { value: '134', label: 'VW Volkswagen' },
  { value: '123', label: 'Renault' },
  { value: '128', label: 'Skoda' },
  { value: '118', label: 'Opel' },
]

const MODEL_OPTIONS: FilterOption[] = [
  { value: '321', label: '118', parentValue: '84' },
  { value: '323', label: '320', parentValue: '84' },
  { value: '322', label: 'A4', parentValue: '81' },
  { value: '900', label: 'Golf', parentValue: '134' },
  { value: '901', label: 'Golf 7', parentValue: '134' },
  { value: '910', label: 'Clio', parentValue: '123' },
  { value: '920', label: 'Octavia', parentValue: '128' },
  { value: '930', label: 'Astra', parentValue: '118' },
]

function makeSchema(options: { includeYear?: boolean } = {}): FilterSchema {
  const includeYear = options.includeYear ?? true
  return {
    categoryId: 24,
    controls: [
      {
        kind: 'select',
        key: 'f31',
        propertyId: 31,
        label: 'Марка',
        labelEn: 'Brand',
        multiple: false,
        options: BRAND_OPTIONS,
        display: 'combobox',
        group: 'primary',
      },
      {
        kind: 'select',
        key: 'f32',
        propertyId: 32,
        label: 'Модел',
        labelEn: 'Model',
        multiple: false,
        options: MODEL_OPTIONS,
        dependsOn: 'f31',
        display: 'combobox',
        group: 'primary',
      },
      ...(includeYear
        ? [
            {
              kind: 'range' as const,
              fromKey: 'f33_from',
              toKey: 'f33_to',
              propertyId: 33,
              label: 'Година',
              labelEn: 'Year',
              presets: [],
              group: 'more' as const,
            },
          ]
        : []),
    ],
  }
}

describe('price guide service constants and cache key', () => {
  test('uses versioned cache key, 1h TTL and bounded Phase 3 sampling constants', () => {
    expect(PRICE_GUIDE_ENGINE_VERSION).toBe(1)
    expect(PRICE_GUIDE_TTL_SECONDS).toBe(3600)
    expect(PRICE_GUIDE_MAX_PAGES_PER_COHORT).toBe(3)
    expect(PRICE_GUIDE_MAX_SAMPLE_PAGE).toBe(500)
    expect(PRICE_GUIDE_MAX_COMPARABLE_PRICES).toBe(60)
    expect(PRICE_GUIDE_MAX_ACTIVE_LISTINGS).toBe(6)
    expect(PRICE_GUIDE_MAX_SEARCH_CALLS).toBe(16)
    expect(priceGuideCacheKey(seedOf('bmw-118'))).toBe('price-guide:v1:bmw-118')
  })

  test('unknown slugs return unavailable without any upstream call', async () => {
    let fetchCalls = 0
    const offline = Object.assign(
      () => {
        fetchCalls += 1
        return Promise.reject(new Error('offline test'))
      },
      { preconnect: () => undefined },
    )
    globalThis.fetch = offline
    expect(await getPriceGuideForSlug('not-a-guide')).toEqual({
      available: false,
      reason: 'unknown-guide',
    })
    expect(await getPriceGuideForSlug('')).toEqual({ available: false, reason: 'unknown-guide' })
    expect(fetchCalls).toBe(0)
  })
})

describe('resolvePriceGuideModel', () => {
  test('resolves brand and alias-matched model options parented to the brand value', () => {
    const schema = makeSchema()
    const bmw = resolvePriceGuideModel(seedOf('bmw-118'), schema)
    expect(bmw?.modelValue).toBe('321')
    expect(bmw?.filters).toEqual({ f31: '84', f32: '321' })
    expect(bmw?.criteria).toEqual([
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
    ])

    const golf = resolvePriceGuideModel(seedOf('vw-golf'), schema)
    expect(golf?.filters).toEqual({ f31: '134', f32: '900' })

    const clashSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          options: BRAND_OPTIONS,
          display: 'combobox',
          group: 'primary',
        },
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          options: [
            { value: '901', label: 'Golf 7', parentValue: '134' },
            { value: '900', label: 'GOLF', parentValue: '134' },
          ],
          dependsOn: 'f31',
          display: 'combobox',
          group: 'primary',
        },
      ],
    }
    // Alias order: 'Golf' is tried before 'Golf 7'; folded matching is case-insensitive.
    expect(resolvePriceGuideModel(seedOf('vw-golf'), clashSchema)?.modelValue).toBe('900')
  })

  test('matches diacritics-insensitively and rejects wrong parents or missing options', () => {
    const accented: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          options: BRAND_OPTIONS,
          display: 'combobox',
          group: 'primary',
        },
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          options: [{ value: '920', label: 'Octávia', parentValue: '128' }],
          dependsOn: 'f31',
          display: 'combobox',
          group: 'primary',
        },
      ],
    }
    expect(resolvePriceGuideModel(seedOf('skoda-octavia'), accented)?.filters).toEqual({
      f31: '128',
      f32: '920',
    })

    const wrongParent = resolvePriceGuideModel(seedOf('bmw-118'), {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          options: [{ value: '84', label: 'BMW' }],
          display: 'combobox',
          group: 'primary',
        },
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          options: [{ value: '321', label: '118', parentValue: '99' }],
          display: 'combobox',
          group: 'primary',
        },
      ],
    })
    expect(wrongParent).toBeNull()
    expect(
      resolvePriceGuideModel(seedOf('bmw-118'), makeSchema({ includeYear: false })),
    ).not.toBeNull()
    expect(resolvePriceGuideModel(seedOf('bmw-118'), { categoryId: 24, controls: [] })).toBeNull()
  })

  test('returns unavailable without searching when the model control is missing', async () => {
    const seed = seedOf('bmw-118')
    const { search, calls } = makeSearch(() => {
      throw new Error('should not search')
    })
    const data = await computePriceGuideData(seed, search, async () => ({
      categoryId: 24,
      controls: makeSchema().controls.filter(
        (control) => !(control.kind === 'select' && control.key === 'f32'),
      ),
    }))
    expect(data).toEqual({ available: false, reason: 'model-unavailable' })
    expect(calls).toHaveLength(0)
  })
})

describe('computePriceGuideData', () => {
  test('samples overall stats, year bands and active listings within bounded calls', async () => {
    silenceConsoleError()
    const seed = seedOf('bmw-118')
    const { search, calls } = makeSearch((params) => {
      if (params.sort === 'newest') {
        return resultOf(
          [
            makeAd(700, 5800, true),
            makeAd(700, 5800),
            makeAd(701, 6000),
            makeAd(702, 6100),
            makeAd(703, 6200),
            makeAd(704, 6300),
            makeAd(705, 6400),
            makeAd(706, 6500),
          ],
          { total: 123, totalPages: 9 },
        )
      }
      const from = params.filters.f33_from
      const to = params.filters.f33_to
      if (from === '2021' && to === '2026') {
        // Below MIN_SAMPLE_SIZE: band must be skipped.
        return resultOf([makeAd(1001, 20_000), makeAd(1002, 21_000)], {
          total: 2,
          totalPages: 1,
        })
      }
      if (from === '2016' && to === '2020') {
        const page = params.page ?? 1
        if (page === 1) {
          return resultOf([makeAd(1101, 8000), makeAd(1102, 8200)], {
            total: 5,
            totalPages: 10,
          })
        }
        if (page === 5) {
          return resultOf([makeAd(1103, 8400), makeAd(1104, 8600)], {
            total: 5,
            totalPages: 10,
          })
        }
        if (page === 10) {
          return resultOf([makeAd(1105, 8800)], { total: 5, totalPages: 10 })
        }
      }
      if (from === '2011' && to === '2015') {
        throw new Error('band upstream failure')
      }
      if (from === '2006' && to === '2010') {
        return resultOf(
          [makeAd(1201, 3000), makeAd(1202, 3200), makeAd(1203, 3400), makeAd(1204, 3600)],
          { total: 4, totalPages: 1 },
        )
      }
      const page = params.page ?? 1
      if (page === 1) {
        return resultOf([makeAd(1, 5000), makeAd(2, 5200), makeAd(3, 5400), makeAd(4, 5600)], {
          total: 7,
          totalPages: 5,
        })
      }
      if (page === 3) {
        return resultOf([makeAd(5, 5800), makeAd(6, 6000)], { total: 7, totalPages: 5 })
      }
      if (page === 5) {
        // Duplicate id and huge price must be ignored by the shared dedupe helper.
        return resultOf([makeAd(7, 6200), makeAd(1, 99_999)], { total: 7, totalPages: 5 })
      }
      throw new Error(`unexpected page ${page}`)
    })

    const data = await computePriceGuideData(seed, search, async () => makeSchema())
    expect(data.available).toBe(true)
    if (!data.available) return

    expect(data.filters).toEqual({ f31: '84', f32: '321' })
    expect(data.criteria.map((item) => `${item.key}:${item.value}`)).toEqual(['f31:BMW', 'f32:118'])
    expect(data.searchState).toEqual({ cat: 24, f31: '84', f32: '321' })
    expect(data.searchQuery).toBe('?cat=24&f31=84&f32=321')

    expect(data.stats).toEqual({
      sampleSize: 7,
      min: 5000,
      max: 6200,
      median: 5600,
      typicalLow: 5300,
      typicalHigh: 5900,
      currency: 'EUR',
    })

    expect(data.yearBands).toEqual([
      {
        key: '2016-2020',
        label: '2016–2020',
        labelEn: '2016–2020',
        from: 2016,
        to: 2020,
        stats: {
          sampleSize: 5,
          min: 8000,
          max: 8800,
          median: 8400,
          typicalLow: 8200,
          typicalHigh: 8600,
          currency: 'EUR',
        },
      },
      {
        key: '2006-2010',
        label: '2006–2010',
        labelEn: '2006–2010',
        from: 2006,
        to: 2010,
        stats: {
          sampleSize: 4,
          min: 3000,
          max: 3600,
          median: 3300,
          typicalLow: 3150,
          typicalHigh: 3450,
          currency: 'EUR',
        },
      },
    ])

    expect(data.activeListingsUnavailable).toBe(false)
    expect(data.sourceTotal).toBe(123)
    expect(data.activeListings.map((item) => item.id)).toEqual([700, 701, 702, 703, 704, 705])

    const overallCalls = calls.filter(
      (call) => call.sort === 'price_asc' && call.filters.f33_from === undefined,
    )
    expect(overallCalls.map((call) => call.page)).toEqual([1, 3, 5])
    for (const call of overallCalls) {
      expect(call).toMatchObject({
        q: '',
        categoryId: 24,
        cityId: null,
        priceFrom: null,
        priceTo: null,
        filters: { f31: '84', f32: '321' },
      })
    }

    const activeCalls = calls.filter((call) => call.sort === 'newest')
    expect(activeCalls).toHaveLength(1)
    expect(activeCalls[0]).toMatchObject({
      q: '',
      categoryId: 24,
      cityId: null,
      priceFrom: null,
      priceTo: null,
      page: 1,
      filters: { f31: '84', f32: '321' },
    })

    const band2016 = calls
      .filter(
        (call) =>
          call.sort === 'price_asc' &&
          call.filters.f33_from === '2016' &&
          call.filters.f33_to === '2020',
      )
      .map((call) => call.page)
      .toSorted((left, right) => (left ?? 0) - (right ?? 0))
    expect(band2016).toEqual([1, 5, 10])
    for (const call of calls) {
      if (call.filters.f33_from === undefined && call.sort === 'price_asc') continue
      if (call.sort === 'newest') continue
      expect(call.filters.f31).toBe('84')
      expect(call.filters.f32).toBe('321')
    }
    expect(calls.length).toBeLessThanOrEqual(PRICE_GUIDE_MAX_SEARCH_CALLS)
    expect(calls).toHaveLength(10)
  })

  test('returns null stats when fewer than 4 samples and skips bands without year control', async () => {
    const seed = seedOf('bmw-118')
    const { search, calls } = makeSearch((params) => {
      if (params.sort === 'newest') {
        return resultOf([makeAd(700, 9000)], { total: 1, totalPages: 1 })
      }
      return resultOf([makeAd(1, 5000), makeAd(2, 5200)], { total: 2, totalPages: 1 })
    })
    const data = await computePriceGuideData(seed, search, async () =>
      makeSchema({ includeYear: false }),
    )
    expect(data.available).toBe(true)
    if (!data.available) return
    expect(data.stats).toBeNull()
    expect(data.yearBands).toEqual([])
    expect(data.activeListings.map((item) => item.id)).toEqual([700])
    expect(data.sourceTotal).toBe(1)
    expect(calls).toHaveLength(2)
  })

  test('keeps partial stats when active listings search fails', async () => {
    silenceConsoleError()
    const seed = seedOf('bmw-118')
    const { search, calls } = makeSearch((params) => {
      if (params.sort === 'newest') throw new Error('active failure')
      return resultOf([makeAd(1, 5000), makeAd(2, 5200), makeAd(3, 5400), makeAd(4, 5600)], {
        total: 4,
        totalPages: 1,
      })
    })
    const data = await computePriceGuideData(seed, search, async () =>
      makeSchema({ includeYear: false }),
    )
    expect(data.available).toBe(true)
    if (!data.available) return
    expect(data.stats?.sampleSize).toBe(4)
    expect(data.activeListings).toEqual([])
    expect(data.activeListingsUnavailable).toBe(true)
    expect(data.sourceTotal).toBe(0)
    expect(calls).toHaveLength(2)
  })

  test('returns unavailable when schema loading or overall sampling fails', async () => {
    silenceConsoleError()
    const seed = seedOf('bmw-118')

    const schemaFailure = makeSearch(() => {
      throw new Error('should not search')
    })
    expect(
      await computePriceGuideData(seed, schemaFailure.search, async () => {
        throw new Error('schema failure')
      }),
    ).toEqual({ available: false, reason: 'upstream-unavailable' })
    expect(schemaFailure.calls).toHaveLength(0)

    const overallFailure = makeSearch(() => {
      throw new Error('overall failure')
    })
    expect(
      await computePriceGuideData(seed, overallFailure.search, async () => makeSchema()),
    ).toEqual({ available: false, reason: 'upstream-unavailable' })
    expect(overallFailure.calls).toHaveLength(1)
  })
})
