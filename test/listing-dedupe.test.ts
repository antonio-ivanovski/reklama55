import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { AdDetail } from '#/lib/domain'
import { clearMemoryCache } from '#/server/cache.server'
import { getCategoryHubSearchData, getSimilarAds } from '#/server/services/ads.server'
import { getHomeData } from '#/server/services/home.server'

const originalFetch = globalThis.fetch

interface UpstreamCalls {
  urls: URL[]
}

let calls: UpstreamCalls
let searchRows: Array<Record<string, unknown>>
let homeRows: Array<Record<string, unknown>>
let searchTotal: number
let searchTotalPages: number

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
    price: '1000',
    currency: '€',
    isTopAd: false,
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
              parentId: 1,
              title: 'Автомобили',
              rank: 1,
              hasChilds: false,
              level: 2,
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
        return jsonResponse({
          status: true,
          values: [
            {
              id: 1,
              controlID: 'f31',
              categoryId: 24,
              title: 'Марка',
              searchControlType: 1,
              multiple: false,
              rank: 1,
              items: [
                {
                  id: 1,
                  propertyId: 31,
                  title: 'Audi',
                  value: '85',
                  rank: 1,
                  parentId: null,
                  isToList: true,
                },
              ],
            },
            {
              id: 2,
              controlID: 'f32',
              categoryId: 24,
              title: 'Модел',
              searchControlType: 1,
              multiple: false,
              rank: 2,
              items: [
                {
                  id: 2,
                  propertyId: 32,
                  title: 'A4',
                  value: '322',
                  rank: 1,
                  parentId: 85,
                  isToList: true,
                },
              ],
            },
          ],
        })
      }
      if (url.pathname.endsWith('/Search')) {
        return jsonResponse({
          status: true,
          totalAds: searchTotal,
          totalPages: searchTotalPages,
          values: searchRows,
        })
      }
      if (url.pathname.endsWith('/GetHomePageAds')) {
        return jsonResponse({ status: true, values: homeRows })
      }
      if (url.pathname.endsWith('/GetTotalAdCount')) {
        return jsonResponse({ status: true, value: '12345' })
      }
      if (url.pathname.includes('/GetAdById/')) {
        return jsonResponse({ status: false, errorCode: 404, message: 'unexpected ad detail call' })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

function detail(id: number, categoryId: number | null = 24): AdDetail {
  return {
    id,
    title: `Listing ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: null,
    cityName: null,
    categoryId,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [
      { propertyId: 31, label: 'Марка', value: 'Audi', valueId: '85' },
      { propertyId: 32, label: 'Модел', value: 'A4', valueId: '322' },
    ],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    description: '',
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: null,
    seller: null,
    originalUrl: `https://reklama5.mk/AdDetails/?ad=${id}`,
    videoUrl: null,
    adType: null,
  }
}

function pathsEndingWith(suffix: string): URL[] {
  return calls.urls.filter((url) => url.pathname.endsWith(suffix))
}

beforeEach(() => {
  clearMemoryCache()
  searchRows = []
  homeRows = []
  searchTotal = 45
  searchTotalPages = 2
  stubUpstream()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('getSimilarAds dedupe', () => {
  test('dedupes ids across organic/promoted, excludes current ad and caps after dedupe', async () => {
    searchRows = [
      row(10),
      row(11, { isTopAd: true, title: 'Promoted 11' }),
      row(10, { title: 'Organic duplicate 10' }),
      row(12),
      row(11, { isTopAd: true, title: 'Promoted 11 duplicate' }),
      row(13),
      row(14),
      row(15),
    ]
    const similar = await getSimilarAds(detail(12), 3)
    expect(similar.map((item) => item.id)).toEqual([10, 13, 14])
    expect(pathsEndingWith('/Search')).toHaveLength(1)
    expect(pathsEndingWith('/GetAdById/')).toHaveLength(0)
  })

  test('keeps a promoted copy when the same id is repeated in organic results', async () => {
    searchRows = [
      row(20, { isTopAd: false, title: 'Organic copy' }),
      row(20, { isTopAd: true, title: 'Promoted copy' }),
      row(21),
    ]
    const similar = await getSimilarAds(detail(12), 6)
    expect(similar.map((item) => item.id)).toEqual([20, 21])
    expect(similar[0]?.title).toBe('Promoted copy')
    expect(similar[0]?.badges.promoted).toBe(true)
  })
})

describe('getHomeData latest dedupe', () => {
  test('dedupes organic latest and excludes featured and promoted rows', async () => {
    homeRows = [row(101, { isTopAd: true, title: 'Featured 101' }), row(102)]
    searchRows = [
      row(101, { isTopAd: true }),
      row(103, { isTopAd: true }),
      row(104),
      row(104, { title: 'Duplicate 104' }),
      row(106, { isTopAd: false }),
      ...[107, 108, 109, 110, 111, 112].map((id) => row(id)),
      row(102, { title: 'Featured duplicate in organic' }),
      row(106, { title: 'Duplicate 106' }),
    ]
    const home = await getHomeData()
    expect(home.featured.map((item) => item.id)).toEqual([101, 102])
    expect(home.latest.map((item) => item.id)).toEqual([104, 106, 107, 108, 109, 110, 111, 112])
    expect(new Set(home.latest.map((item) => item.id)).size).toBe(home.latest.length)
    expect(home.totalAds).toBe(12345)
  })
})

describe('category hub light loader', () => {
  test('returns lean split search results, taxonomy and state without SSR enrichments', async () => {
    searchRows = [row(201), row(201), row(202, { isTopAd: true })]
    const data = await getCategoryHubSearchData(24)
    expect(data.state).toEqual({ cat: 24 })
    expect(data.taxonomy.categories.map((category) => category.id)).toEqual([24])
    expect('items' in data.result).toBe(false)
    expect(data.result.organic.map((item) => item.id)).toEqual([201, 201])
    expect(data.result.promoted.map((item) => item.id)).toEqual([202])
    expect(data.result.total).toBe(45)

    const searchCalls = pathsEndingWith('/Search')
    expect(searchCalls).toHaveLength(1)
    expect(searchCalls[0]?.searchParams.get('cat')).toBe('24')
    expect(searchCalls[0]?.searchParams.get('page')).toBe('1')
    expect(searchCalls[0]?.searchParams.get('q')).toBeNull()
    expect(calls.urls.some((url) => url.pathname.includes('/GetAdById/'))).toBe(false)
    expect(calls.urls.some((url) => url.pathname.endsWith('/GetSearchProperties'))).toBe(false)
  })
})
