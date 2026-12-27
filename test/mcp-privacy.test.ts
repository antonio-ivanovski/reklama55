import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import type { FilterControl, FilterSchema } from '#/lib/filters'
import { decodeSearchCursor } from '#/lib/search-stream'
import { SITE_URL } from '#/lib/seo'
import {
  buildMcpFilterControls,
  buildMcpFilterOptions,
  handleMcpPost,
  type McpEnv,
} from '#/server/api/mcp'
import { clearMemoryCache } from '#/server/cache.server'

const originalFetch = globalThis.fetch

const CATEGORY_TITLE = 'Cars 070 123 456 seller@example.com'
const CITY_NAME = 'Skopje 070 123 456 www.leak.example'

interface DetailFixture {
  title: string
  location: string
  category: string
  description: string
  specs: Array<{ title: string; value: string }>
  sellerName: string
  image: string
  images?: string[]
}

interface SearchRowFixture {
  id: number
  title: string
  price?: string
  currency?: string
  images?: string[]
  mainImage?: string
}

let detailFixture: DetailFixture
let detailPrice: string
let searchRows: SearchRowFixture[]
let searchTotal: number | null
let searchTotalPages: number
let searchCalls: number
let imageRequests: string[]
let imageHandler: ((url: string) => Response) | null

function defaultDetailFixture(): DetailFixture {
  return {
    title: 'Passat 070 123 456 seller@example.com https://evil.example/title',
    location: 'Skopje 070 123 456 https://evil.example/location',
    category: CATEGORY_TITLE,
    description: 'Call 070 123 456 or seller@example.com. See https://evil.example/description.',
    specs: [
      { title: 'Contact 070 123 456', value: 'seller@example.com' },
      { title: 'Website www.evil.example', value: 'https://evil.example/spec' },
      { title: 'Марка', value: 'Volkswagen' },
      { title: 'Модел', value: 'Passat' },
    ],
    sellerName: 'Seller 070 123 456 www.evil.example',
    image: 'https://reklama5.mk/photos/big/car42.jpg',
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function binaryResponse(bytes: number[] | Uint8Array, contentType = 'image/jpeg'): Response {
  return new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': contentType },
  })
}

function stubUpstream(): void {
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('/apiWeb/GetCategories')) {
        return jsonResponse({
          status: true,
          values: [
            {
              id: 24,
              parentId: null,
              title: CATEGORY_TITLE,
              rank: 1,
              hasChilds: false,
              level: 1,
            },
            {
              id: 25,
              parentId: null,
              title: 'Home https://evil.example/category',
              rank: 2,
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
              name: CITY_NAME,
              latitude: null,
              longitude: null,
              hasChilds: false,
            },
          ],
        })
      }
      if (url.includes('/apiWeb/GetSearchProperties')) {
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
                  title: 'Volkswagen',
                  value: '84',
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
                  title: 'Passat',
                  value: '10',
                  rank: 1,
                  parentId: 84,
                  isToList: true,
                },
                {
                  id: 3,
                  propertyId: 32,
                  title: 'Golf',
                  value: '11',
                  rank: 2,
                  parentId: 84,
                  isToList: true,
                },
              ],
            },
          ],
        })
      }
      if (url.includes('/apiWeb/GetAdById/')) {
        if (!url.includes('/apiWeb/GetAdById/42')) {
          return jsonResponse({ status: false, errorCode: 404, message: 'not found' })
        }
        const detailImages =
          detailFixture.images ?? (detailFixture.image ? [detailFixture.image] : [])
        return jsonResponse({
          status: true,
          values: [
            {
              adId: 42,
              createdDate: '2026-12-15T10:00:00',
              title: detailFixture.title,
              price: detailPrice,
              currencyType: '€',
              cityId: 1,
              fullCityText: detailFixture.location,
              fullCategoryName: detailFixture.category,
              description: detailFixture.description,
              mainImage: detailFixture.image,
              largeImageList: detailImages,
              smallImageList: detailImages,
              adProperties: detailFixture.specs.map((spec, index) => ({
                propertyId: index + 1,
                title: spec.title,
                value: spec.value,
              })),
            },
          ],
          userDetails: [
            {
              userId: 7,
              userName: detailFixture.sellerName,
              city: 'Skopje',
              opstina: 'Centar',
              phone: '+389 70 000 001',
              email: 'private-seller@example.com',
              website: 'https://private-seller.example',
              isVerified: true,
              isPremium: false,
              isCompany: false,
            },
          ],
        })
      }
      if (url.includes('/apiWeb/Search')) {
        searchCalls += 1
        return jsonResponse({
          status: true,
          totalAds: searchTotal ?? searchRows.length,
          totalPages: searchTotalPages,
          values: searchRows.map((row) => ({
            id: row.id,
            title: row.title,
            price: row.price ?? '8500',
            currency: row.currency ?? '€',
            mainImage: row.mainImage ?? 'https://reklama5.mk/photos/big/car.jpg',
            images: row.images ?? [],
            date: '15.12.2026',
            createdDate: '2026-12-15T10:00:00',
            categoryId: 24,
            cityId: 1,
            subTitle: '2015 • 190.000 km',
          })),
        })
      }
      if (url.includes('/photos/')) {
        imageRequests.push(url)
        if (imageHandler) return imageHandler(url)
        return binaryResponse([0xff, 0xd8, 0xff, 0xe0], 'image/jpeg')
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' }, 404)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

interface RpcResponse {
  result?: {
    content?: McpContentBlock[]
    structuredContent?: Record<string, unknown>
    isError?: boolean
  }
  error?: { code: number; message: string }
}

interface CallMcpOptions {
  env?: McpEnv
  headers?: Record<string, string>
}

interface McpContentBlock {
  type: string
  text?: string
  data?: string
  mimeType?: string
}

function expectedTextBudget(name: string, args: Record<string, unknown>): number {
  if (name === 'get_ad_images') return 3000
  if (args.detail === 'expanded') {
    if (name === 'search_ads') return 3000
    if (name === 'get_ad' || name === 'get_ads' || name === 'compare_listings') return 6000
  }
  return 1500
}

async function callMcpTool(
  name: string,
  args: Record<string, unknown>,
  options: CallMcpOptions = {},
): Promise<{
  text: string
  payload: Record<string, unknown>
  isError: boolean
  content: McpContentBlock[]
}> {
  const response = await handleMcpPost(
    new Request('https://reklama55.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...options.headers },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    }),
    options.env,
  )
  expect(response.status).toBe(200)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads MCP JSON-RPC response body
  const body = (await response.json()) as RpcResponse
  const content = body.result?.content ?? []
  const text = content[0]?.text ?? ''
  expect(text.length).toBeLessThanOrEqual(expectedTextBudget(name, args))
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads JSON text produced by the MCP tool
  const payload = JSON.parse(text) as Record<string, unknown>
  if (body.result?.isError) {
    expect(body.result.structuredContent).toBeUndefined()
  } else {
    expect(body.result?.structuredContent).toEqual(payload)
  }
  return { text, payload, isError: body.result?.isError === true, content }
}

function payloadItemIds(payload: Record<string, unknown>): number[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads MCP JSON items
  const items = (payload.items as Array<Record<string, unknown>>) ?? []
  return items.map((item) => Number(item.id))
}

beforeEach(() => {
  clearMemoryCache()
  detailFixture = defaultDetailFixture()
  detailPrice = '8500'
  searchTotal = null
  searchTotalPages = 1
  searchCalls = 0
  imageRequests = []
  imageHandler = null
  searchRows = [
    { id: 42, title: 'Source 070 123 456 seller@example.com' },
    { id: 43, title: 'Golf 070 123 456 https://evil.example/golf' },
    { id: 43, title: 'Golf duplicate 070 123 456' },
    { id: 44, title: 'Audi www.evil.example/audi' },
    { id: 45, title: 'BMW seller@example.com' },
  ]
  stubUpstream()
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

describe('MCP privacy and output bounds', () => {
  test('redacts listing free text across search_ads, get_ad and similar_ads and preserves official fields', async () => {
    const search = await callMcpTool('search_ads', { query: 'privacy' })
    expect(search.isError).toBe(false)
    expect(search.text).not.toContain('070')
    expect(search.text).not.toContain('seller@example.com')
    expect(search.text).not.toContain('evil.example')
    const searchItems = search.payload.items as Array<Record<string, unknown>>
    expect(searchItems.length).toBeGreaterThan(0)
    expect(String(searchItems[0]?.title)).toContain('[contact removed]')
    for (const item of searchItems) {
      expect(item.url).toBe(`${SITE_URL}/mk/ad/${String(item.id)}`)
      expect(String(item.title)).not.toContain('070')
      expect(String(item.title)).not.toContain('seller@example.com')
      expect(String(item.title)).not.toContain('evil.example')
    }
    expect(String(searchItems[0]?.location)).toContain('[contact removed]')
    expect(String(searchItems[0]?.location)).toContain('[link removed]')
    expect(String(searchItems[0]?.category)).toContain('[contact removed]')

    const ad = await callMcpTool('get_ad', { id: 42 })
    expect(ad.isError).toBe(false)
    expect(ad.payload.id).toBe(42)
    expect(ad.payload.url).toBe(`${SITE_URL}/mk/ad/42`)
    expect(ad.payload.image).toBe('https://reklama5.mk/photos/big/car42.jpg')
    expect(ad.payload.truncated).toBe(false)
    expect(ad.text).not.toContain('070')
    expect(ad.text).not.toContain('seller@example.com')
    expect(ad.text).not.toContain('evil.example')
    expect(ad.text).not.toContain('private-seller@example.com')
    expect(String(ad.payload.title)).toContain('[contact removed]')
    expect(String(ad.payload.location)).toContain('[contact removed]')
    expect(String(ad.payload.category)).toContain('[contact removed]')
    expect(String(ad.payload.description_excerpt)).toContain('[contact removed]')
    expect(String(ad.payload.seller_name)).toContain('[contact removed]')
    const specs = ad.payload.specs as Array<{ label?: string; value?: string }>
    expect(specs.length).toBe(4)
    expect(String(specs[0]?.label)).toContain('[contact removed]')
    expect(String(specs[1]?.value)).toContain('[link removed]')

    const similar = await callMcpTool('similar_ads', { id: 42, limit: 6 })
    expect(similar.isError).toBe(false)
    expect(similar.payload.truncated).toBe(false)
    expect(similar.text).not.toContain('070')
    expect(similar.text).not.toContain('seller@example.com')
    expect(similar.text).not.toContain('evil.example')
    const similarItems = similar.payload.items as Array<Record<string, unknown>>
    expect(similar.payload.count).toBe(similarItems.length)
    const ids = similarItems.map((item) => Number(item.id))
    expect(ids).toEqual([43, 44, 45])
    expect(new Set(ids).size).toBe(ids.length)
  })

  test('redacts category and filter labels before clipping them', async () => {
    const categories = await callMcpTool('list_categories', {})
    expect(categories.isError).toBe(false)
    expect(categories.text).not.toContain('070')
    expect(categories.text).not.toContain('seller@example.com')
    expect(categories.text).not.toContain('evil.example')
    const categoryItems = categories.payload.items as Array<Record<string, unknown>>
    expect(String(categoryItems.find((item) => item.id === 24)?.title)).toBe(
      'Cars [contact removed]',
    )
    expect(String(categoryItems.find((item) => item.id === 25)?.title)).toContain('[link removed]')

    const category = {
      id: 24,
      title: `Cars ${'x'.repeat(55)} 070 123 456 seller@example.com`,
    }
    const controls: FilterControl[] = [
      {
        kind: 'select',
        key: 'f31',
        propertyId: 31,
        label: `${'L'.repeat(41)} 070 123 456 seller@example.com`,
        labelEn: 'Brand',
        multiple: false,
        options: [{ value: '1', label: `${'O'.repeat(41)} 070 123 456 seller@example.com` }],
        display: 'chips',
        group: 'primary',
      },
    ]
    const schema: FilterSchema = { categoryId: 24, controls }

    const controlsResult = buildMcpFilterControls(schema, category)
    const controlsText = controlsResult.content[0]?.text ?? ''
    expect(controlsResult.isError).toBeUndefined()
    expect(controlsText.length).toBeLessThanOrEqual(1500)
    expect(controlsText).not.toContain('070')
    expect(controlsText).not.toContain('seller@example.com')
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test reads JSON produced by the tool helper
    const controlsPayload = JSON.parse(controlsText) as {
      category?: string
      controls?: Array<{ label?: string }>
    }
    expect(String(controlsPayload.category)).toContain('[contact removed]')
    expect(String(controlsPayload.controls?.[0]?.label)).toContain('[contact removed]')

    const optionsResult = buildMcpFilterOptions(schema, category, { control: 'f31' })
    const optionsText = optionsResult.content[0]?.text ?? ''
    expect(optionsResult.isError).toBeUndefined()
    expect(optionsText.length).toBeLessThanOrEqual(1500)
    expect(optionsText).not.toContain('070')
    expect(optionsText).not.toContain('seller@example.com')
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test reads JSON produced by the tool helper
    const optionsPayload = JSON.parse(optionsText) as {
      category?: string
      options?: Array<{ label?: string }>
    }
    expect(String(optionsPayload.category)).toContain('[contact removed]')
    expect(String(optionsPayload.options?.[0]?.label)).toContain('[contact removed]')
  })

  test('get_ad redacts before clipping fields and still fits the budget', async () => {
    const phone = '070 123 456'
    const email = 'seller@example.com'
    detailFixture = {
      title: `${'T'.repeat(135)} ${phone} ${email}`,
      location: `${'L'.repeat(115)} ${phone}`,
      category: `${'C'.repeat(115)} ${phone} ${email}`,
      description: `${'D'.repeat(280)} ${phone} ${email} https://evil.example/x ${'more '.repeat(40)}`,
      specs: [
        { title: `${'S'.repeat(45)} ${phone}`, value: `${'V'.repeat(55)} ${email}` },
        { title: `${'S'.repeat(45)} ${phone}`, value: `${'V'.repeat(55)} ${email}` },
      ],
      sellerName: `${'N'.repeat(95)} ${phone}`,
      image: 'https://reklama5.mk/photos/big/car42.jpg',
    }
    const ad = await callMcpTool('get_ad', { id: 42 })
    expect(ad.isError).toBe(false)
    expect(ad.payload.truncated).toBe(true)
    expect(ad.payload.url).toBe(`${SITE_URL}/mk/ad/42`)
    expect(ad.text).not.toContain('070')
    expect(ad.text).not.toContain('123 456')
    expect(ad.text).not.toContain('seller@example.com')
    expect(ad.text).not.toContain('evil.example')
  })

  test('get_ad shrinks past the 60-character excerpt step and keeps valid bounded output', async () => {
    const longImage = `https://reklama5.mk/photos/big/${'a'.repeat(1200)}.jpg`
    detailFixture = {
      ...defaultDetailFixture(),
      title: 'Passat',
      location: 'Skopje',
      category: 'Cars',
      description: 'word '.repeat(80),
      specs: [],
      sellerName: 'Seller',
      image: longImage,
    }
    const ad = await callMcpTool('get_ad', { id: 42 })
    expect(ad.isError).toBe(false)
    expect(ad.text.length).toBeLessThanOrEqual(1500)
    expect(ad.payload.truncated).toBe(true)
    expect(ad.payload.url).toBe(`${SITE_URL}/mk/ad/42`)
    expect(ad.payload.image).toBeUndefined()
    if (typeof ad.payload.description_excerpt === 'string') {
      expect(ad.payload.description_excerpt.length).toBeLessThanOrEqual(60)
    }
  })

  test('similar_ads deduplicates ids and signals truncation when output drops items', async () => {
    searchRows = [
      { id: 43, title: 'Golf' },
      { id: 43, title: 'Golf duplicate' },
      { id: 44, title: 'Audi' },
      { id: 45, title: 'BMW' },
    ]
    const deduped = await callMcpTool('similar_ads', { id: 42, limit: 6 })
    expect(deduped.isError).toBe(false)
    expect(deduped.payload.truncated).toBe(false)
    const dedupedItems = deduped.payload.items as Array<Record<string, unknown>>
    expect(dedupedItems.map((item) => item.id)).toEqual([43, 44, 45])
    expect(deduped.payload.count).toBe(3)

    clearMemoryCache()
    searchRows = Array.from({ length: 6 }, (_, index) => ({
      id: 100 + index,
      title: `${'Long listing title '.repeat(12)} ${index}`,
    }))
    const bounded = await callMcpTool('similar_ads', { id: 42, limit: 6 })
    expect(bounded.isError).toBe(false)
    expect(bounded.payload.truncated).toBe(true)
    const boundedItems = bounded.payload.items as Array<Record<string, unknown>>
    expect(boundedItems.length).toBeLessThan(6)
    expect(bounded.payload.count).toBe(boundedItems.length)
    expect(bounded.text.length).toBeLessThanOrEqual(1500)
  })

  test('tool errors stay valid JSON within the output budget', () => {
    const longKey = `f${'9'.repeat(400)}`
    const controls: FilterControl[] = Array.from({ length: 8 }, (_, index) => ({
      kind: 'select',
      key: `${longKey}${index}`,
      propertyId: index + 1,
      label: 'Control',
      multiple: false,
      options: [{ value: '1', label: 'One' }],
      display: 'chips',
      group: 'more',
    }))
    const schema: FilterSchema = { categoryId: 24, controls }
    const result = buildMcpFilterOptions(schema, { id: 24, title: 'Cars' }, { control: 'missing' })
    expect(result.isError).toBe(true)
    const text = result.content[0]?.text ?? ''
    expect(text.length).toBeLessThanOrEqual(1500)
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test reads JSON produced by the tool helper
    const payload = JSON.parse(text) as { error?: string; code?: string; retryable?: boolean }
    expect(payload.code).toBe('FILTER_UNKNOWN')
    expect(payload.retryable).toBe(false)
    expect(typeof payload.error).toBe('string')
    expect((payload.error ?? '').length).toBeGreaterThan(0)
  })
})

describe('MCP search window cursors and filter validation', () => {
  test('traverses with next_cursor without gaps across batches', async () => {
    searchRows = Array.from({ length: 10 }, (_, index) => ({
      id: index + 1,
      title: `Ad ${index + 1}`,
    }))
    const first = await callMcpTool('search_ads', { query: 'traverse' })
    expect(first.isError).toBe(false)
    expect(first.payload.total).toBe(10)
    expect('page' in first.payload).toBe(false)
    expect('page_size' in first.payload).toBe(false)
    expect('total_pages' in first.payload).toBe(false)
    expect(first.payload.truncated).toBe(true)
    expect(typeof first.payload.next_cursor).toBe('string')
    const firstIds = payloadItemIds(first.payload)
    expect(firstIds.length).toBeGreaterThan(0)
    expect(firstIds.length).toBeLessThan(10)
    expect(first.payload.returned).toBe(firstIds.length)
    expect(firstIds).toEqual(Array.from({ length: firstIds.length }, (_, index) => index + 1))

    const next = await callMcpTool('search_ads', {
      query: 'traverse',
      cursor: first.payload.next_cursor,
    })
    expect(next.isError).toBe(false)
    expect('page' in next.payload).toBe(false)
    expect(next.payload.returned).toBe(10 - firstIds.length)
    expect(next.payload.truncated).toBe(false)
    expect(next.payload.next_cursor).toBeNull()
    const nextIds = payloadItemIds(next.payload)
    expect(nextIds).toEqual(
      Array.from({ length: 10 - firstIds.length }, (_, index) => firstIds.length + index + 1),
    )
  })

  test('recomputes next_cursor after budget shrinking without skipping listings', async () => {
    searchRows = Array.from({ length: 10 }, (_, index) => ({
      id: 100 + index,
      title: `${'Long listing title '.repeat(12)} ${index}`,
    }))
    const first = await callMcpTool('search_ads', { query: 'shrink' })
    expect(first.isError).toBe(false)
    const firstIds = payloadItemIds(first.payload)
    expect(firstIds.length).toBeGreaterThan(0)
    expect(firstIds.length).toBeLessThan(8)
    expect(first.payload.truncated).toBe(true)
    expect(typeof first.payload.next_cursor).toBe('string')
    const firstCursor = String(first.payload.next_cursor)
    expect(decodeSearchCursor(firstCursor, { q: 'shrink' }, 'visible')).toEqual({
      ok: true,
      mode: 'visible',
      page: 1,
      offset: firstIds.length,
    })
    const seen = [...firstIds]
    let cursor: string | null = firstCursor
    let guard = 0
    while (cursor !== null && guard < 12) {
      guard += 1
      // oxlint-disable-next-line eslint/no-await-in-loop -- cursor traversal is intentionally sequential
      const next = await callMcpTool('search_ads', { query: 'shrink', cursor })
      expect(next.isError).toBe(false)
      expect(next.text.length).toBeLessThanOrEqual(1500)
      expect('page' in next.payload).toBe(false)
      seen.push(...payloadItemIds(next.payload))
      cursor = typeof next.payload.next_cursor === 'string' ? next.payload.next_cursor : null
    }
    expect(guard).toBeLessThan(12)
    expect(seen).toEqual(Array.from({ length: 10 }, (_, index) => 100 + index))
  })

  test('rejects changed criteria and invalid cursors before searching', async () => {
    searchRows = Array.from({ length: 10 }, (_, index) => ({
      id: index + 1,
      title: `Ad ${index + 1}`,
    }))
    const first = await callMcpTool('search_ads', { query: 'passat', price_max: 10000 })
    expect(typeof first.payload.next_cursor).toBe('string')
    const cursor = String(first.payload.next_cursor)
    const callsBefore = searchCalls
    const changedQuery = await callMcpTool('search_ads', {
      query: 'golf',
      price_max: 10000,
      cursor,
    })
    expect(changedQuery.isError).toBe(true)
    expect(String(changedQuery.payload.error)).toContain('criteria')
    expect(String(changedQuery.payload.error)).not.toContain('page 1')
    const changedPrice = await callMcpTool('search_ads', {
      query: 'passat',
      price_max: 9000,
      cursor,
    })
    expect(changedPrice.isError).toBe(true)
    const malformed = await callMcpTool('search_ads', {
      query: 'passat',
      price_max: 10000,
      cursor: 'not-a-cursor',
    })
    expect(malformed.isError).toBe(true)
    expect(String(malformed.payload.error)).not.toContain('page 1')
    expect(searchCalls).toBe(callsBefore)
  })

  test('filters EUR/MKD bounds with deduped items while preserving upstream totals', async () => {
    searchTotal = 321
    searchTotalPages = 12
    searchRows = [
      { id: 1, title: 'EUR in range', price: '9000', currency: 'EUR' },
      { id: 1, title: 'Duplicate id', price: '1', currency: 'EUR' },
      { id: 2, title: 'EUR too high', price: '15000', currency: 'EUR' },
      { id: 3, title: 'MKD in range', price: '615000', currency: 'MKD' },
      { id: 4, title: 'MKD too low', price: '100000', currency: 'MKD' },
    ]
    const result = await callMcpTool('search_ads', {
      query: 'money',
      price_min: 5000,
      price_max: 10000,
    })
    expect(result.isError).toBe(false)
    expect(result.payload.total).toBe(321)
    expect('total_pages' in result.payload).toBe(false)
    expect('page' in result.payload).toBe(false)
    expect(payloadItemIds(result.payload)).toEqual([1, 3])
    expect(typeof result.payload.next_cursor).toBe('string')
  })

  test('rejects invalid or silently dropped filters and documents MCP cursor behavior', async () => {
    const noCategory = await callMcpTool('search_ads', { filters: { f31: '84' } })
    expect(noCategory.isError).toBe(true)
    expect(String(noCategory.payload.error)).toContain('category')
    const unknown = await callMcpTool('search_ads', {
      query: 'filters',
      category: 24,
      filters: { f999: '1' },
    })
    expect(unknown.isError).toBe(true)
    expect(String(unknown.payload.error)).toContain('f999')
    const invalidValue = await callMcpTool('search_ads', {
      query: 'filters',
      category: 24,
      filters: { f31: '999' },
    })
    expect(invalidValue.isError).toBe(true)
    expect(String(invalidValue.payload.error)).toContain('f31')
    expect(searchCalls).toBe(0)

    const docs = readFileSync(new URL('../docs/api.md', import.meta.url), 'utf8')
    const mcpStart = docs.indexOf('## MCP endpoint')
    expect(mcpStart).toBeGreaterThanOrEqual(0)
    const mcpSection = docs.slice(mcpStart)
    expect(mcpSection).toContain('next_cursor')
    expect(mcpSection).toContain('`cursor?`')
    expect(mcpSection).toContain('without a `category`')
    expect(mcpSection).toContain('output-budget shrinking')
    for (const tool of ['get_ads', 'compare_listings', 'get_price_context', 'list_cities']) {
      expect(mcpSection).toContain(`\`${tool}\``)
    }
    expect(mcpSection).toContain('next_offset')
    expect(mcpSection).toContain('truncated?')
  })

  test('maps bilingual filter labels and dependencies before searching', async () => {
    searchRows = [{ id: 43, title: 'Filtered listing' }]
    const mapped = await callMcpTool('search_ads', {
      query: 'filters',
      category: 24,
      filters: { Марка: 'Volkswagen', Model: 'Passat' },
    })
    expect(mapped.isError).toBe(false)
    expect(String(mapped.payload.applied)).toContain('f31=84')
    expect(String(mapped.payload.applied)).toContain('f32=10')
    const missingParent = await callMcpTool('search_ads', {
      query: 'filters',
      category: 24,
      filters: { Model: 'Passat' },
    })
    expect(missingParent.isError).toBe(true)
    expect(missingParent.payload.code).toBe('FILTER_DEPENDS_ON_PARENT')
  })

  test('sets top-level truncated when research lookups shrink optional details', async () => {
    detailFixture.specs = Array.from({ length: 10 }, (_, index) => ({
      title: `Fact ${index}`,
      value: 'x'.repeat(100),
    }))
    const ads = await callMcpTool('get_ads', { ids: [42, 99] })
    expect(ads.isError).toBe(false)
    expect(ads.payload.truncated).toBe(true)
    expect(payloadItemIds(ads.payload)).toEqual([42, 99])
    for (const item of ads.payload.items as Array<Record<string, unknown>>) {
      expect(typeof item.id).toBe('number')
      if (item.status === 'ok') {
        expect(typeof item.title).toBe('string')
        expect(typeof item.price).toBe('string')
        expect(typeof item.url).toBe('string')
      } else {
        expect(item.status).toBe('not_found')
      }
    }
    const comparison = await callMcpTool('compare_listings', { ids: [42, 99] })
    expect(comparison.isError).toBe(false)
    expect(comparison.payload.truncated).toBe(true)
    expect(payloadItemIds(comparison.payload)).toEqual([42, 99])
    expect(Array.isArray(comparison.payload.differences)).toBe(true)
    expect(Array.isArray(comparison.payload.shared_facts)).toBe(true)
    expect(Array.isArray(comparison.payload.price_deltas)).toBe(true)
    expect(typeof comparison.payload.url).toBe('string')

    clearMemoryCache()
    detailFixture.specs = [
      { title: 'Марка', value: 'Volkswagen' },
      { title: 'Модел', value: 'Passat' },
    ]
    searchRows = [43, 44, 45, 46].map((id) => ({ id, title: `Comparable ${id}` }))
    const price = await callMcpTool('get_price_context', { id: 42 })
    expect(price.isError).toBe(false)
    expect(price.text.length).toBeLessThanOrEqual(1500)
    const context = price.payload.context as Record<string, unknown>
    expect(context).toMatchObject({
      sample_size: 4,
      min: 8500,
      median: 8500,
      max: 8500,
      typical_low: 8500,
      typical_high: 8500,
      reliability: 'ok',
      basis: 'cohort',
    })
    const comparable = context.comparable as Record<string, unknown>
    expect(comparable.level).toBe('model')
    expect(Array.isArray(comparable.criteria)).toBe(true)

    clearMemoryCache()
    detailPrice = '100000'
    const suspicious = await callMcpTool('get_price_context', { id: 42 })
    expect(suspicious.isError).toBe(false)
    const suspiciousContext = suspicious.payload.context as Record<string, unknown>
    expect(suspiciousContext.reliability).toBe('suspicious-high')
    expect(suspiciousContext.ad_price).toBe(100000)

    clearMemoryCache()
    detailFixture.specs = []
    const insufficient = await callMcpTool('get_price_context', { id: 42 })
    expect(insufficient.isError).toBe(false)
    expect(insufficient.payload).toEqual({ id: 42, context: null })
  })

  test('get_ads, compare_listings, list_cities and get_price_context stay compact and redacted', async () => {
    const ads = await callMcpTool('get_ads', { ids: [42, 99, 42] })
    expect(ads.isError).toBe(false)
    const lookup = ads.payload.items as Array<Record<string, unknown>>
    expect(lookup.map((item) => [item.id, item.status])).toEqual([
      [42, 'ok'],
      [99, 'not_found'],
    ])
    expect(lookup[0]?.url).toBe(`${SITE_URL}/mk/ad/42`)
    expect(String(lookup[0]?.title)).toContain('[contact removed]')
    expect(ads.text).not.toContain('070')
    expect(ads.text).not.toContain('seller@example.com')
    expect(ads.text).not.toContain('evil.example')
    expect(ads.text).not.toContain('private-seller')

    const compare = await callMcpTool('compare_listings', { ids: [42, 99] })
    expect(compare.isError).toBe(false)
    expect(compare.payload.url).toBe(`${SITE_URL}/mk/compare?ids=42,99`)
    const compared = compare.payload.items as Array<Record<string, unknown>>
    expect(compared.map((item) => item.status)).toEqual(['ok', 'not_found'])
    expect(compare.payload.price_deltas).toEqual([{ from_id: 42, to_id: 99, delta_eur: null }])
    expect(compare.text).not.toContain('070')
    expect(compare.text).not.toContain('seller@example.com')
    const badCompare = await callMcpTool('compare_listings', { ids: [42, 42] })
    expect(badCompare.isError).toBe(true)

    const cities = await callMcpTool('list_cities', { query: 'Skopje', offset: 0 })
    expect(cities.isError).toBe(false)
    expect(cities.payload).toMatchObject({ offset: 0, total: 1, returned: 1, next_offset: null })
    const cityItems = cities.payload.items as Array<Record<string, unknown>>
    expect(cityItems[0]?.id).toBe(1)
    expect(String(cityItems[0]?.name)).toContain('[contact removed]')
    expect(cities.text).not.toContain('070')

    detailFixture.specs = [
      { title: 'Марка', value: 'Volkswagen' },
      { title: 'Модел', value: 'Passat' },
    ]
    clearMemoryCache()
    searchRows = [43, 44, 45, 46].map((id) => ({ id, title: `Comparable ${id}` }))
    const price = await callMcpTool('get_price_context', { id: 42 })
    expect(price.isError).toBe(false)
    const context = price.payload.context as Record<string, unknown>
    expect(context).toMatchObject({
      sample_size: 4,
      min: 8500,
      median: 8500,
      max: 8500,
      typical_low: 8500,
      typical_high: 8500,
      ad_price: 8500,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
    })
    const comparable = context.comparable as Record<string, unknown>
    expect(String(comparable.category)).toContain('[contact removed]')
    expect(comparable).toMatchObject({
      level: 'model',
      filters: { f31: '84', f32: '10' },
    })
    expect(price.text).not.toContain('seller@example.com')
  })
})

function galleryImageUrls(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `https://reklama5.mk/photos/big/gallery-${index + 1}.jpg`,
  )
}

function imageBlocks(content: McpContentBlock[]): McpContentBlock[] {
  return content.filter((block) => block.type === 'image')
}

describe('MCP ad image gallery and detail budgets', () => {
  test('exposes image_count and gallery_available on get_ad and image_count on search/similar', async () => {
    const carImages = [1, 2, 3].map((index) => `https://reklama5.mk/photos/big/car42-${index}.jpg`)
    detailFixture = { ...defaultDetailFixture(), images: carImages }
    searchRows = [
      { id: 42, title: 'Source listing', images: carImages },
      { id: 43, title: 'Golf listing', images: carImages.slice(0, 2) },
      { id: 44, title: 'Audi listing', images: [], mainImage: '' },
    ]

    const ad = await callMcpTool('get_ad', { id: 42 })
    expect(ad.isError).toBe(false)
    expect(ad.payload.image_count).toBe(3)
    expect(ad.payload.gallery_available).toBe(true)
    expect(ad.payload.image).toBe(carImages[0])

    const search = await callMcpTool('search_ads', { query: 'gallery' })
    expect(search.isError).toBe(false)
    const searchItems = search.payload.items as Array<Record<string, unknown>>
    expect(searchItems.map((item) => [Number(item.id), item.image_count])).toEqual([
      [42, 3],
      [43, 2],
      [44, 0],
    ])

    const similar = await callMcpTool('similar_ads', { id: 42, limit: 6 })
    expect(similar.isError).toBe(false)
    const similarItems = similar.payload.items as Array<Record<string, unknown>>
    expect(similarItems.map((item) => [Number(item.id), item.image_count])).toEqual([
      [43, 2],
      [44, 0],
    ])

    clearMemoryCache()
    detailFixture = { ...defaultDetailFixture(), title: 'No photos', image: '', images: [] }
    const empty = await callMcpTool('get_ad', { id: 42 })
    expect(empty.isError).toBe(false)
    expect(empty.payload.image_count).toBe(0)
    expect(empty.payload.gallery_available).toBe(false)
    expect('image' in empty.payload).toBe(false)
  })

  test('skips unusable cover URLs without renumbering the gallery', async () => {
    const url = 'https://reklama5.mk/photos/big/car.jpg'
    detailFixture.images = ['https://reklama5.mk/unrelated/file.jpg', url]
    const ad = await callMcpTool('get_ad', { id: 42 })
    expect(ad.payload).toMatchObject({ image: url, image_count: 2, gallery_available: true })
    const page = await callMcpTool('get_ad_images', { id: 42, mode: 'urls' })
    expect(page.payload).toMatchObject({ images: [{ index: 2, url }], failed_indices: [1] })
  })

  test('pages get_ad_images numbers by mode and returns matching ordered image blocks', async () => {
    const images = galleryImageUrls(15)
    detailFixture = { ...defaultDetailFixture(), images }
    imageHandler = () => binaryResponse([0xff, 0xd8, 0xff, 0xe0, 0x01], 'image/jpeg')

    const preview = await callMcpTool('get_ad_images', { id: 42 })
    expect(preview.isError).toBe(false)
    expect(preview.payload).toEqual({
      id: 42,
      mode: 'preview',
      total_images: 15,
      images: images.slice(0, 6).map((url, index) => ({ index: index + 1, url })),
      failed_indices: [],
      next_start: 7,
    })
    expect(preview.content).toHaveLength(7)
    expect(preview.content[0]?.type).toBe('text')
    expect(imageBlocks(preview.content)).toHaveLength(6)
    expect(imageRequests).toHaveLength(6)
    expect(imageRequests.every((url) => url.includes('/photos/medium/'))).toBe(true)
    const lastPage = await callMcpTool('get_ad_images', { id: 42, start: 13 })
    expect(lastPage.isError).toBe(false)
    expect(lastPage.payload.images).toEqual(
      images.slice(12).map((url, index) => ({ index: index + 13, url })),
    )
    expect(lastPage.payload.next_start).toBeNull()
    expect(imageBlocks(lastPage.content)).toHaveLength(3)

    imageRequests = []
    const urls = await callMcpTool('get_ad_images', { id: 42, mode: 'urls' })
    expect(urls.isError).toBe(false)
    expect(urls.payload).toEqual({
      id: 42,
      mode: 'urls',
      total_images: 15,
      images: images.slice(0, 12).map((url, index) => ({ index: index + 1, url })),
      failed_indices: [],
      next_start: 13,
    })
    expect(urls.content).toHaveLength(1)
    expect(imageRequests).toEqual([])
  })

  test('preserves image order and bytes across partial failures and targeted detail requests', async () => {
    const images = galleryImageUrls(3)
    detailFixture = { ...defaultDetailFixture(), images }
    const jpeg = [0xff, 0xd8, 0xff, 0xe0, 1]
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]
    imageHandler = (url) => {
      if (url === images[0]) return binaryResponse(jpeg)
      if (url === images[2]) return binaryResponse(png, 'image/png')
      return new Response('missing', { status: 404 })
    }
    const result = await callMcpTool('get_ad_images', {
      id: 42,
      mode: 'detail',
      indices: [3, 2, 1],
    })
    expect(result.payload.images).toEqual([
      { index: 3, url: images[2] },
      { index: 1, url: images[0] },
    ])
    expect(result.payload.failed_indices).toEqual([2])
    expect(result.payload.next_start).toBeNull()
    expect(imageBlocks(result.content)).toEqual([
      { type: 'image', mimeType: 'image/png', data: Buffer.from(png).toString('base64') },
      { type: 'image', mimeType: 'image/jpeg', data: Buffer.from(jpeg).toString('base64') },
    ])
  })

  test('rejects invalid gallery arguments before fetching images', async () => {
    detailFixture = { ...defaultDetailFixture(), images: galleryImageUrls(4) }
    const invalidCases: Array<Record<string, unknown>> = [
      {},
      { id: 42, mode: 'full' },
      { id: 42, start: 0 },
      { id: 42, limit: 7 },
      { id: 42, mode: 'detail', limit: 4 },
      { id: 42, indices: [1, 1] },
      { id: 42, indices: [5] },
      { id: 42, indices: [1], start: 1 },
      { id: 42, indices: [1], limit: 1 },
      { id: 42, extra: true },
      { id: 42, mode: null },
    ]
    for (const args of invalidCases) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- sequential assertions keep failure attribution clear
      const result = await callMcpTool('get_ad_images', args)
      expect(result.isError).toBe(true)
      expect(result.payload.code).toBe('INVALID_ARGUMENTS')
    }
    expect(imageRequests).toEqual([])
    const missing = await callMcpTool('get_ad_images', { id: 999 })
    expect(missing.isError).toBe(true)
    expect(missing.payload.code).toBe('NOT_FOUND')
    expect(imageRequests).toEqual([])
  })

  test('uses a dedicated fail-closed images scope on AGENT_RATE_LIMITER', async () => {
    detailFixture = { ...defaultDetailFixture(), images: galleryImageUrls(2) }
    const keys: string[] = []
    const blockedEnv: McpEnv = {
      AGENT_RATE_LIMITER: {
        limit: async ({ key }) => {
          keys.push(key)
          return { success: false }
        },
      },
    }
    const blocked = await callMcpTool(
      'get_ad_images',
      { id: 42 },
      { env: blockedEnv, headers: { 'cf-connecting-ip': '203.0.113.7' } },
    )
    expect(blocked.isError).toBe(true)
    expect(blocked.payload).toMatchObject({ code: 'RATE_LIMITED', retryable: true })
    expect(keys).toEqual(['agent:images:203.0.113.7'])
    expect(imageRequests).toEqual([])

    const failingEnv: McpEnv = {
      AGENT_RATE_LIMITER: {
        limit: async () => {
          throw new Error('limiter unavailable')
        },
      },
    }
    const failed = await callMcpTool(
      'get_ad_images',
      { id: 42, mode: 'urls', indices: [1] },
      { env: failingEnv, headers: { 'cf-connecting-ip': '203.0.113.8' } },
    )
    expect(failed.isError).toBe(true)
    expect(failed.payload).toMatchObject({ code: 'RATE_LIMITED', retryable: true })
  })

  test('bounds get_ad_images metadata to 3000 characters and url-only output carries no blocks', async () => {
    const longImages = Array.from(
      { length: 12 },
      (_, index) =>
        `https://reklama5.mk/photos/big/${String(index + 1).padStart(2, '0')}-${'p'.repeat(150)}.jpg`,
    )
    detailFixture = { ...defaultDetailFixture(), images: longImages }
    const urls = await callMcpTool('get_ad_images', { id: 42, mode: 'urls' })
    expect(urls.isError).toBe(false)
    expect((urls.payload.images as Array<Record<string, unknown>>).length).toBe(12)
    expect(urls.content).toHaveLength(1)
    expect(urls.text.length).toBeGreaterThan(1500)
    expect(urls.text.length).toBeLessThanOrEqual(3000)
    expect(imageRequests).toEqual([])
  })

  test('caps aggregate base64 image payloads at 4 MiB and marks dropped indices', async () => {
    const images = galleryImageUrls(2)
    detailFixture = { ...defaultDetailFixture(), images }
    const largeBytes = new Uint8Array(1_600_000)
    largeBytes.set([0xff, 0xd8, 0xff, 0xe0])
    imageHandler = () => binaryResponse(largeBytes, 'image/jpeg')
    const result = await callMcpTool('get_ad_images', { id: 42, mode: 'detail', indices: [1, 2] })
    expect(result.isError).toBe(false)
    expect(result.payload.images).toEqual([{ index: 1, url: images[0] }])
    expect(result.payload.failed_indices).toEqual([2])
    expect(result.payload.next_start).toBeNull()
    const blocks = imageBlocks(result.content)
    expect(blocks).toHaveLength(1)
    const [block] = blocks
    if (!block) throw new Error('expected one image block')
    expect(Buffer.from(block.data ?? '', 'base64').byteLength).toBe(1_600_000)
    expect((block.data ?? '').length).toBeLessThanOrEqual(4 * 1024 * 1024)
  })

  test('raises search_ads budget to 3000 for detail expanded while compact stays 1500', async () => {
    searchRows = Array.from({ length: 8 }, (_, index) => ({
      id: 200 + index,
      title: `Long listing title ${'detail budget '.repeat(10)}${index}`,
    }))
    const compact = await callMcpTool('search_ads', { query: 'budget' })
    expect(compact.isError).toBe(false)
    const compactIds = payloadItemIds(compact.payload)
    expect(compactIds.length).toBeGreaterThan(0)
    expect(compactIds.length).toBeLessThan(8)
    expect(compact.text.length).toBeLessThanOrEqual(1500)
    expect(compact.payload.truncated).toBe(true)

    const exactCompact = await callMcpTool('search_ads', { query: 'budget', detail: 'compact' })
    expect(exactCompact.isError).toBe(false)
    expect(exactCompact.text).toBe(compact.text)

    const expanded = await callMcpTool('search_ads', { query: 'budget', detail: 'expanded' })
    expect(expanded.isError).toBe(false)
    const expandedIds = payloadItemIds(expanded.payload)
    expect(expandedIds.length).toBeGreaterThan(compactIds.length)
    expect(expandedIds.length).toBeLessThanOrEqual(8)
    expect(expandedIds.slice(0, compactIds.length)).toEqual(compactIds)
    expect(expanded.text.length).toBeGreaterThan(1500)
    expect(expanded.text.length).toBeLessThanOrEqual(3000)
  })

  test('get_ad detail expanded raises specs, excerpt and budget up to 6000', async () => {
    const longDescription = 'Clean car with full service history. '.repeat(15).trim()
    detailFixture = {
      ...defaultDetailFixture(),
      title: 'Passat',
      location: 'Skopje',
      category: 'Cars',
      description: longDescription,
      sellerName: 'Seller',
      specs: Array.from({ length: 18 }, (_, index) => ({
        title: `Spec ${index} ${'L'.repeat(60)}`.slice(0, 50),
        value: `Value ${index} ${'V'.repeat(80)}`.slice(0, 60),
      })),
    }
    const compact = await callMcpTool('get_ad', { id: 42 })
    expect(compact.isError).toBe(false)
    expect(compact.text.length).toBeLessThanOrEqual(1500)
    expect(compact.payload.truncated).toBe(true)
    expect((compact.payload.specs as unknown[]).length).toBeLessThan(12)
    expect(String(compact.payload.description_excerpt).length).toBeLessThanOrEqual(300)

    const expanded = await callMcpTool('get_ad', { id: 42, detail: 'expanded' })
    expect(expanded.isError).toBe(false)
    expect(expanded.text.length).toBeGreaterThan(1500)
    expect(expanded.text.length).toBeLessThanOrEqual(6000)
    expect(expanded.payload.truncated).toBe(false)
    expect((expanded.payload.specs as unknown[]).length).toBe(18)
    expect(String(expanded.payload.description_excerpt)).toBe(longDescription)
  })

  test('get_ads and compare_listings allow larger evidence budgets with detail expanded', async () => {
    detailFixture = {
      ...defaultDetailFixture(),
      title: 'Passat',
      location: 'Skopje',
      category: 'Cars',
      description: 'Clean',
      sellerName: 'Seller',
      specs: Array.from({ length: 10 }, (_, index) => ({
        title: `Fact ${index} ${'L'.repeat(60)}`.slice(0, 48),
        value: `Value ${index} ${'V'.repeat(120)}`.slice(0, 100),
      })),
    }
    const compactAds = await callMcpTool('get_ads', { ids: [42, 99] })
    expect(compactAds.isError).toBe(false)
    expect(compactAds.text.length).toBeLessThanOrEqual(1500)
    expect(compactAds.payload.truncated).toBe(true)
    const compactItems = compactAds.payload.items as Array<Record<string, unknown>>
    const firstCompactItem = compactItems[0]
    const compactFacts =
      firstCompactItem && Array.isArray(firstCompactItem.facts) ? firstCompactItem.facts.length : 0
    expect(compactFacts).toBeLessThan(10)

    const expandedAds = await callMcpTool('get_ads', { ids: [42, 99], detail: 'expanded' })
    expect(expandedAds.isError).toBe(false)
    expect(expandedAds.text.length).toBeGreaterThan(1500)
    expect(expandedAds.text.length).toBeLessThanOrEqual(6000)
    expect(expandedAds.payload.truncated).not.toBe(true)
    const expandedItems = expandedAds.payload.items as Array<Record<string, unknown>>
    const firstExpandedItem = expandedItems[0]
    if (!firstExpandedItem || !Array.isArray(firstExpandedItem.facts)) {
      throw new Error('expected expanded facts')
    }
    expect(firstExpandedItem.facts.length).toBe(10)
    expect(expandedItems[1]?.status).toBe('not_found')

    const compactCompare = await callMcpTool('compare_listings', { ids: [42, 99] })
    expect(compactCompare.isError).toBe(false)
    expect(compactCompare.text.length).toBeLessThanOrEqual(1500)
    expect(compactCompare.payload.truncated).toBe(true)

    const expandedCompare = await callMcpTool('compare_listings', {
      ids: [42, 99],
      detail: 'expanded',
    })
    expect(expandedCompare.isError).toBe(false)
    expect(expandedCompare.text.length).toBeGreaterThan(1500)
    expect(expandedCompare.text.length).toBeLessThanOrEqual(6000)
    expect(expandedCompare.payload.truncated).not.toBe(true)
    expect((expandedCompare.payload.differences as unknown[]).length).toBe(10)
  })

  test('rejects unknown detail values on budgeted tools', async () => {
    detailFixture = { ...defaultDetailFixture() }
    const result = await callMcpTool('get_ad', { id: 42, detail: 'full' })
    expect(result.payload.code).toBe('INVALID_ARGUMENTS')
  })
})
