import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { clearMemoryCache } from '#/server/cache.server'
import { fetchSavedAds } from '#/server/services/account.server'
import { getAdById } from '#/server/services/ads.server'
import { getHomeData } from '#/server/services/home.server'
import { searchAds } from '#/server/services/search.server'

const originalFetch = globalThis.fetch

let searchRows: Array<Record<string, unknown>>
let homeRows: Array<Record<string, unknown>>
let savedRows: Array<Record<string, unknown>>
let detailRows: Map<number, Record<string, unknown>>

const CATEGORIES = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChilds: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChilds: true },
  { id: 241, parentId: 24, title: 'Делови', rank: 1, level: 3, hasChilds: false },
  { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChilds: true },
  { id: 158, parentId: 157, title: 'Куќи', rank: 1, level: 2, hasChilds: true },
  { id: 160, parentId: 158, title: 'Вили', rank: 1, level: 3, hasChilds: false },
  { id: 558, parentId: null, title: 'Мобилни телефони', rank: 3, level: 1, hasChilds: false },
  { id: 580, parentId: null, title: 'Компјутери', rank: 4, level: 1, hasChilds: false },
  { id: 637, parentId: null, title: 'ТВ, фото и видео', rank: 5, level: 1, hasChilds: false },
]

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

function detailRow(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    createdDate: '2026-12-15T10:00:00',
    description: '',
    mainImage: 'https://reklama5.mk/photos/big/detail.jpg',
    largeImageList: [],
    smallImageList: [],
    adProperties: [],
    ...overrides,
  }
}

beforeEach(() => {
  clearMemoryCache()
  searchRows = []
  homeRows = []
  savedRows = []
  detailRows = new Map()
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(rawUrl)
      if (url.pathname.endsWith('/GetCategories')) {
        return jsonResponse({ status: true, values: CATEGORIES })
      }
      if (url.pathname.endsWith('/GetCities')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.endsWith('/Search')) {
        return jsonResponse({
          status: true,
          totalAds: searchRows.length,
          totalPages: 1,
          values: searchRows,
        })
      }
      if (url.pathname.endsWith('/GetHomePageAds')) {
        return jsonResponse({ status: true, values: homeRows })
      }
      if (url.pathname.endsWith('/GetTotalAdCount')) {
        return jsonResponse({ status: true, value: '42' })
      }
      if (url.pathname.includes('/GetAdById/')) {
        const id = Number(url.pathname.split('/').at(-1))
        const detail = detailRows.get(id)
        if (!detail) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        return jsonResponse({ status: true, values: [detail], userDetails: [] })
      }
      if (url.pathname.endsWith('/GetSavedAds')) {
        return jsonResponse({ status: true, values: savedRows })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('price plausibility at service boundaries', () => {
  test('searchAds normalizes fixed prices using category ancestry and fallback names', async () => {
    searchRows = [
      row(1, { price: '13', categoryId: 24 }),
      row(2, { price: '100', categoryId: 24 }),
      row(3, { price: '400', categoryId: 160 }),
      row(4, { price: '5', categoryId: 241 }),
      row(5, { price: '9', categoryId: 637 }),
      row(6, { price: '1' }),
      row(7, { price: '1', currency: 'USD', categoryId: 24 }),
    ]
    const result = await searchAds({
      q: '',
      categoryId: null,
      cityId: null,
      priceFrom: null,
      priceTo: null,
      sort: 'newest',
      page: 1,
      filters: {},
    })
    const byId = new Map(result.items.map((item) => [item.id, item.price]))
    expect(byId.get(1)).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(byId.get(2)).toEqual({
      kind: 'fixed',
      amount: 100,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(byId.get(3)?.kind).toBe('negotiable')
    expect(byId.get(4)).toEqual({ kind: 'fixed', amount: 5, currency: 'EUR', previousAmount: null })
    expect(byId.get(5)?.kind).toBe('negotiable')
    expect(byId.get(6)?.kind).toBe('negotiable')
    expect(byId.get(7)).toEqual({ kind: 'fixed', amount: 1, currency: 'USD', previousAmount: null })
  })

  test('getHomeData normalizes featured listings as well as search latest listings', async () => {
    homeRows = [
      row(701, { price: '13', categoryId: 24 }),
      row(702, { price: '400', categoryId: 160 }),
    ]
    searchRows = [row(703, { price: '13', categoryId: 24 })]
    const home = await getHomeData()
    expect(home.featured.map((item) => item.price.kind)).toEqual(['negotiable', 'negotiable'])
    expect(home.latest.map((item) => item.price.kind)).toEqual(['negotiable'])
  })

  test('getAdById normalizes detail prices after resolving breadcrumb ancestry or name fallback', async () => {
    detailRows.set(
      501,
      detailRow({
        adId: 501,
        title: 'Vila',
        price: '1',
        currencyType: '€',
        fullCategoryName: 'Недвижности / Куќи / Вили',
      }),
    )
    detailRows.set(
      502,
      detailRow({
        adId: 502,
        title: 'BMW 320d',
        price: '13',
        currencyType: '€',
        fullCategoryName: 'Автомобили',
      }),
    )

    const villa = await getAdById(501)
    expect(villa?.categoryId).toBe(160)
    expect(villa?.price).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'EUR',
      previousAmount: null,
    })

    const bmw = await getAdById(502)
    expect(bmw?.categoryId).toBeNull()
    expect(bmw?.price.kind).toBe('negotiable')
  })

  test('fetchSavedAds normalizes saved listing fixed prices', async () => {
    savedRows = [
      row(901, { price: '13', categoryId: 24 }),
      row(902, { price: '400', categoryId: 160 }),
    ]
    const data = await fetchSavedAds('test-token')
    expect(data.items.map((item) => item.price.kind)).toEqual(['negotiable', 'negotiable'])
  })
})
