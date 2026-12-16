import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import { clearMemoryCache } from '#/server/cache.server'

const originalFetch = globalThis.fetch

let rowsByPage: Record<number, Array<Record<string, unknown>>>
let totalAds: number
let totalPages: number
let searchCalls: URL[]

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function row(id: number, price = '5000', overrides: Record<string, unknown> = {}) {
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

beforeEach(() => {
  clearMemoryCache()
  rowsByPage = {}
  totalAds = 0
  totalPages = 0
  searchCalls = []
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
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

async function readJson<T>(response: Response): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads known fixture shapes from the app under test
  return (await response.json()) as T
}

describe('GET /api/v1/search cursor stream', () => {
  test('returns a clean batch shape, omits hidden/out-of-range listings, and ignores legacy page', async () => {
    rowsByPage = {
      1: [
        row(1, '1', { title: 'Placeholder hidden' }),
        row(2, '5000', { isTopAd: true, title: 'Eligible' }),
        row(3, '15000', { title: 'Out of range' }),
      ],
    }
    totalAds = 123
    totalPages = 1
    const response = await apiApp.request('/api/v1/search?q=bmw&cat=24&priceTo=10000&page=2')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
    const body = await readJson<{
      query: Record<string, unknown>
      sort: string
      total: number
      nextCursor: string | null
      windowCapped: boolean
      counts: { promoted: number; organic: number }
      items: Array<Record<string, unknown>>
    }>(response)
    expect(body.query).toEqual({ q: 'bmw', cat: 24, priceTo: 10000 })
    expect('page' in body.query).toBe(false)
    expect('page' in body).toBe(false)
    expect('pageSize' in body).toBe(false)
    expect('totalPages' in body).toBe(false)
    expect(body.sort).toBe('newest')
    expect(body.total).toBe(123)
    expect(body.nextCursor).toBeNull()
    expect(body.windowCapped).toBe(false)
    expect(body.counts).toEqual({ promoted: 1, organic: 0 })
    expect(body.items.map((item) => item.id)).toEqual([2])
    expect(JSON.stringify(body)).not.toContain('Placeholder hidden')
  })

  test('continues with nextCursor and returns 400 INVALID_CURSOR before searching on bad/mismatched cursors', async () => {
    rowsByPage = {
      1: Array.from({ length: 45 }, (_, index) => row(index + 1)),
      2: [row(46), row(47)],
    }
    totalAds = 47
    totalPages = 2

    const firstResponse = await apiApp.request('/api/v1/search?q=passat')
    expect(firstResponse.status).toBe(200)
    const first = await readJson<{
      total: number
      nextCursor: string | null
      items: Array<{ id: number }>
    }>(firstResponse)
    expect(first.total).toBe(47)
    expect(first.items.map((item) => item.id)).toEqual(
      Array.from({ length: 45 }, (_, index) => index + 1),
    )
    expect(typeof first.nextCursor).toBe('string')
    if (!first.nextCursor) throw new Error('Expected nextCursor')

    const nextResponse = await apiApp.request(
      `/api/v1/search?q=passat&cursor=${encodeURIComponent(first.nextCursor)}`,
    )
    expect(nextResponse.status).toBe(200)
    const next = await readJson<{ nextCursor: string | null; items: Array<{ id: number }> }>(
      nextResponse,
    )
    expect(next.items.map((item) => item.id)).toEqual([46, 47])
    expect(next.nextCursor).toBeNull()

    const callsBefore = searchCalls.length
    const changed = await apiApp.request(
      `/api/v1/search?q=golf&cursor=${encodeURIComponent(first.nextCursor)}`,
    )
    expect(changed.status).toBe(400)
    const changedBody = await readJson<{
      error: { code: string; message: string; retryable: boolean }
    }>(changed)
    expect(changedBody.error.code).toBe('INVALID_CURSOR')
    expect(changedBody.error.message).toContain('criteria')
    expect(changedBody.error.message).not.toContain('page 1')
    expect(changedBody.error.retryable).toBe(false)

    const malformed = await apiApp.request('/api/v1/search?q=passat&cursor=garbage')
    expect(malformed.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(malformed)).error.code).toBe(
      'INVALID_CURSOR',
    )
    expect(searchCalls.length).toBe(callsBefore)
  })
})
