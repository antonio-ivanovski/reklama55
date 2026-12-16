import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { encodeSearchCursor } from '#/lib/search-stream'
import { clearMemoryCache } from '#/server/cache.server'
import {
  loadHiddenSearchPageData,
  loadMoreSearchPageData,
  loadSearchPageViewData,
} from '#/server/services/search.server'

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

function row(id: number, price: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Listing ${id}`,
    price,
    currency: '€',
    categoryId: 24,
    cityId: 1,
    isTopAd: false,
    ...overrides,
  }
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

describe('cursor search page service', () => {
  test('streams visible timeline with collapsed hidden non-fixed prices and no hidden ad payloads', async () => {
    rowsByPage = {
      1: [
        row(1, '1', { title: 'Placeholder cheap' }),
        row(2, '1', { title: 'Placeholder cheap 2' }),
        row(3, '5000'),
        row(4, '1', { title: 'Placeholder after fixed' }),
        row(5, '7000'),
      ],
    }
    totalAds = 120
    totalPages = 1

    const data = await loadSearchPageViewData({ sort: 'price_asc' })
    expect(data.state).toEqual({ sort: 'price_asc' })
    expect(data.result.total).toBe(120)
    expect(data.result.nextCursor).toBeNull()
    expect(data.result.timeline.map((entry) => entry.kind)).toEqual([
      'hidden',
      'ad',
      'hidden',
      'ad',
    ])
    const firstHidden = data.result.timeline[0]
    const secondHidden = data.result.timeline[2]
    expect(firstHidden?.kind === 'hidden' ? firstHidden.count : 0).toBe(2)
    expect(secondHidden?.kind === 'hidden' ? secondHidden.count : 0).toBe(1)
    const ads = data.result.timeline.flatMap((entry) => (entry.kind === 'ad' ? [entry.ad] : []))
    expect(ads.map((ad) => ad.id)).toEqual([3, 5])
    expect(JSON.stringify(data.result)).not.toContain('Placeholder cheap')
    expect(JSON.stringify(data.result)).not.toContain('Listing 1')
    expect(searchCalls).toHaveLength(1)
    expect(searchCalls[0]?.searchParams.get('SortByPrice')).toBe('1')
  })

  test('hidden segment loader returns only its contiguous run and stops at fixed/visible items', async () => {
    rowsByPage = {
      1: [
        row(1, '1', { title: 'Hidden 1' }),
        row(2, '1', { title: 'Hidden 2' }),
        row(3, '5000', { title: 'Visible fixed' }),
        row(4, '1', { title: 'Hidden later' }),
        row(5, '6000', { title: 'Visible later' }),
      ],
    }
    totalAds = 5
    totalPages = 1
    const state = { sort: 'price_asc' as const }

    const firstCursor = encodeSearchCursor(state, 1, 0, 'hidden')
    const first = await loadHiddenSearchPageData({ state, cursor: firstCursor })
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.items.map((ad) => ad.id)).toEqual([1, 2])
    expect(first.items.map((ad) => ad.title)).toEqual(['Hidden 1', 'Hidden 2'])
    expect(first.nextCursor).toBeNull()

    const secondCursor = encodeSearchCursor(state, 1, 3, 'hidden')
    const second = await loadHiddenSearchPageData({ state, cursor: secondCursor })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.items.map((ad) => ad.id)).toEqual([4])
    expect(second.nextCursor).toBeNull()

    const visibleCursor = encodeSearchCursor(state, 1, 0, 'visible')
    const wrongMode = await loadHiddenSearchPageData({ state, cursor: visibleCursor })
    expect(wrongMode).toMatchObject({
      ok: false,
      code: 'SEARCH_CURSOR_INVALID',
      reason: 'mode-mismatch',
    })
  })

  test('re-sanitizes criteria, rejects mismatched cursors, and reports chunk continuation without duplicates', async () => {
    rowsByPage = {
      1: [
        row(1, '5000', { title: 'First' }),
        row(2, '5000', { title: 'Second' }),
        row(3, '5000', { title: 'Third' }),
        row(4, '5000', { title: 'Fourth' }),
      ],
    }
    totalAds = 4
    totalPages = 1
    const state = { q: 'bmw' }

    const invalidValueCursor = encodeSearchCursor(state, 1, 0, 'visible')
    const cleaned = await loadMoreSearchPageData({
      state: { q: 'bmw', f31: '<bad>' },
      cursor: invalidValueCursor,
      limit: 2,
      includeItemCursors: true,
    })
    expect(cleaned.ok).toBe(true)
    if (!cleaned.ok) return
    const firstIds = cleaned.result.timeline.flatMap((entry) =>
      entry.kind === 'ad' ? [entry.ad.id] : [],
    )
    expect(firstIds).toEqual([1, 2])
    expect(cleaned.result.nextCursor).not.toBeNull()
    expect(cleaned.itemCursors).toHaveLength(2)
    expect(cleaned.itemCursors?.[1]).toBe(cleaned.result.nextCursor)

    const callsBefore = searchCalls.length
    const mismatch = await loadMoreSearchPageData({
      state: { q: 'golf' },
      cursor: cleaned.result.nextCursor ?? '',
      limit: 2,
    })
    expect(mismatch).toMatchObject({
      ok: false,
      code: 'SEARCH_CURSOR_INVALID',
      reason: 'criteria-mismatch',
    })
    expect(searchCalls.length).toBe(callsBefore)

    const second = await loadMoreSearchPageData({
      state,
      cursor: cleaned.result.nextCursor ?? '',
      limit: 2,
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    const secondIds = second.result.timeline.flatMap((entry) =>
      entry.kind === 'ad' ? [entry.ad.id] : [],
    )
    expect(secondIds).toEqual([3, 4])
    expect(second.result.nextCursor).toBeNull()
    expect([...firstIds, ...secondIds]).toEqual([1, 2, 3, 4])
  })
})
