import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import { clearMemoryCache } from '#/server/cache.server'
import { getFilterSchema } from '#/server/services/filters.server'

const originalFetch = globalThis.fetch

interface UpstreamCall {
  url: string
}

let calls: UpstreamCall[]

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function stubTaxonomyFetch(): void {
  calls = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      calls.push({ url })
      if (url.includes('/apiWeb/GetCategories')) {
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
      if (url.includes('/apiWeb/GetCities')) {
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
      if (url.includes('/apiWeb/GetSearchProperties')) {
        return jsonResponse({ status: true, values: [] })
      }
      if (url.includes('/apiWeb/Search')) {
        return jsonResponse({ status: true, totalAds: 0, totalPages: 0, values: [] })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

function upstreamCallCount(fragment: string): number {
  return calls.filter((call) => call.url.includes(fragment)).length
}

beforeEach(() => {
  clearMemoryCache()
  stubTaxonomyFetch()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('REST category validation', () => {
  test('rejects unknown filter category ids before any filter upstream call', async () => {
    const response = await apiApp.request('/api/v1/filters?catId=9999999999')
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('CATEGORY_NOT_FOUND')
    expect(upstreamCallCount('/apiWeb/GetCategories')).toBe(1)
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(0)

    const malformed = await apiApp.request('/api/v1/filters?catId=abc')
    expect(malformed.status).toBe(400)
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(0)
  })

  test('rejects unknown search category ids before filter or search upstream calls', async () => {
    const response = await apiApp.request('/api/v1/search?cat=9999999999')
    expect(response.status).toBe(404)
    const body = (await response.json()) as { error: { code: string } }
    expect(body.error.code).toBe('CATEGORY_NOT_FOUND')
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(0)
    expect(upstreamCallCount('/apiWeb/Search')).toBe(0)
  })

  test('accepts a known category and caches its schema', async () => {
    const first = await apiApp.request('/api/v1/filters?catId=24')
    expect(first.status).toBe(200)
    const second = await apiApp.request('/api/v1/filters?catId=24')
    expect(second.status).toBe(200)
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(1)
  })

  test('getFilterSchema returns an uncached empty schema for non-taxonomy ids', async () => {
    expect(await getFilterSchema(9999999999)).toEqual({ categoryId: 9999999999, controls: [] })
    expect(await getFilterSchema(9999999999)).toEqual({ categoryId: 9999999999, controls: [] })
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(0)
    expect(upstreamCallCount('/apiWeb/GetCategories')).toBe(1)

    expect(await getFilterSchema(24)).toEqual({ categoryId: 24, controls: [] })
    expect(await getFilterSchema(24)).toEqual({ categoryId: 24, controls: [] })
    expect(upstreamCallCount('/apiWeb/GetSearchProperties')).toBe(1)
  })
})
