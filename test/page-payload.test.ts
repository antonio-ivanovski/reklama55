import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { clearMemoryCache } from '#/server/cache.server'
import {
  getBrandHubSearchData,
  getSimilarAdsForId,
  loadAdPageData,
} from '#/server/services/ads.server'
import { loadSearchPageData, loadSearchPageViewData } from '#/server/services/search.server'

const originalFetch = globalThis.fetch

interface UpstreamCalls {
  urls: URL[]
}

let calls: UpstreamCalls
let searchRows: Array<Record<string, unknown>>
let totalAds: number
let totalPages: number
let filterValues: Array<Record<string, unknown>>
let adDetails: Map<number, Record<string, unknown>>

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
    categoryId: 24,
    cityId: 1,
    isTopAd: false,
    ...overrides,
  }
}

function detailRow(id: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    adId: id,
    createdDate: '2026-12-15T10:00:00',
    title: `Listing ${id}`,
    price: '5000',
    currencyType: '€',
    cityId: 1,
    fullCityText: 'Скопје',
    fullCategoryName: 'Автомобили',
    description: '<p>Clean detail</p>',
    mainImage: null,
    largeImageList: [],
    smallImageList: [],
    adProperties: [],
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
        return jsonResponse({ status: true, values: filterValues })
      }
      if (url.pathname.endsWith('/Search')) {
        return jsonResponse({
          status: true,
          totalAds,
          totalPages,
          values: searchRows,
        })
      }
      if (url.pathname.includes('/GetAdById/')) {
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
  )
}

function withSuffix(suffix: string): URL[] {
  return calls.urls.filter((url) => url.pathname.endsWith(suffix))
}

function withPath(pathPart: string): URL[] {
  return calls.urls.filter((url) => url.pathname.includes(pathPart))
}

beforeEach(() => {
  clearMemoryCache()
  searchRows = []
  filterValues = []
  adDetails = new Map()
  totalAds = 45
  totalPages = 2
  stubUpstream()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('light search page payload', () => {
  test('streams lean timeline entries and never blocks on SSR ad-detail enrichment', async () => {
    totalPages = 1
    searchRows = [row(301), row(302, { isTopAd: true, title: 'Promoted 302' }), row(303)]
    const data = await loadSearchPageViewData({ cat: 24 })

    expect('items' in data.result).toBe(false)
    expect(Object.keys(data).toSorted()).toEqual(['filterSchema', 'result', 'state', 'taxonomy'])
    expect(Object.keys(data.result).toSorted()).toEqual([
      'nextCursor',
      'timeline',
      'total',
      'windowCapped',
    ])
    const timelineAds = data.result.timeline.flatMap((entry) =>
      entry.kind === 'ad' ? [entry.ad] : [],
    )
    expect(timelineAds.map((item) => item.id)).toEqual([301, 302, 303])
    expect(timelineAds.find((item) => item.id === 302)?.badges.promoted).toBe(true)
    expect(data.result.total).toBe(45)
    expect(data.result.nextCursor).toBeNull()
    expect(data.result.windowCapped).toBe(false)
    expect(JSON.stringify(data.result)).not.toContain('"items"')

    expect(withSuffix('/Search')).toHaveLength(1)
    expect(withPath('/GetAdById/')).toHaveLength(0)
  })

  test('full search loader returns initial batch with per-item cursors for the WebMCP tool', async () => {
    searchRows = [row(311), row(312, { isTopAd: true })]
    const data = await loadSearchPageData({ cat: 24 })

    const timelineAds = data.result.timeline.flatMap((entry) =>
      entry.kind === 'ad' ? [entry.ad] : [],
    )
    expect(timelineAds.map((item) => item.id)).toEqual([311, 312])
    expect(data.itemCursors).toHaveLength(2)
    expect(data.itemCursors?.[1]).toBe(data.result.nextCursor)
    expect(withPath('/GetAdById/')).toHaveLength(0)
  })
})

describe('light hub payloads', () => {
  test('brand hub returns lean result without ad-detail enrichment', async () => {
    filterValues = [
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
            title: 'BMW',
            value: '84',
            rank: 1,
            parentId: null,
            isToList: true,
          },
        ],
      },
    ]
    searchRows = [row(401), row(402, { isTopAd: true, title: 'Promoted 402' })]

    const hub = await getBrandHubSearchData({ cat: 24, filterKey: 'f31', value: '84' })
    expect(hub.available).toBe(true)
    if (!hub.available) return
    expect(hub.category?.id).toBe(24)
    expect('items' in hub.result).toBe(false)
    expect(hub.result.promoted.map((item) => item.id)).toEqual([402])
    expect(hub.result.organic.map((item) => item.id)).toEqual([401])
    expect(withSuffix('/Search')).toHaveLength(1)
    expect(withSuffix('/Search')[0]?.searchParams.get('f31')).toBe('84')
    expect(withPath('/GetAdById/')).toHaveLength(0)
  })

  test('brand hub rejects a seed filter missing from the live schema without searching', async () => {
    const hub = await getBrandHubSearchData({ cat: 24, filterKey: 'f31', value: '84' })
    expect(hub).toEqual({ available: false })
    expect(withSuffix('/Search')).toHaveLength(0)
  })
})

describe('ad page deferred similar data', () => {
  test('ad page shell loads only the detail and taxonomy; similar ads load separately', async () => {
    adDetails.set(
      55,
      detailRow(55, {
        adProperties: [
          { propertyId: 31, title: 'Марка', value: '85', valueDesc: 'Audi' },
          { propertyId: 32, title: 'Модел', value: '322', valueDesc: 'A4' },
        ],
      }),
    )
    filterValues = [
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
    ]
    searchRows = [row(55), row(56), row(57, { isTopAd: true, title: 'Promoted 57' })]

    const page = await loadAdPageData(55)
    expect(page.ad?.id).toBe(55)
    expect(page.categoryPath.map((category) => category.id)).toEqual([24])
    expect(withPath('/GetAdById/')).toHaveLength(1)
    expect(withSuffix('/Search')).toHaveLength(0)

    const similar = await getSimilarAdsForId(55)
    expect(similar.map((item) => item.id)).toEqual([56, 57])
    expect(withSuffix('/Search')).toHaveLength(1)
    // Detail was already cached by the shell loader.
    expect(withPath('/GetAdById/')).toHaveLength(1)
  })

  test('missing ad shells return empty data and similar lookup skips search', async () => {
    const page = await loadAdPageData(999)
    expect(page).toEqual({ ad: null, categoryPath: [] })
    expect(await getSimilarAdsForId(999)).toEqual([])
    expect(withSuffix('/Search')).toHaveLength(0)
  })
})
