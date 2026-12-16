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
  {
    controlID: 'f58',
    title: 'Емисија',
    searchControlType: 1,
    multiple: false,
    rank: 11,
    items: [{ title: 'Еуро 6', value: '6', rank: 1, parentId: null }],
  },
  {
    controlID: 'f59',
    title: 'Моќност',
    searchControlType: 1,
    multiple: false,
    rank: 12,
    items: [{ title: '110 kW', value: '110', rank: 1, parentId: null }],
  },
  {
    controlID: 'f60',
    title: 'Регистрација',
    searchControlType: 1,
    multiple: false,
    rank: 13,
    items: [{ title: 'Регистрирано', value: '1', rank: 1, parentId: null }],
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
  { propertyId: 58, label: 'Емисија', value: 'Еуро 6' },
  { propertyId: 59, label: 'Моќност', value: '110 kW' },
  { propertyId: 60, label: 'Регистрација', value: 'Регистрирано' },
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
      'f58',
      'f59',
      'f60',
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
    // Additional mapped specs beyond the car price-cohort subset are included,
    // including manual-only specs and registration (normal specs untouched).
    expect(byKey.get('f56')).toMatchObject({ filters: { f56: '1' }, value: 'Седан' })
    expect(byKey.get('f57')).toMatchObject({ filters: { f57: '1' }, value: 'Црна' })
    expect(byKey.get('f58')).toMatchObject({ filters: { f58: '6' }, value: 'Еуро 6' })
    expect(byKey.get('f59')).toMatchObject({ filters: { f59: '110' }, value: '110 kW' })
    expect(byKey.get('f60')).toMatchObject({
      filters: { f60: '1' },
      value: 'Регистрирано',
    })

    const choices = toSimilarChoices(mapped)
    expect(choices).toHaveLength(10)
    expect(choices.map((choice) => choice.key)).toEqual([
      'f31',
      'f32',
      'f33',
      'f36',
      'f54',
      'f55',
      'f56',
      'f57',
      'f58',
      'f59',
    ])
    expect(choices.some((choice) => choice.key === 'f60')).toBe(false)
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
    expect(mappedNegotiable).toHaveLength(11)
    const plan = planSimilarQuery({ ad: negotiable, schema, mapped: mappedNegotiable })
    expect(plan.supported).toBe(true)
    expect(plan.tiers.length).toBeGreaterThan(0)
  })

  test('validates exact selections, keeps manual-only specs and rejects registration', () => {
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

    const manual = validateSimilarSelection(mapped, ['f36', 'f57', 'f58', 'f59'])
    expect(manual.valid).toBe(true)
    expect(manual.keys).toEqual(['f36', 'f57', 'f58', 'f59'])

    expect(validateSimilarSelection(mapped, ['f31', 'f32', 'f60']).valid).toBe(false)
    expect(validateSimilarSelection(mapped, ['f60']).valid).toBe(false)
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
      ['f31', 'f32', 'f33', 'f54', 'f56'],
      ['f31', 'f32', 'f55'],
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
        f54: '2',
        f56: '1',
      },
      { cat: 24, f31: '85', f32: '322', f55: '2' },
      { cat: 24, f31: '85', f32: '322', f33_from: '2016', f33_to: '2020' },
      { cat: 24, f31: '85', f32: '322' },
    ])
    expect(plan.tiers.every((tier) => !tier.selected.includes('f60'))).toBe(true)
    expect(
      plan.tiers.every(
        (tier) => !['f36', 'f57', 'f58', 'f59'].some((key) => tier.selected.includes(key)),
      ),
    ).toBe(true)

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
      // Strictest tiers include fuel/body specs -> no matches; relaxed tiers match.
      if (url.searchParams.has('f54') || url.searchParams.has('f56')) return []
      return searchRows
    }

    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data.items.map((item) => item.id)).toEqual([2, 4, 3])
    expect(data.items[0]?.title).toBe('Audi A4 promoted')
    expect(data.items.some((item) => item.id === 1)).toBe(false)
    expect(data.selected).toEqual(['f31', 'f32', 'f33', 'f54', 'f55', 'f56'])
    expect(data.search).toBeNull()
    expect(data.priceBand).toBeNull()
    expect(data.matches).toEqual({
      '2': ['f31', 'f32', 'f33', 'f55'],
      '4': ['f31', 'f32', 'f33', 'f55'],
      '3': ['f31', 'f32', 'f33', 'f55'],
    })
    expect(data.choices.map((choice) => choice.key)).toContain('f56')
    expect(data.choices.map((choice) => choice.key)).toContain('f57')
    expect(data.choices.map((choice) => choice.key)).toContain('f58')
    expect(data.choices.map((choice) => choice.key)).toContain('f59')
    expect(data.choices.map((choice) => choice.key)).toContain('f36')
    expect(data.choices.map((choice) => choice.key)).not.toContain('f60')

    const searches = searchUrls()
    expect(searches).toHaveLength(SIMILAR_MAX_SEARCHES)
    expect(searches[0]?.searchParams.has('f54')).toBe(true)
    expect(searches[0]?.searchParams.has('f56')).toBe(true)
    expect(searches[0]?.searchParams.has('f55')).toBe(false)
    expect(searches[0]?.searchParams.has('f36')).toBe(false)
    expect(searches[1]?.searchParams.get('f55')).toBe('2')
    expect(searches[1]?.searchParams.has('f54')).toBe(false)
    const relaxed = searches[2]
    expect(relaxed?.searchParams.get('cat')).toBe('24')
    expect(relaxed?.searchParams.get('f31')).toBe('85')
    expect(relaxed?.searchParams.get('f32')).toBe('322')
    expect(relaxed?.searchParams.get('f33_from')).toBe('2016')
    expect(relaxed?.searchParams.get('f33_to')).toBe('2020')
    expect(relaxed?.searchParams.has('f54')).toBe(false)
    expect(searches[3]?.searchParams.has('f33_from')).toBe(false)
    // Only the source ad detail was fetched; no per-candidate detail calls.
    expect(detailUrls()).toHaveLength(1)
  })

  test('bounds progressive matching and uses the final same-model tier when nothing matches', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = []
    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data.items).toEqual([])
    expect(data.matches).toEqual({})
    expect(data.choices.length).toBe(10)
    expect(data.selected).toEqual(['f31', 'f32', 'f33', 'f54', 'f55', 'f56'])
    expect(data.search).toBeNull()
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
    expect(data.matches).toEqual({})
    expect(data.choices.length).toBe(10)
    expect(data.selected).toEqual(['f31', 'f32', 'f54'])
    expect(data.search).toEqual({ cat: 24, f31: '85', f32: '322', f54: '2' })
    expect(data.priceBand).toBeNull()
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
    expect(data.matches).toEqual({})
    expect(data.priceBand).toBeNull()
    expect(data.choices.length).toBe(10)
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
    expect(alternatives.matches).toEqual({})
    expect(alternatives.priceBand).toBeNull()
    expect(alternatives.choices.length).toBe(10)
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
    expect(invalidKey.matches).toEqual({})
    expect(invalidKey.priceBand).toBeNull()
    expect(invalidKey.choices.length).toBe(10)
    const parentless = await getSimilarAdsForIdData({ id: 1, selected: ['f32'] })
    expect(parentless.items).toEqual([])
    expect(parentless.search).toBeNull()
    expect(parentless.matches).toEqual({})
    expect(parentless.choices.length).toBe(10)
    expect(searchUrls()).toHaveLength(0)
  })

  test('alternatives mode uses category price band and non-identity specs', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), row(2, { title: 'BMW 320' }), row(3, { title: 'Audi A4' })]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'alternatives' })
    // Deterministic relevance ranks the Audi title match ahead of the BMW one.
    expect(data.items.map((item) => item.id)).toEqual([3, 2])
    expect(data.selected).toEqual(['f33', 'f54', 'f55', 'f56'])
    expect(data.search).toBeNull()
    expect(data.priceBand).toEqual({ from: 7500, to: 12500 })
    expect(data.matches).toEqual({
      '3': ['f33', 'f54', 'f55', 'f56'],
      '2': ['f33', 'f54', 'f55', 'f56'],
    })
    expect(data.choices.find((choice) => choice.key === 'f33')?.value).toBe('2015 – 2021')
    const searches = searchUrls()
    expect(searches).toHaveLength(4)
    for (const search of searches) {
      expect(search.searchParams.get('priceFrom')).toBe('7500')
      expect(search.searchParams.get('priceTo')).toBe('12500')
      expect(search.searchParams.has('f31')).toBe(false)
      expect(search.searchParams.has('f32')).toBe(false)
      expect(search.searchParams.has('f60')).toBe(false)
    }
    const bodyYearFuel = searches[0]
    expect(bodyYearFuel?.searchParams.get('f33_from')).toBe('2015')
    expect(bodyYearFuel?.searchParams.get('f33_to')).toBe('2021')
    expect(bodyYearFuel?.searchParams.get('f54')).toBe('2')
    expect(bodyYearFuel?.searchParams.get('f55')).toBeNull()
    expect(bodyYearFuel?.searchParams.get('f56')).toBe('1')
    const bodyYearTransmission = searches[1]
    expect(bodyYearTransmission?.searchParams.get('f33_from')).toBe('2015')
    expect(bodyYearTransmission?.searchParams.get('f55')).toBe('2')
    expect(bodyYearTransmission?.searchParams.has('f54')).toBe(false)
    expect(bodyYearTransmission?.searchParams.get('f56')).toBe('1')
    const bodyFuelTransmission = searches[2]
    expect(bodyFuelTransmission?.searchParams.has('f33_from')).toBe(false)
    expect(bodyFuelTransmission?.searchParams.get('f54')).toBe('2')
    expect(bodyFuelTransmission?.searchParams.get('f55')).toBe('2')
    expect(bodyFuelTransmission?.searchParams.get('f56')).toBe('1')
    const bodyYear = searches[3]
    expect(bodyYear?.searchParams.get('f33_from')).toBe('2015')
    expect(bodyYear?.searchParams.get('f56')).toBe('1')
    expect(bodyYear?.searchParams.has('f54')).toBe(false)
  })

  test('price mode uses body and a EUR-converted ±15% price band', async () => {
    adDetails.set(1, rawDetail(1, CAR_DETAIL_SPECS, { price: '615000', currencyType: 'ден' }))
    searchRows = [row(1), row(2), row(3)]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(data.items.map((item) => item.id)).toEqual([2, 3])
    expect(data.selected).toEqual(['f56'])
    expect(data.search).toEqual({ cat: 24, priceFrom: 8500, priceTo: 11500, f56: '1' })
    expect(data.priceBand).toEqual({ from: 8500, to: 11500 })
    expect(data.matches).toEqual({ '2': ['f56'], '3': ['f56'] })
    expect(data.choices.length).toBe(10)
    const searches = searchUrls()
    expect(searches).toHaveLength(1)
    expect(searches[0]?.searchParams.get('priceFrom')).toBe('8500')
    expect(searches[0]?.searchParams.get('priceTo')).toBe('11500')
    expect(searches[0]?.searchParams.get('f56')).toBe('1')
    expect(searches[0]?.searchParams.has('f31')).toBe(false)
  })

  test('price-constrained tiers reject uncomparable and out-of-band rows including top ads', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [
      row(1, { title: 'Source' }),
      row(90, { title: 'Too expensive top ad', price: '20000', isTopAd: true }),
      row(91, { title: 'Negotiable top ad', price: 'По договор', isTopAd: true }),
      row(2, { title: 'In-band organic', price: '10000' }),
      row(4, { title: 'In-band promoted', price: '9500', isTopAd: true }),
    ]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(data.items.map((item) => item.id)).toEqual([2, 4])
    expect(Object.keys(data.matches).toSorted()).toEqual(['2', '4'])
    expect(data.matches['2']).toEqual(['f56'])
    expect(data.matches['4']).toEqual(['f56'])
    expect(data.priceBand).toEqual({ from: 8500, to: 11500 })
    expect(searchUrls()).toHaveLength(1)
  })

  test('price mode is unsupported without a fixed comparable price and keeps choices', async () => {
    adDetails.set(1, rawDetail(1, CAR_DETAIL_SPECS, { price: 'По договор' }))
    searchRows = [row(2)]
    const data = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(data.items).toEqual([])
    expect(data.selected).toEqual([])
    expect(data.search).toBeNull()
    expect(data.matches).toEqual({})
    expect(data.priceBand).toBeNull()
    expect(data.choices.length).toBe(10)
    expect(searchUrls()).toHaveLength(0)
  })

  test('auto mode is unsupported without mapped specs and never falls back to category only', async () => {
    adDetails.set(1, rawDetail(1, []))
    searchRows = [row(2)]
    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data).toEqual({
      items: [],
      choices: [],
      selected: [],
      search: null,
      matches: {},
      priceBand: null,
    })
    expect(searchUrls()).toHaveLength(0)
  })

  test('ranks hybrid matches by verified query evidence and exposes per-ad matches', async () => {
    adDetails.set(1, rawDetail(1))
    searchResponder = (url) => {
      if (url.searchParams.has('f56')) return [row(10, { title: 'Candidate 10' })]
      if (url.searchParams.has('f54')) return []
      if (url.searchParams.has('f33_from')) {
        return [row(11, { title: 'Audi A4', subTitle: '2018 • 150.000 km' })]
      }
      return [row(12, { title: 'Audi A4', subTitle: '2018 • 150.000 km' })]
    }
    const data = await getSimilarAdsForIdData({ id: 1 })
    expect(data.items.map((item) => item.id)).toEqual([10, 11, 12])
    expect(data.matches['10']).toEqual(['f31', 'f32', 'f33', 'f54', 'f56'])
    expect(data.matches['11']).toEqual(['f31', 'f32', 'f33'])
    expect(data.matches['12']).toEqual(['f31', 'f32', 'f55'])
    expect(data.search).toBeNull()
    expect(data.priceBand).toBeNull()
    expect(searchUrls()).toHaveLength(SIMILAR_MAX_SEARCHES)
  })

  test('caps hybrid results at 24 and manual selections at 8 with one exact query', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), ...Array.from({ length: 30 }, (_, index) => row(100 + index))]
    searchResponder = (url) =>
      url.searchParams.get('f31') === '85' && url.searchParams.get('f32') === '322'
        ? searchRows
        : []
    const hybrid = await getSimilarAdsForIdData({ id: 1 })
    expect(hybrid.items).toHaveLength(24)
    expect(Object.keys(hybrid.matches)).toHaveLength(24)

    const searchesBefore = searchUrls().length
    const exact = await getSimilarAdsForIdData({ id: 1, selected: ['f31', 'f32', 'f54'] })
    expect(exact.items).toHaveLength(8)
    expect(exact.selected).toEqual(['f31', 'f32', 'f54'])
    expect(exact.search).toEqual({ cat: 24, f31: '85', f32: '322', f54: '2' })
    expect(Object.keys(exact.matches)).toHaveLength(8)
    expect(exact.matches[String(exact.items[0]?.id)]).toEqual(['f31', 'f32', 'f54'])
    expect(searchUrls().length - searchesBefore).toBe(1)
  })

  test('keeps manual-only choices in choices and selectable explicitly, but unchecked by presets', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(2)]
    const preset = await getSimilarAdsForIdData({ id: 1 })
    const presetKeys = preset.choices.map((choice) => choice.key)
    expect(presetKeys).toContain('f36')
    expect(presetKeys).toContain('f57')
    expect(presetKeys).toContain('f58')
    expect(presetKeys).toContain('f59')
    expect(presetKeys).not.toContain('f60')
    expect(preset.selected).toEqual(['f31', 'f32', 'f33', 'f54', 'f55', 'f56'])

    const data = await getSimilarAdsForIdData({ id: 1, selected: ['f57'] })
    expect(data.choices.map((choice) => choice.key)).toContain('f57')
    expect(data.items.map((item) => item.id)).toEqual([2])
    expect(data.selected).toEqual(['f57'])
    expect(data.search).toEqual({ cat: 24, f57: '1' })
    expect(data.matches).toEqual({ '2': ['f57'] })

    const manual = await getSimilarAdsForIdData({
      id: 1,
      selected: ['f36', 'f57', 'f58', 'f59'],
    })
    expect(manual.selected).toEqual(['f36', 'f57', 'f58', 'f59'])
    expect(manual.search).toEqual({
      cat: 24,
      f36_from: '120000',
      f36_to: '180000',
      f57: '1',
      f58: '6',
      f59: '110',
    })
    expect(manual.matches).toEqual({
      '2': ['f36', 'f57', 'f58', 'f59'],
    })
  })

  test('single-query presets including price return a search link and cap at 8', async () => {
    adDetails.set(1, rawDetail(1, CAR_DETAIL_SPECS, { price: '615000', currencyType: 'ден' }))
    searchRows = [row(1), ...Array.from({ length: 30 }, (_, index) => row(200 + index))]
    const price = await getSimilarAdsForIdData({ id: 1, mode: 'price' })
    expect(price.items).toHaveLength(8)
    expect(price.search).toEqual({ cat: 24, priceFrom: 8500, priceTo: 11500, f56: '1' })
    expect(price.priceBand).toEqual({ from: 8500, to: 11500 })
    expect(price.selected).toEqual(['f56'])
    expect(searchUrls()).toHaveLength(1)

    adDetails.set(2, rawDetail(2, CAR_DETAIL_SPECS.slice(0, 2)))
    searchRows = [row(2), ...Array.from({ length: 30 }, (_, index) => row(300 + index))]
    const auto = await getSimilarAdsForIdData({ id: 2 })
    expect(auto.items).toHaveLength(8)
    expect(auto.selected).toEqual(['f31', 'f32'])
    expect(auto.search).toEqual({ cat: 24, f31: '85', f32: '322' })
  })

  test('rejects registration selection without searching', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(2)]
    const data = await getSimilarAdsForIdData({ id: 1, selected: ['f31', 'f60'] })
    expect(data.items).toEqual([])
    expect(data.selected).toEqual([])
    expect(data.search).toBeNull()
    expect(data.matches).toEqual({})
    expect(data.choices.map((choice) => choice.key)).not.toContain('f60')
    expect(searchUrls()).toHaveLength(0)
  })

  test('preserves the public getSimilarAds signature', async () => {
    adDetails.set(1, rawDetail(1))
    searchRows = [row(1), row(2), row(3)]
    const similar = await getSimilarAds(makeAd(), 2)
    expect(similar.map((item) => item.id)).toEqual([2, 3])
  })
})
