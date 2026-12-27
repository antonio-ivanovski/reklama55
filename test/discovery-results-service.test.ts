import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { SearchPageResult } from '#/lib/domain'
import { clearMemoryCache } from '#/server/cache.server'
import { loadDiscoveryResultsPageData } from '#/server/services/discovery-results.server'
import { loadSearchPageViewData } from '#/server/services/search.server'

const originalFetch = globalThis.fetch

type RowsByPage = Record<number, Array<Record<string, unknown>>>

let rowsByPage: RowsByPage
let totalAds: number
let totalPages: number
let searchCalls: URL[]

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function row(id: number) {
  return {
    id,
    title: `Listing ${id}`,
    price: '5000',
    currency: '€',
    categoryId: 24,
    cityId: 1,
    isTopAd: false,
  }
}

function rowsForPage(page: number, count = 45, startId = (page - 1) * 45 + 1) {
  return Array.from({ length: count }, (_, index) => row(startId + index))
}

function timelineIds(result: SearchPageResult): number[] {
  return result.timeline.flatMap((entry) => (entry.kind === 'ad' ? [entry.ad.id] : []))
}

function stubUpstream(): void {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const rawUrl =
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const url = new URL(rawUrl)
      if (url.pathname.endsWith('/GetCategories')) {
        return jsonResponse({
          status: true,
          values: [
            { id: 24, parentId: null, title: 'Автомобили', rank: 1, hasChilds: false, level: 1 },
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
        return jsonResponse({ status: true, values: [] })
      }
      if (url.pathname.endsWith('/Search')) {
        searchCalls.push(url)
        const page = Number(url.searchParams.get('page') ?? '1')
        return jsonResponse({
          status: true,
          totalAds,
          totalPages,
          values: rowsByPage[page] ?? [],
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

beforeEach(() => {
  clearMemoryCache()
  rowsByPage = {}
  totalAds = 0
  totalPages = 0
  searchCalls = []
  stubUpstream()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('discovery SSR pagination service', () => {
  test('page 2 continues the same criteria-bound stream without repeating page 1 listings', async () => {
    totalAds = 180
    totalPages = 4
    rowsByPage = {
      1: rowsForPage(1),
      2: rowsForPage(2),
      3: rowsForPage(3),
      4: rowsForPage(4),
    }
    const state = { cat: 24, city: 1 }
    const first = await loadSearchPageViewData(state)
    expect(timelineIds(first.result)).toEqual(Array.from({ length: 45 }, (_, index) => index + 1))
    expect(first.result.nextCursor).not.toBeNull()

    const page2 = await loadDiscoveryResultsPageData({ state, page: 2 })
    expect(page2).not.toBeNull()
    if (!page2) return
    expect(page2.page).toBe(2)
    expect(page2.state).toEqual(state)
    expect(page2.result.total).toBe(180)
    expect(timelineIds(page2.result)).toEqual(Array.from({ length: 45 }, (_, index) => index + 46))
    expect(page2.result.nextCursor).not.toBeNull()
    expect(searchCalls).toHaveLength(2)
    expect(searchCalls.map((url) => url.searchParams.get('cat'))).toEqual(['24', '24'])
    expect(searchCalls.map((url) => url.searchParams.get('city'))).toEqual(['1', '1'])
    expect(searchCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2'])
  })

  test('page 4 is capped at four stream batches and keeps progress for the next cursor', async () => {
    totalAds = 225
    totalPages = 5
    rowsByPage = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => {
        const page = index + 1
        return [page, rowsForPage(page)]
      }),
    )

    const page4 = await loadDiscoveryResultsPageData({ state: { cat: 24 }, page: 4 })
    expect(page4).not.toBeNull()
    if (!page4) return
    expect(timelineIds(page4.result)).toEqual(Array.from({ length: 45 }, (_, index) => index + 136))
    expect(page4.result.nextCursor).not.toBeNull()
    expect(searchCalls).toHaveLength(4)
    expect(searchCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2', '3', '4'])
  })

  test('drops listings repeated by upstream on a later page', async () => {
    totalAds = 90
    totalPages = 2
    rowsByPage = {
      1: rowsForPage(1),
      2: [row(45), ...rowsForPage(2, 44, 46)],
    }

    const page2 = await loadDiscoveryResultsPageData({ state: { cat: 24 }, page: 2 })
    expect(page2).not.toBeNull()
    if (!page2) return
    expect(timelineIds(page2.result)).toEqual(Array.from({ length: 44 }, (_, index) => index + 46))
  })

  test('rejects non-clean criteria and out-of-range pages before upstream work', async () => {
    totalAds = 180
    totalPages = 4
    rowsByPage = { 1: rowsForPage(1), 2: rowsForPage(2) }

    expect(await loadDiscoveryResultsPageData({ state: { q: 'bmw' }, page: 2 })).toBeNull()
    expect(
      await loadDiscoveryResultsPageData({ state: { cat: 24, priceFrom: 100 }, page: 2 }),
    ).toBeNull()
    expect(await loadDiscoveryResultsPageData({ state: { city: 1 }, page: 1 })).toBeNull()
    expect(await loadDiscoveryResultsPageData({ state: { city: 1 }, page: 5 })).toBeNull()
    expect(searchCalls).toHaveLength(0)
  })

  test('returns null when the requested page overflows available results', async () => {
    totalAds = 10
    totalPages = 1
    rowsByPage = { 1: rowsForPage(1, 10) }

    expect(await loadDiscoveryResultsPageData({ state: {}, page: 2 })).toBeNull()
    expect(searchCalls).toHaveLength(1)
  })
})
