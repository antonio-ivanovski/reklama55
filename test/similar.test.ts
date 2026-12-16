import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import type { AdDetail, AdSpec, AdSummary, Price } from '#/lib/domain'
import { normalizeFilterSchema, type FilterSchema, type RawFilterControl } from '#/lib/filters'
import { mapAdSpecFilters } from '#/lib/price-cohorts'
import {
  SIMILAR_MAX_SEARCHES,
  dedupeAndRankSimilarCandidates,
  planSimilarQuery,
  toSimilarChoices,
  validateSimilarSelection,
} from '#/lib/similar'
import { clearMemoryCache } from '#/server/cache.server'
import { getSimilarAds, getSimilarAdsForIdData } from '#/server/services/ads.server'

const originalFetch = globalThis.fetch

const CAR_FILTER_VALUES: RawFilterControl[] = [
  {
    controlID: 'f31',
    title: 'Марка',
    searchControlType: 1,
    multiple: false,
    rank: 1,
    items: [
      { title: 'Audi', value: '85', rank: 1, parentId: null },
      { title: 'BMW', value: '84', rank: 2, parentId: null },
    ],
  },
  {
    controlID: 'f32',
    title: 'Модел',
    searchControlType: 1,
    multiple: false,
    rank: 2,
    items: [
      { title: 'A4', value: '322', rank: 1, parentId: 85 },
      { title: '320', value: '323', rank: 2, parentId: 84 },
    ],
  },
  {
    controlID: 'f33_from',
    title: 'Година',
    searchControlType: 1,
    multiple: false,
    rank: 3,
    items: [],
  },
  {
    controlID: 'f33_to',
    title: 'Година',
    searchControlType: 1,
    multiple: false,
    rank: 4,
    items: [],
  },
  {
    controlID: 'f36_from',
    title: 'Километри',
    searchControlType: 1,
    multiple: false,
    rank: 5,
    items: [],
  },
  {
    controlID: 'f36_to',
    title: 'Километри',
    searchControlType: 1,
    multiple: false,
    rank: 6,
    items: [],
  },
  {
    controlID: 'f54',
    title: 'Гориво',
    searchControlType: 1,
    multiple: false,
    rank: 7,
    items: [
      { title: 'Бензин', value: '1', rank: 1, parentId: null },
      { title: 'Дизел', value: '2', rank: 2, parentId: null },
    ],
  },
  {
    controlID: 'f55',
    title: 'Менувач',
    searchControlType: 1,
    multiple: false,
    rank: 8,
    items: [
      { title: 'Рачен', value: '1', rank: 1, parentId: null },
      { title: 'Автомат', value: '2', rank: 2, parentId: null },
    ],
  },
  {
    controlID: 'f56',
    title: 'Каросерија',
    searchControlType: 1,
    multiple: false,
    rank: 9,
    items: [{ title: 'Седан', value: '1', rank: 1, parentId: null }],
  },
  {
    controlID: 'f57',
    title: 'Боја',
    searchControlType: 1,
    multiple: false,
    rank: 10,
    items: [{ title: 'Црна', value: '1', rank: 1, parentId: null }],
  },
]

const CAR_DETAIL_SPECS: AdSpec[] = [
  { propertyId: 31, label: 'Марка', value: 'Audi' },
  { propertyId: 32, label: 'Модел', value: 'A4' },
  { propertyId: 33, label: 'Година', value: '2018' },
  { propertyId: 36, label: 'Километри', value: '150.000 km' },
  { propertyId: 54, label: 'Гориво', value: 'Дизел' },
  { propertyId: 55, label: 'Менувач', value: 'Автомат' },
  { propertyId: 56, label: 'Каросерија', value: 'Седан' },
  { propertyId: 57, label: 'Боја', value: 'Црна' },
]

interface UpstreamCalls {
  urls: URL[]
}

let calls: UpstreamCalls
let adDetails: Map<number, Record<string, unknown>>
let searchRows: Array<Record<string, unknown>>
let searchResponder: ((url: URL) => Array<Record<string, unknown>>) | null
let upstreamFailure: 'search' | 'detail' | null

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function row(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    title: `Listing ${id}`,
    price: '10000',
    currency: '€',
    categoryId: 24,
    cityId: 1,
    subTitle: '',
    isTopAd: false,
    ...overrides,
  }
}

function rawDetail(
  id: number,
  specs: AdSpec[] = CAR_DETAIL_SPECS,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    adId: id,
    createdDate: '2026-12-15T10:00:00',
    title: 'Audi A4',
    price: '10000',
    currencyType: '€',
    cityId: 1,
    fullCityText: 'Скопје',
    fullCategoryName: 'Автомобили',
    description: '<p>Clean</p>',
    mainImage: null,
    largeImageList: [],
    smallImageList: [],
    adProperties: specs.map((spec, index) => ({
      propertyId: spec.propertyId ?? index + 1,
      title: spec.label,
      value: spec.value,
    })),
    ...overrides,
  }
}

function stubUpstream(): void {
  calls = { urls: [] }
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(rawUrl)
      calls.urls.push(url)
      if (url.pathname.endsWith('/GetCategories')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 24,
              parentId: null,
              title: 'Автомобили',
              rank: 1,
              hasChilds: false,
              level: 1,
            },
          ],
        })
      }
      if (url.pathname.endsWith('/GetCities')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 1,
              parentId: null,
              name: 'Скопје',
              latitude: null,
              longitude: null,
              hasChilds: false,
            },
          ],
        })
      }
      if (url.pathname.endsWith('/GetSearchProperties')) {
        return jsonResponse({ status: true, values: CAR_FILTER_VALUES })
      }
      if (url.pathname.endsWith('/Search')) {
        if (upstreamFailure === 'search') {
          return jsonResponse({ status: false, errorCode: 500, message: 'RAW SEARCH SECRET' })
        }
        return jsonResponse({
          status: true,
          totalAds: searchRows.length,
          totalPages: 1,
          values: searchResponder ? searchResponder(url) : searchRows,
        })
      }
      if (url.pathname.includes('/GetAdById/')) {
        if (upstreamFailure === 'detail') {
          return jsonResponse({ status: false, errorCode: 500, message: 'RAW DETAIL SECRET' })
        }
        const id = Number(url.pathname.split('/').pop())
        const detail = adDetails.get(id)
        if (!detail) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        return jsonResponse({ status: true, values: [detail], userDetails: [] })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

const SIMILAR_UNAVAILABLE_MESSAGE =
  'Similar listings are temporarily unavailable. Try again shortly.'

async function rejectionMessage(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function searchUrls(): URL[] {
  return calls.urls.filter((url) => url.pathname.endsWith('/Search'))
}

function detailUrls(): URL[] {
  return calls.urls.filter((url) => url.pathname.includes('/GetAdById/'))
}

function makeSchema(): FilterSchema {
  return normalizeFilterSchema(24, CAR_FILTER_VALUES)
}

function makeAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 1,
    title: 'Audi A4',
    price: { kind: 'fixed', amount: 10_000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: CAR_DETAIL_SPECS,
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    description: '',
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: 'Автомобили',
    seller: null,
    originalUrl: 'https://reklama5.mk/AdDetails?ad=1',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

function makeSummary(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  const price: Price = { kind: 'fixed', amount: 10_000, currency: 'EUR', previousAmount: null }
  return {
    id,
    title: `Listing ${id}`,
    price,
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
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

beforeEach(() => {
  clearMemoryCache()
  adDetails = new Map()
  searchRows = []
  searchResponder = null
  upstreamFailure = null
  stubUpstream()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('shared similar-spec mapping', () => {
  test('maps all valid cohort specs with stable keys and independent of price', () => {
    const schema = makeSchema()
    const mapped = mapAdSpecFilters({ specs: CAR_DETAIL_SPECS }, schema)
    const byKey = new Map(mapped.map((entry) => [entry.key, entry]))

    expect([...byKey.keys()].toSorted()).toEqual([
      'f31',
      'f32',
      'f33',
      'f36',
      'f54',
      'f55',
      'f56',
      'f57',
    ])
    expect(byKey.get('f31')).toMatchObject({
      label: 'Марка',
      value: 'Audi',
      propertyId: 31,
      filters: { f31: '85' },
      role: 'brand',
    })
    expect(byKey.get('f32')).toMatchObject({
      label: 'Модел',
      value: 'A4',
      propertyId: 32,
      parentKey: 'f31',
      filters: { f32: '322' },
      role: 'model',
    })
    expect(byKey.get('f33')).toMatchObject({
      propertyId: 33,
      filters: { f33_from: '2016', f33_to: '2020' },
      range: { from: 2016, to: 2020 },
      role: 'year',
    })
    expect(byKey.get('f36')).toMatchObject({
      propertyId: 36,
      filters: { f36_from: '120000', f36_to: '180000' },
      range: { from: 120000, to: 180000 },
      role: 'mileage',
    })
    // Additional mapped specs beyond the car price-cohort subset are included.
    expect(byKey.get('f56')).toMatchObject({ filters: { f56: '1' }, value: 'Седан' })
    expect(byKey.get('f57')).toMatchObject({ filters: { f57: '1' }, value: 'Црна' })

    const choices = toSimilarChoices(mapped)
    expect(choices).toHaveLength(8)
    expect(choices.find((choice) => choice.key === 'f32')).toEqual({
      key: 'f32',
      label: 'Модел',
      value: 'A4',
      propertyId: 32,
      parentKey: 'f31',
    })

    // Mapping and auto planning work even when the ad has no comparable fixed price.
    const negotiable = makeAd({
      price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
      specs: CAR_DETAIL_SPECS,
    })
    const mappedNegotiable = mapAdSpecFilters(negotiable, schema)
    expect(mappedNegotiable).toHaveLength(8)
    const plan = planSimilarQuery({ ad: negotiable, schema, mapped: mappedNegotiable })
    expect(plan.supported).toBe(true)
    expect(plan.tiers.length).toBeGreaterThan(0)
  })

  test('validates exact selections and rejects unknown or parentless dependent keys', () => {
    const mapped = mapAdSpecFilters({ specs: CAR_DETAIL_SPECS }, makeSchema())
    expect(validateSimilarSelection(mapped, undefined)).toEqual({
      provided: false,
      valid: true,
      keys: [],
      entries: [],
    })
    expect(validateSimilarSelection(mapped, [])).toEqual({
      provided: true,
      valid: true,
      keys: [],
      entries: [],
    })

    const exact = validateSimilarSelection(mapped, ['f31', 'f32', 'f54'])
    expect(exact.valid).toBe(true)
    expect(exact.keys).toEqual(['f31', 'f32', 'f54'])

    expect(validateSimilarSelection(mapped, ['f31', 'f32', 'bogus']).valid).toBe(false)
    expect(validateSimilarSelection(mapped, ['f32']).valid).toBe(false)
  })

  test('builds bounded same-model progressive tiers and reports the winning selection', () => {
    const schema = makeSchema()
    const mapped = mapAdSpecFilters({ specs: CAR_DETAIL_SPECS }, schema)
    const plan = planSimilarQuery({ ad: makeAd(), schema, mapped })

    expect(plan.supported).toBe(true)
    expect(plan.tiers).toHaveLength(4)
    expect(plan.tiers.map((tier) => tier.selected)).toEqual([
      ['f31', 'f32', 'f33', 'f36', 'f54', 'f55', 'f56', 'f57'],
      ['f31', 'f32', 'f33', 'f36'],
      ['f31', 'f32', 'f33'],
      ['f31', 'f32'],
    ])
    expect(plan.tiers.map((tier) => tier.search)).toEqual([
      {
        cat: 24,
        f31: '85',
        f32: '322',
        f33_from: '2016',
        f33_to: '2020',
        f36_from: '120000',
        f36_to: '180000',
        f54: '2',
        f55: '2',
        f56: '1',
        f57: '1',
      },
      {
        cat: 24,
        f31: '85',
        f32: '322',
        f33_from: '2016',
        f33_to: '2020',
        f36_from: '120000',
        f36_to: '180000',
      },
      { cat: 24, f31: '85', f32: '322', f33_from: '2016', f33_to: '2020' },
      { cat: 24, f31: '85', f32: '322' },
    ])

    const exact = planSimilarQuery({
      ad: makeAd(),
      schema,
      mapped,
      selected: ['f31', 'f32', 'f54'],
    })
    expect(exact.tiers).toHaveLength(1)
    expect(exact.tiers[0]?.selected).toEqual(['f31', 'f32', 'f54'])
    expect(exact.tiers[0]?.search).toEqual({ cat: 24, f31: '85', f32: '322', f54: '2' })

    expect(planSimilarQuery({ ad: makeAd({ categoryId: null }), schema, mapped }).supported).toBe(
      false,
    )
  })
})

describe('deterministic similarity candidate ranking', () => {
  test('excludes source, dedupes preferring promoted copy, and ranks by relevance', () => {
    const mapped = mapAdSpecFilters({ specs: CAR_DETAIL_SPECS }, makeSchema())
    const source = makeAd()
    const candidates: AdSummary[] = [
      makeSummary(1, { title: 'Audi A4 source' }),
      makeSummary(2, { title: 'Audi A4', specs: ['2018', '150.000 km'] }),
      makeSummary(3, {
        title: 'BMW 320',
        specs: ['2012', '250.000 km'],
        price: { kind: 'fixed', amount: 4000, currency: 'EUR', previousAmount: null },
      }),
      makeSummary(2, {
        title: 'Audi A4 promoted',
        specs: ['2018', '150.000 km'],
        badges: { promoted: true, highlighted: false, company: false, isNew: false, urgent: false },
      }),
      makeSummary(4, { title: 'Audi', cityId: 2 }),
    ]
    const ranked = dedupeAndRankSimilarCandidates(source, candidates, mapped, 10)
    expect(ranked.map((item) => item.id)).toEqual([2, 4, 3])
    expect(ranked[0]?.title).toBe('Audi A4 promoted')
    expect(
      dedupeAndRankSimilarCandidates(source, candidates, mapped, 2).map((item) => item.id),
    ).toEqual([2, 4])
  })
})

describe('shared similar ads service', () => {
  test('progressively relaxes specs, returns winning selection/search, and avoids per-candidate detail calls', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [
      row(1, { title: 'Audi A4 source' }),
      row(2, { title: 'Audi A4', subTitle: '2018 • 150.000 km' }),
      row(2, { title: 'Audi A4 promoted', subTitle: '2018 • 150.000 km', isTopAd: true }),
      row(3, {
        title: 'Opel Astra',
        price: '4000',
        subTitle: '2012 • 300.000 km',
      }),
      row(4, { title: 'Audi A4', price: '9800', subTitle: '2018 • 150.000 km' }),
    ]
    searchResponder = (url) => {
      // Strictest tier includes fuel/body/color specs -> no matches; next tier matches.
      if (url.searchParams.has('f54') || url.searchParams.has('f56')) return []
      return searchRows
    }

    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data.items.map((item) => item.id)).toEqual([2, 4, 3])
    expect(data.items[0]?.title).toBe('Audi A4 promoted')
    expect(data.items.some((item) => item.id === 1)).toBe(false)
    expect(data.selected).toEqual(['f31', 'f32', 'f33', 'f36'])
    expect(data.search).toEqual({
      cat: 24,
      f31: '85',
      f32: '322',
      f33_from: '2016',
      f33_to: '2020',
      f36_from: '120000',
      f36_to: '180000',
    })
    expect(data.choices.map((choice) => choice.key)).toContain('f57')

    const searches = searchUrls()
    expect(searches).toHaveLength(2)
    expect(searches[0]?.searchParams.has('f54')).toBe(true)
    const winning = searches[1]
    expect(winning?.searchParams.get('cat')).toBe('24')
    expect(winning?.searchParams.get('f31')).toBe('85')
    expect(winning?.searchParams.get('f32')).toBe('322')
    expect(winning?.searchParams.get('f33_from')).toBe('2016')
    expect(winning?.searchParams.get('f33_to')).toBe('2020')
    expect(winning?.searchParams.has('f54')).toBe(false)
    // Only the source ad detail was fetched; no per-candidate detail calls.
    expect(detailUrls()).toHaveLength(1)
  })

  test('bounds progressive matching and uses the final same-model tier when nothing matches', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = []
    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data.items).toEqual([])
    expect(data.choices.length).toBe(8)
    expect(data.selected).toEqual(['f31', 'f32'])
    expect(data.search).toEqual({ cat: 24, f31: '85', f32: '322' })
    const searches = searchUrls()
    expect(searches).toHaveLength(SIMILAR_MAX_SEARCHES)
    expect(
      searches.every(
        (url) => url.searchParams.get('f31') === '85' && url.searchParams.get('f32') === '322',
      ),
    ).toBe(true)
    expect(searches.at(-1)?.searchParams.has('f33_from')).toBe(false)
  })

  test('treats provided selected exact and does not loosen it', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = []
    const data = await getSimilarAdsForIdData({
      id: 1,
      selected: ['f31', 'f32', 'f54'],
    })
    expect(data.items).toEqual([])
    expect(data.choices.length).toBe(8)
    expect(data.selected).toEqual(['f31', 'f32', 'f54'])
    expect(data.search).toEqual({ cat: 24, f31: '85', f32: '322', f54: '2' })
    const searches = searchUrls()
    expect(searches).toHaveLength(1)
    expect(searches[0]?.searchParams.get('f54')).toBe('2')
    expect(searches[0]?.searchParams.has('f33_from')).toBe(false)
    expect(searches[0]?.searchParams.has('f36_from')).toBe(false)
  })

  test('returns no matches with choices for an explicit empty selection instead of category-only search', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), row(2)]
    const data = await getSimilarAdsForIdData({ id: 1, selected: [] })
    expect(data.items).toEqual([])
    expect(data.selected).toEqual([])
    expect(data.search).toBeNull()
    expect(data.choices.length).toBe(8)
    expect(searchUrls()).toHaveLength(0)

    adDetails.set(2, rawDetail(2, CAR_DETAIL_SPECS, { price: 'По договор' }))
    const alternatives = await getSimilarAdsForIdData({
      id: 2,
      mode: 'alternatives',
      selected: [],
    })
    expect(alternatives.items).toEqual([])
    expect(alternatives.selected).toEqual([])
    expect(alternatives.search).toBeNull()
    expect(alternatives.choices.length).toBe(8)
    expect(searchUrls()).toHaveLength(0)
  })

  test('rejects with a safe generic message on errors while public getSimilarAds falls back to []', async () => {
    adDetails.set(1, rawDetail(1))
    upstreamFailure = 'search'
    const logged: string[] = []
    const errorSpy = spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '))
    })
    try {
      expect(await rejectionMessage(getSimilarAdsForIdData({ id: 1 }))).toBe(
        SIMILAR_UNAVAILABLE_MESSAGE,
      )
      const fallback = await getSimilarAds(makeAd(), 6)
      expect(fallback).toEqual([])

      const combined = logged.join('\n')
      expect(combined).toContain('similar ads failed')
      expect(combined).toContain('UPSTREAM_API_ERROR')
      expect(combined).not.toContain('RAW SEARCH SECRET')
      expect(combined).not.toContain('RAW DETAIL SECRET')

      adDetails.set(2, rawDetail(2))
      upstreamFailure = 'detail'
      expect(await rejectionMessage(getSimilarAdsForIdData({ id: 2 }))).toBe(
        SIMILAR_UNAVAILABLE_MESSAGE,
      )
      const detailLogs = logged.join('\n')
      expect(detailLogs).not.toContain('RAW DETAIL SECRET')
      expect(detailLogs).not.toContain('RAW SEARCH SECRET')
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('rejects invalid or dependency-broken selections without searching', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(2)]
    const invalidKey = await getSimilarAdsForIdData({
      id: 1,
      selected: ['f31', 'f32', 'bogus'],
    })
    expect(invalidKey.items).toEqual([])
    expect(invalidKey.selected).toEqual([])
    expect(invalidKey.search).toBeNull()
    expect(invalidKey.choices.length).toBe(8)
    const parentless = await getSimilarAdsForIdData({ id: 1, selected: ['f32'] })
    expect(parentless.items).toEqual([])
    expect(parentless.search).toBeNull()
    expect(parentless.choices.length).toBe(8)
    expect(searchUrls()).toHaveLength(0)
  })

  test('alternatives mode uses category price band and non-identity specs', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), row(2, { title: 'BMW 320' }), row(3, { title: 'Audi A4' })]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'alternatives' })
    // Deterministic relevance ranks the Audi title match ahead of the BMW one.
    expect(data.items.map((item) => item.id)).toEqual([3, 2])
    expect(data.selected).toEqual(['f33', 'f36', 'f54', 'f55', 'f56', 'f57'])
    expect(data.search).toEqual({
      cat: 24,
      priceFrom: 8000,
      priceTo: 12000,
      f33_from: '2016',
      f33_to: '2020',
      f36_from: '120000',
      f36_to: '180000',
      f54: '2',
      f55: '2',
      f56: '1',
      f57: '1',
    })
    expect(searchUrls()).toHaveLength(1)
    const search = searchUrls()[0]
    expect(search?.searchParams.get('priceFrom')).toBe('8000')
    expect(search?.searchParams.get('priceTo')).toBe('12000')
    expect(search?.searchParams.has('f31')).toBe(false)
    expect(search?.searchParams.has('f32')).toBe(false)
  })

  test('price mode uses EUR-converted progressive price bands with no spec fallback', async () => {
    adDetails.set(1, rawDetail(1, CAR_DETAIL_SPECS, { price: '615000', currencyType: 'ден' }))
    searchRows = [row(1), row(2), row(3)]
    searchResponder = (url) => {
      if (url.searchParams.get('priceFrom') === '8000') return []
      return searchRows
    }
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(data.items.map((item) => item.id)).toEqual([2, 3])
    expect(data.selected).toEqual([])
    expect(data.search).toEqual({ cat: 24, priceFrom: 6500, priceTo: 13500 })
    expect(data.choices.length).toBe(8)
    const searches = searchUrls()
    expect(searches).toHaveLength(2)
    expect(searches[0]?.searchParams.get('priceFrom')).toBe('8000')
    expect(searches[0]?.searchParams.get('priceTo')).toBe('12000')
    expect(searches[0]?.searchParams.has('f31')).toBe(false)
    expect(searches[1]?.searchParams.get('priceFrom')).toBe('6500')
    expect(searches[1]?.searchParams.get('priceTo')).toBe('13500')
  })

  test('price mode is unsupported without a fixed comparable price and keeps choices', async () => {
    adDetails.set(1, rawDetail(1, CAR_DETAIL_SPECS, { price: 'По договор' }))
    searchRows = [row(2)]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(data.items).toEqual([])
    expect(data.selected).toEqual([])
    expect(data.search).toBeNull()
    expect(data.choices.length).toBe(8)
    expect(searchUrls()).toHaveLength(0)
  })

  test('auto mode is unsupported without mapped specs and never falls back to category only', async () => {
    adDetails.set(1, rawDetail(1, []))
    searchRows = [row(2)]
    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data).toEqual({ items: [], choices: [], selected: [], search: null })
    expect(searchUrls()).toHaveLength(0)
  })

  test('preserves the public getSimilarAds signature', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), row(2), row(3)]
    const similar = await getSimilarAds(makeAd(), 2)
    expect(similar.map((item) => item.id)).toEqual([2, 3])
  })
})
