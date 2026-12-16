import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { FilterControl, FilterSchema } from '#/lib/filters'
import { SITE_URL } from '#/lib/seo'
import { buildMcpFilterControls, buildMcpFilterOptions, handleMcpPost } from '#/server/api/mcp'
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
}

interface SearchRowFixture {
  id: number
  title: string
}

let detailFixture: DetailFixture
let searchRows: SearchRowFixture[]

function defaultDetailFixture(): DetailFixture {
  return {
    title: 'Passat 070 123 456 seller@example.com https://evil.example/title',
    location: 'Skopje 070 123 456 https://evil.example/location',
    category: CATEGORY_TITLE,
    description: 'Call 070 123 456 or seller@example.com. See https://evil.example/description.',
    specs: [
      { title: 'Contact 070 123 456', value: 'seller@example.com' },
      { title: 'Website www.evil.example', value: 'https://evil.example/spec' },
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
      if (url.includes('/apiWeb/GetAdById/')) {
        return jsonResponse({
          status: true,
          values: [
            {
              adId: 42,
              createdDate: '2026-12-15T10:00:00',
              title: detailFixture.title,
              price: '8500',
              currencyType: '€',
              cityId: 1,
              fullCityText: detailFixture.location,
              fullCategoryName: detailFixture.category,
              description: detailFixture.description,
              mainImage: detailFixture.image,
              largeImageList: [detailFixture.image],
              smallImageList: [detailFixture.image],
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
        return jsonResponse({
          status: true,
          totalAds: searchRows.length,
          totalPages: 1,
          values: searchRows.map((row) => ({
            id: row.id,
            title: row.title,
            price: '8500',
            currency: '€',
            mainImage: 'https://reklama5.mk/photos/big/car.jpg',
            images: [],
            date: '15.12.2026',
            createdDate: '2026-12-15T10:00:00',
            categoryId: 24,
            cityId: 1,
            subTitle: '2015 • 190.000 km',
          })),
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' }, 404)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
}

interface RpcResponse {
  result?: {
    content?: Array<{ type: string; text: string }>
    isError?: boolean
  }
  error?: { code: number; message: string }
}

async function callMcpTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; payload: Record<string, unknown>; isError: boolean }> {
  const response = await handleMcpPost(
    new Request('https://reklama55.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    }),
  )
  expect(response.status).toBe(200)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads MCP JSON-RPC response body
  const body = (await response.json()) as RpcResponse
  const text = body.result?.content?.[0]?.text ?? ''
  expect(text.length).toBeLessThanOrEqual(1500)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads JSON text produced by the MCP tool
  const payload = JSON.parse(text) as Record<string, unknown>
  return { text, payload, isError: body.result?.isError === true }
}

beforeEach(() => {
  clearMemoryCache()
  detailFixture = defaultDetailFixture()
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
    expect(specs.length).toBe(2)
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
