import { afterEach, describe, expect, test } from 'bun:test'

import type { AdDetail } from '#/lib/domain'
import type { FilterControl, FilterSchema } from '#/lib/filters'
import { SITE_URL } from '#/lib/seo'
import { apiApp, toPublicAdDetail } from '#/server/api/app'
import {
  boundedToolResult,
  buildMcpFilterControls,
  buildMcpFilterOptions,
  negotiateProtocolVersion,
} from '#/server/api/mcp'
import { MCP_OPT_IN_TOOL_NAMES, MCP_TOOL_NAMES } from '#/server/api/meta'
import { buildRobotsTxt } from '#/server/api/robots'
import { buildSitemapXml } from '#/server/api/sitemap'
import { clearMemoryCache } from '#/server/cache.server'

const originalFetch = globalThis.fetch

function stubOfflineFetch(): void {
  const offline = Object.assign(() => Promise.reject(new Error('offline test')), {
    preconnect: () => undefined,
  })
  globalThis.fetch = offline
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

async function readJson<T>(response: Response): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads known fixture shapes from the app under test
  return (await response.json()) as T
}

interface RpcResponse {
  jsonrpc: string
  id: unknown
  result?: {
    protocolVersion?: string
    resultType?: string
    supportedVersions?: string[]
    capabilities?: { tools?: Record<string, unknown> }
    serverInfo?: { name?: string; version?: string }
    _meta?: Record<string, { name?: string; version?: string }>
    instructions?: string
    ttlMs?: number
    cacheScope?: string
    tools?: Array<{
      name: string
      description: string
      inputSchema: Record<string, unknown>
      outputSchema?: Record<string, unknown>
      annotations?: Record<string, unknown>
    }>
    content?: Array<{ type: string; text: string }>
    structuredContent?: Record<string, unknown>
    isError?: boolean
  }
  error?: { code: number; message: string; data?: unknown }
}

function postMcp(
  body: unknown,
  headers: Record<string, string> = {},
  env?: Env,
): Promise<Response> {
  return Promise.resolve(
    apiApp.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      },
      env,
    ),
  )
}

function fakeEnv(overrides: Record<string, unknown> = {}): Env {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial test env only sets the flag under test
  return overrides as unknown as Env
}

/** happy-dom's Request strips forbidden Origin headers; re-apply them after construction. */
function makeMcpRequest(
  url: string,
  init: { headers?: Record<string, string>; body?: string } = {},
): Request {
  const request = new Request(url, {
    method: 'POST',
    ...(init.body !== undefined ? { body: init.body } : {}),
  })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return request
}

describe('API discovery endpoints', () => {
  test('GET /api/v1/meta returns service metadata', async () => {
    const response = await apiApp.request('/api/v1/meta')
    expect(response.status).toBe(200)
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const body = await readJson<Record<string, unknown>>(response)
    expect(body.name).toBe('reklama55')
    expect(body.version).toBe('1.0.0')
    expect(body.siteUrl).toBe(SITE_URL)
    expect(body.openapi).toBe('/api/openapi.json')
    expect(body.mcp).toBe('/mcp')
    expect(body.llms).toBe('/llms.txt')
    expect(Array.isArray(body.endpoints)).toBe(true)
    expect(typeof body.disclaimer).toBe('string')
    expect(body.disclaimer).toContain('not affiliated with, sponsored by, or endorsed by Reklama5')
    expect(body.disclaimer).toContain(
      'no ads, subscriptions, fees, paid placements, sale of data, or plans to monetize',
    )
    expect(body.disclaimer).toContain('does not sell promotion')
    expect(body.disclaimer).toContain('trademarks belong to Reklama5')
    expect(body.disclaimer).toContain('MIT licensed')
  })

  test('OpenAPI document is served at both paths', async () => {
    const responses = await Promise.all(
      ['/openapi.json', '/api/openapi.json'].map((path) => Promise.resolve(apiApp.request(path))),
    )
    const bodies = await Promise.all(
      responses.map((response) => readJson<Record<string, unknown>>(response)),
    )
    for (const [index, response] of responses.entries()) {
      expect(response.status).toBe(200)
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
      const body = bodies[index]
      expect(body?.openapi).toBe('3.1.0')
      const info = body?.info
      if (
        typeof info !== 'object' ||
        info === null ||
        !('description' in info) ||
        typeof info.description !== 'string'
      ) {
        throw new Error('OpenAPI info.description missing')
      }
      expect(info.description).toContain(
        'not affiliated with, sponsored by, or endorsed by Reklama5',
      )
      expect(info.description).toContain(
        'No ads, subscriptions, fees, paid placements, sale of data, or plans to monetize',
      )
      expect(info.description).toContain('does not sell promotion')
      expect(info.description).toContain('trademarks belong to Reklama5')
      expect(info.description).toContain('original reklama55 code is MIT licensed')
      const paths = body?.paths as Record<string, unknown>
      for (const expected of [
        '/api/v1/meta',
        '/api/v1/taxonomy/categories',
        '/api/v1/taxonomy/cities',
        '/api/v1/search',
        '/api/v1/filters',
        '/api/v1/ads/{id}',
        '/api/v1/ads/{id}/similar',
        '/api/v1/ads/{id}/price-context',
        '/api/v1/row-enrichments',
      ]) {
        expect(Object.hasOwn(paths, expected)).toBe(true)
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test reads known OpenAPI component shapes from the app under test
      const schemas = body?.components as
        | {
            schemas?: Record<string, { required?: string[]; properties?: Record<string, unknown> }>
          }
        | undefined
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'PriceContext')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'PriceContextResponse')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'ComparableFields')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'PricePosition')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'PriceReliability')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'PriceContextBasis')).toBe(true)
      expect(Object.hasOwn(schemas?.schemas ?? {}, 'ComparableCriterion')).toBe(true)
      expect(schemas?.schemas?.PriceContext?.required).toEqual([
        'categoryId',
        'comparable',
        'sampleSize',
        'min',
        'median',
        'max',
        'typicalLow',
        'typicalHigh',
        'currency',
        'adPrice',
        'position',
        'reliability',
        'basis',
      ])
    }
  })

  test('GET /api/v1/meta lists the price-context endpoint', async () => {
    const response = await apiApp.request('/api/v1/meta')
    const body = await readJson<{
      endpoints: Array<{ method: string; path: string; description: string }>
      mcpTools: string[]
      mcpProtocolVersions: string[]
    }>(response)
    const endpoint = body.endpoints.find((item) => item.path === '/api/v1/ads/{id}/price-context')
    expect(endpoint?.method).toBe('GET')
    expect((endpoint?.description ?? '').length).toBeGreaterThan(0)
    expect(body.mcpTools).not.toContain('ask_reklama55')
    expect(body.mcpTools).toEqual([...MCP_TOOL_NAMES])
    expect(body.mcpTools).toHaveLength(10)
    expect(body.mcpProtocolVersions).toContain('2026-07-28')
    expect(body.mcpProtocolVersions).toContain('2025-03-26')
  })

  test('GET /api/v1/meta advertises ask_reklama55 only with the explicit opt-in', async () => {
    const response = await apiApp.request(
      '/api/v1/meta',
      undefined,
      fakeEnv({ MCP_ASK_ENABLED: 'true' }),
    )
    const body = await readJson<{ mcpTools: string[] }>(response)
    expect(body.mcpTools).toContain('ask_reklama55')
    expect(body.mcpTools).toEqual([...MCP_TOOL_NAMES, ...MCP_OPT_IN_TOOL_NAMES])
    expect(body.mcpTools).toHaveLength(11)
  })

  test('CORS preflight on public API paths', async () => {
    const response = await apiApp.request('/api/v1/meta', { method: 'OPTIONS' })
    expect(response.status).toBe(204)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('GET')

    const mcpPreflight = await apiApp.request('/mcp', { method: 'OPTIONS' })
    expect(mcpPreflight.status).toBe(405)
    expect(mcpPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  test('GET /llms.txt describes pages, API, default MCP tools and attribution', async () => {
    const response = await apiApp.request('/llms.txt')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/plain')
    const text = await response.text()
    expect(text).toContain('# reklama55')
    expect(text).toContain(`Base URL: ${SITE_URL}\n`)
    expect(text).not.toContain(`Base URL: ${SITE_URL}/api/v1`)
    expect(text).toContain('/api/v1')
    expect(text).toContain('/mcp')
    expect(text).toContain('/openapi.json')
    expect(text).toContain('/mk/notice')
    expect(text).toContain('/en/notice')
    expect(text).toContain('/mk/c/vozila')
    expect(text).toContain('/mk/prices')
    expect(text).toContain('Category hubs')
    expect(text).toContain('/mk/browse/skopje-stanovi')
    expect(text).toContain('/en/prices/toyota-corolla')
    expect(text).toContain('asking prices')
    expect(text).toContain(
      'MCP public tools: `search_ads`, `get_ad`, `get_ad_images`, `get_ads`, `compare_listings`, `get_filter_options`, `list_categories`, `list_cities`, `get_price_context`, `similar_ads`',
    )
    expect(text).not.toContain('ask_reklama55')
    expect(text).toContain('MCP_ASK_ENABLED=true')
    expect(text).toContain('not affiliated with, sponsored by, or endorsed by Reklama5')
    expect(text).toContain('does not sell promotion')
    expect(text).toContain('MIT licensed')
    expect(text).not.toContain('UPSTREAM_PROXY_TOKEN')
  })

  test('GET /llms.txt reflects the MCP_ASK_ENABLED opt-in and advertises it only when enabled', async () => {
    const response = await apiApp.request(
      '/llms.txt',
      undefined,
      fakeEnv({ MCP_ASK_ENABLED: 'true' }),
    )
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('`ask_reklama55`')
    expect(text).toContain('MCP `ask_reklama55` is opt-in and enabled on this deployment')
    expect(text).not.toContain('Default MCP exposes the ten read-only tools listed above.')
  })

  test('GET /robots.txt disallows internals and uses the request origin for the sitemap', async () => {
    const response = await apiApp.request('https://live.example/robots.txt')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    const text = await response.text()
    expect(text).toContain('User-agent: *')
    expect(text).toContain('Allow: /')
    expect(text).toContain('Disallow: /api/')
    expect(text).toContain('Disallow: /mcp')
    expect(text).toContain('Disallow: /_serverFn/')
    expect(text).toContain('Sitemap: https://live.example/sitemap.xml')
    expect(text).not.toContain('reklama55.example')
    expect(buildRobotsTxt('https://live.example/')).toContain(
      'Sitemap: https://live.example/sitemap.xml',
    )
    expect(buildRobotsTxt()).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`)
    // Noindex pages and generated OG images stay crawlable.
    expect(text).not.toContain('Disallow: /saved')
    expect(text).not.toContain('Disallow: /account')
    expect(text).not.toContain('Disallow: /og')
  })

  test('GET /sitemap.xml is a sitemap index pointing at static pages and optional ads', async () => {
    stubOfflineFetch()
    const response = await apiApp.request('https://live.example/sitemap.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    const xml = await response.text()
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
    expect(xml).toContain('<loc>https://live.example/sitemap-pages.xml</loc>')
    expect(xml).not.toContain('/sitemap-ads.xml</loc>')
    expect(xml).not.toContain('reklama55.example')
    expect(xml).not.toContain('<lastmod>')
    for (const loc of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      expect(loc[1]?.startsWith('https://live.example/')).toBe(true)
    }
  })

  test('GET /sitemap-pages.xml is bounded valid static XML with locale alternates', async () => {
    stubOfflineFetch()
    const response = await apiApp.request('https://live.example/sitemap-pages.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600')
    const xml = await response.text()
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
    expect(xml).toContain('https://live.example/mk</loc>')
    expect(xml).toContain('https://live.example/en</loc>')
    expect(xml).toContain('https://live.example/mk/browse</loc>')
    expect(xml).toContain('https://live.example/en/browse/avtomobili</loc>')
    expect(xml).not.toContain('reklama55.example')
    for (const removedId of [24, 158, 159, 559, 581, 582, 63]) {
      expect(xml).not.toContain(`/search?cat=${removedId}</loc>`)
    }
    for (const loc of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      expect(loc[1]?.startsWith('https://live.example/')).toBe(true)
    }
    for (const href of xml.matchAll(/href="([^"]+)"/g)) {
      expect(href[1]?.startsWith('https://live.example/')).toBe(true)
    }
    expect(xml).toContain('hreflang="mk"')
    expect(xml).toContain('hreflang="en"')
    expect(xml).toContain('hreflang="x-default"')
    expect(xml).not.toContain('<lastmod>')
    expect(xml).not.toContain('https://live.example/mk/saved</loc>')
    expect(xml).not.toContain('https://live.example/mk/compare</loc>')
    expect(xml).not.toContain('https://live.example/mk/account</loc>')
    expect(xml).toContain('https://live.example/mk/agent</loc>')
    expect(xml).toContain('https://live.example/mk/prices</loc>')
    expect(xml).toContain('https://live.example/en/prices/bmw-118</loc>')
    const urlCount = xml.match(/<url>/g)?.length ?? 0
    expect(urlCount).toBeGreaterThan(30)
    // Bounded static set: pages + hubs + price guides + curated browse pages.
    expect(urlCount).toBeLessThan(350)
  })

  test('GET /sitemap-ads.xml is an empty bounded urlset without observations', async () => {
    stubOfflineFetch()
    const response = await apiApp.request('https://live.example/sitemap-ads.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    const xml = await response.text()
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
    expect(xml).not.toContain('<url>')
    expect(xml).not.toContain('<lastmod>')
  })

  test('sitemap stays static and canonicalizes query strings without upstream calls', async () => {
    let fetchCalls = 0
    const offline = Object.assign(
      () => {
        fetchCalls += 1
        return Promise.reject(new Error('sitemap must not fetch upstream'))
      },
      { preconnect: () => undefined },
    )
    globalThis.fetch = offline

    const pages = await apiApp.request('https://live.example/sitemap-pages.xml')
    expect(pages.status).toBe(200)
    const xml = await pages.text()
    expect(xml).not.toContain('/mk/account')
    expect(xml).not.toContain('/en/account')
    expect(xml).not.toContain('/search?cat=24</loc>')
    expect(fetchCalls).toBe(0)

    for (const path of ['/sitemap.xml', '/sitemap-pages.xml', '/sitemap-ads.xml']) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- three bounded redirect checks
      const redirect = await apiApp.request(`https://live.example${path}?utm=1`)
      expect(redirect.status).toBe(301)
      expect(redirect.headers.get('Location')).toBe(`https://live.example${path}`)
      expect(await redirect.text()).toBe('')
    }
    expect(fetchCalls).toBe(0)
  })

  test('sitemap builder uses only the explicit origin and ignores invalid origins', async () => {
    stubOfflineFetch()
    const xml = await buildSitemapXml('https://live.example/')
    expect(xml).toContain('https://live.example/mk</loc>')
    expect(xml).not.toContain('reklama55.example')
    for (const loc of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      expect(loc[1]?.startsWith('https://live.example/')).toBe(true)
    }
    const fallback = await buildSitemapXml('javascript:alert(1)')
    expect(fallback).toContain(`${SITE_URL}/mk</loc>`)
  })
})

describe('MCP endpoint', () => {
  test('initialize, ping and notification handling', async () => {
    const init = await postMcp({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test' } },
    })
    expect(init.status).toBe(200)
    expect(init.headers.get('Access-Control-Allow-Origin')).toBeNull()
    const initBody = await readJson<RpcResponse>(init)
    expect(initBody.jsonrpc).toBe('2.0')
    expect(initBody.id).toBe(1)
    expect(initBody.result?.protocolVersion).toBe('2025-03-26')
    expect(initBody.result?.capabilities?.tools?.listChanged).toBe(false)
    expect(initBody.result?.serverInfo?.name).toBe('reklama55')
    const baseInstructions = initBody.result?.instructions ?? ''
    expect(baseInstructions).toContain('not affiliated with, sponsored by, or endorsed by Reklama5')
    expect(baseInstructions).toContain('does not sell promotion')
    expect(baseInstructions).toContain('original reklama55 code is MIT licensed')
    expect(baseInstructions).not.toContain('ask_reklama55')

    const notification = await postMcp({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(notification.status).toBe(202)
    expect(await notification.text()).toBe('')

    const ping = await postMcp({ jsonrpc: '2.0', id: 'p1', method: 'ping' })
    const pingBody = await readJson<RpcResponse>(ping)
    expect(pingBody.result).toEqual({})
  })

  test('tools/list exposes read-only public tools only', async () => {
    const response = await postMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    const body = await readJson<RpcResponse>(response)
    const tools = body.result?.tools ?? []
    const names = tools.map((tool) => tool.name)
    expect(names).toEqual([
      'search_ads',
      'get_ad',
      'get_ad_images',
      'get_ads',
      'compare_listings',
      'get_filter_options',
      'list_categories',
      'list_cities',
      'get_price_context',
      'similar_ads',
    ])
    expect(names).not.toContain('ask_reklama55')
    expect(names).toEqual([...MCP_TOOL_NAMES])
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool.annotations?.untrustedContentHint).toBe(true)
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.outputSchema?.type).toBe('object')
    }
  })

  test('ask_reklama55 is hidden and uncallable by default, and enabled only by opt-in', async () => {
    const disabledCall = await postMcp({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: { name: 'ask_reklama55', arguments: { question: 'Find a car' } },
    })
    const disabledBody = await readJson<RpcResponse>(disabledCall)
    expect(disabledBody.error?.code).toBe(-32602)
    expect(disabledBody.result).toBeUndefined()

    for (const value of ['false', '0', 'yes', '']) {
      const list = await postMcp(
        { jsonrpc: '2.0', id: 22, method: 'tools/list' },
        {},
        fakeEnv({ MCP_ASK_ENABLED: value }),
      )
      const listed = (await readJson<RpcResponse>(list)).result?.tools?.map((tool) => tool.name)
      expect(listed).not.toContain('ask_reklama55')
    }

    const enabledList = await postMcp(
      { jsonrpc: '2.0', id: 23, method: 'tools/list' },
      {},
      fakeEnv({ MCP_ASK_ENABLED: 'true' }),
    )
    const enabledNames = ((await readJson<RpcResponse>(enabledList)).result?.tools ?? []).map(
      (tool) => tool.name,
    )
    expect(enabledNames).toContain('ask_reklama55')
    expect(enabledNames).toHaveLength(11)

    const enabledInit = await postMcp(
      {
        jsonrpc: '2.0',
        id: 230,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test' } },
      },
      {},
      fakeEnv({ MCP_ASK_ENABLED: 'true' }),
    )
    const enabledInstructions =
      (await readJson<RpcResponse>(enabledInit)).result?.instructions ?? ''
    expect(enabledInstructions).toContain('ask_reklama55 is opt-in and enabled on this deployment')
    expect(enabledInstructions).toContain('does not sell promotion')

    const enabledCall = await postMcp(
      {
        jsonrpc: '2.0',
        id: 24,
        method: 'tools/call',
        params: { name: 'ask_reklama55', arguments: { question: 'x' } },
      },
      {},
      fakeEnv({ MCP_ASK_ENABLED: 'true' }),
    )
    const enabledBody = await readJson<RpcResponse>(enabledCall)
    expect(enabledBody.result?.isError).toBe(true)
    const payload = JSON.parse(enabledBody.result?.content?.[0]?.text ?? '{}') as {
      code?: string
    }
    expect(payload.code).toBe('INVALID_INPUT')
  })

  test('MCP requires JSON content type and rejects cross-site browser requests', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 31, method: 'ping' })
    const requestMcp = (headers: Record<string, string>) =>
      Promise.resolve(
        apiApp.fetch(
          makeMcpRequest('https://reklama55.test/mcp', {
            headers: { 'Content-Type': 'application/json', ...headers },
            body,
          }),
        ),
      )

    const textPlain = await apiApp.request('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body,
    })
    expect(textPlain.status).toBe(415)
    expect((await readJson<RpcResponse>(textPlain)).error?.code).toBe(-32600)

    const missingType = await apiApp.request('/mcp', {
      method: 'POST',
      body,
    })
    expect(missingType.status).toBe(415)

    const withCharset = await apiApp.request('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
    })
    expect(withCharset.status).toBe(200)

    const crossOrigin = await requestMcp({ Origin: 'https://evil.example' })
    expect(crossOrigin.status).toBe(403)
    expect((await readJson<RpcResponse>(crossOrigin)).error?.code).toBe(-32600)

    for (const site of ['cross-site', 'same-site'] as const) {
      const rejected = await requestMcp({ 'Sec-Fetch-Site': site })
      expect(rejected.status).toBe(403)
    }

    const sameOrigin = await requestMcp({
      Origin: 'https://reklama55.test',
      'Sec-Fetch-Site': 'same-origin',
    })
    expect(sameOrigin.status).toBe(200)

    const nonBrowser = await apiApp.request('https://reklama55.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })
    expect(nonBrowser.status).toBe(200)
  })

  test('protocol errors and method handling', async () => {
    const unknownMethod = await postMcp({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
    expect(unknownMethod.status).toBe(200)
    const unknownBody = await readJson<RpcResponse>(unknownMethod)
    expect(unknownBody.error?.code).toBe(-32601)

    const invalidRequest = await postMcp({ id: 4, method: 'ping' })
    expect(invalidRequest.status).toBe(400)
    const invalidBody = await readJson<RpcResponse>(invalidRequest)
    expect(invalidBody.error?.code).toBe(-32600)

    const batch = await postMcp([{ jsonrpc: '2.0', id: 5, method: 'ping' }])
    expect(batch.status).toBe(400)
    expect((await readJson<RpcResponse>(batch)).error?.code).toBe(-32600)

    const badJson = await apiApp.request('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    })
    expect(badJson.status).toBe(400)
    expect((await readJson<RpcResponse>(badJson)).error?.code).toBe(-32700)

    const getResponse = await apiApp.request('/mcp')
    expect(getResponse.status).toBe(405)
    expect(getResponse.headers.get('Allow')).toBe('POST')
    expect(await readJson<{ error: string }>(getResponse)).toEqual({
      error: 'Use POST with JSON-RPC 2.0',
    })
  })

  test('tools/call rejects unknown tools and reports argument errors without network', async () => {
    const unknown = await postMcp({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'delete_ad', arguments: {} },
    })
    const unknownBody = await readJson<RpcResponse>(unknown)
    expect(unknownBody.error?.code).toBe(-32602)

    const badArgs = await postMcp({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'get_ad', arguments: { id: 'abc' } },
    })
    const badArgsBody = await readJson<RpcResponse>(badArgs)
    expect(badArgsBody.result?.isError).toBe(true)
    const payload = JSON.parse(badArgsBody.result?.content?.[0]?.text ?? '{}') as {
      code?: string
    }
    expect(payload.code).toBe('INVALID_ARGUMENTS')

    const noCategory = await postMcp({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'get_filter_options', arguments: {} },
    })
    const noCategoryBody = await readJson<RpcResponse>(noCategory)
    expect(noCategoryBody.result?.isError).toBe(true)
    const noCategoryPayload = JSON.parse(noCategoryBody.result?.content?.[0]?.text ?? '{}') as {
      code?: string
      error?: string
    }
    expect(noCategoryPayload.code).toBe('INVALID_ARGUMENTS')
    expect(noCategoryPayload.error).toContain('category')
  })

  test('negotiates the MCP protocol version', async () => {
    const unsupported = await postMcp({
      jsonrpc: '2.0',
      id: 'v1',
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test' } },
    })
    const unsupportedBody = await readJson<RpcResponse>(unsupported)
    expect(unsupportedBody.result?.protocolVersion).toBe('2025-11-25')
    expect(negotiateProtocolVersion({ protocolVersion: '2025-03-26' })).toBe('2025-03-26')
    expect(negotiateProtocolVersion({ protocolVersion: '2025-06-18' })).toBe('2025-06-18')
    expect(negotiateProtocolVersion({ protocolVersion: ' 2025-11-25 ' })).toBe('2025-11-25')
    expect(negotiateProtocolVersion({ protocolVersion: 'x'.repeat(64) })).toBe('2025-11-25')
    expect(negotiateProtocolVersion(undefined)).toBe('2025-11-25')
  })

  test('modern discovery, structured headers and protocol errors', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' }
    const discover = await postMcp(
      { jsonrpc: '2.0', id: 'discover', method: 'server/discover', params: { _meta: meta } },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'server/discover' },
    )
    expect(discover.status).toBe(200)
    const discoverResult = (await readJson<RpcResponse>(discover)).result
    expect(discoverResult?.resultType).toBe('complete')
    expect(discoverResult?.supportedVersions).toContain('2026-07-28')
    expect(discoverResult?.supportedVersions).toContain('2025-11-25')
    expect(discoverResult?.capabilities?.tools).toEqual({})
    expect(discoverResult?._meta?.['io.modelcontextprotocol/serverInfo']?.name).toBe('reklama55')
    expect(typeof discoverResult?.instructions).toBe('string')
    expect(discoverResult?.ttlMs).toBeGreaterThan(0)
    expect(discoverResult?.cacheScope).toBe('public')

    const modernTools = await postMcp(
      { jsonrpc: '2.0', id: 'tools', method: 'tools/list', params: { _meta: meta } },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/list' },
    )
    const modernToolsResult = (await readJson<RpcResponse>(modernTools)).result
    expect(modernToolsResult?.resultType).toBe('complete')
    expect(modernToolsResult?.tools?.length).toBe(10)
    expect(modernToolsResult?.ttlMs).toBeGreaterThan(0)
    expect(modernToolsResult?.cacheScope).toBe('public')

    const missingHeader = await postMcp(
      { jsonrpc: '2.0', id: 'missing', method: 'server/discover', params: { _meta: meta } },
      { 'MCP-Protocol-Version': '2026-07-28' },
    )
    expect(missingHeader.status).toBe(400)
    expect((await readJson<RpcResponse>(missingHeader)).error?.code).toBe(-32020)

    const headerMismatch = await postMcp(
      { jsonrpc: '2.0', id: 'mismatch', method: 'server/discover', params: { _meta: meta } },
      {
        'MCP-Protocol-Version': '2025-11-25',
        'Mcp-Method': 'server/discover',
      },
    )
    expect(headerMismatch.status).toBe(400)
    expect((await readJson<RpcResponse>(headerMismatch)).error?.code).toBe(-32020)

    const nameMismatch = await postMcp(
      {
        jsonrpc: '2.0',
        id: 'name',
        method: 'tools/call',
        params: { name: 'get_ad', arguments: { id: 1 }, _meta: meta },
      },
      {
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'search_ads',
      },
    )
    expect(nameMismatch.status).toBe(400)
    expect((await readJson<RpcResponse>(nameMismatch)).error?.code).toBe(-32020)

    const unsupported = await postMcp(
      {
        jsonrpc: '2.0',
        id: 'unsupported',
        method: 'server/discover',
        params: {
          _meta: { 'io.modelcontextprotocol/protocolVersion': '2024-11-05' },
        },
      },
      { 'MCP-Protocol-Version': '2024-11-05', 'Mcp-Method': 'server/discover' },
    )
    expect(unsupported.status).toBe(400)
    const unsupportedBody = await readJson<RpcResponse>(unsupported)
    expect(unsupportedBody.error?.code).toBe(-32022)
    expect(unsupportedBody.error?.data).toEqual({
      supported: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'],
      requested: '2024-11-05',
    })

    const modernUnknown = await postMcp(
      {
        jsonrpc: '2.0',
        id: 'unknown',
        method: 'resources/list',
        params: { _meta: meta },
      },
      { 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'resources/list' },
    )
    expect(modernUnknown.status).toBe(404)
    expect((await readJson<RpcResponse>(modernUnknown)).error?.code).toBe(-32601)
  })

  test('rejects MCP request bodies over 65,536 bytes', async () => {
    const response = await apiApp.request('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 9,
        method: 'ping',
        params: { pad: 'x'.repeat(65_536) },
      }),
    })
    expect(response.status).toBe(413)
    expect((await readJson<RpcResponse>(response)).error?.code).toBe(-32600)
  })

  test('search_ads schema exposes cursor continuation without page fields', async () => {
    const response = await postMcp({ jsonrpc: '2.0', id: 'search-schema', method: 'tools/list' })
    const body = await readJson<RpcResponse>(response)
    const tool = body.result?.tools?.find((item) => item.name === 'search_ads')
    expect(tool).toBeDefined()
    expect(tool?.description.length).toBeLessThanOrEqual(500)
    const inputProperties = tool?.inputSchema.properties as Record<string, { description?: string }>
    expect(Object.keys(inputProperties).toSorted()).toEqual([
      'category',
      'city',
      'cursor',
      'detail',
      'filters',
      'price_max',
      'price_min',
      'query',
      'sort',
    ])
    expect('page' in inputProperties).toBe(false)
    for (const property of Object.values(inputProperties)) {
      expect((property.description ?? '').length).toBeLessThanOrEqual(150)
    }
    const outputSchema = tool?.outputSchema as {
      properties?: Record<string, unknown>
      required?: string[]
    }
    const outputProperties = Object.keys(outputSchema.properties ?? {})
    expect(outputProperties).not.toContain('page')
    expect(outputProperties).not.toContain('page_size')
    expect(outputProperties).not.toContain('total_pages')
    expect(outputProperties).toContain('next_cursor')
    expect(outputSchema.required).not.toContain('page')
  })

  test('get_filter_options schema declares the paginated control inputs', async () => {
    const response = await postMcp({ jsonrpc: '2.0', id: 'schema', method: 'tools/list' })
    const body = await readJson<RpcResponse>(response)
    const tool = body.result?.tools?.find((item) => item.name === 'get_filter_options')
    expect(tool).toBeDefined()
    expect(tool?.description.length).toBeLessThanOrEqual(500)
    expect(tool?.inputSchema.required).toEqual(['category'])
    const properties = tool?.inputSchema.properties as Record<string, { description?: string }>
    expect(Object.keys(properties).toSorted()).toEqual([
      'category',
      'control',
      'option_query',
      'page',
      'parent_value',
    ])
    for (const property of Object.values(properties)) {
      expect((property.description ?? '').length).toBeLessThanOrEqual(150)
    }
  })
})

describe('REST price context', () => {
  test('returns structured typical range, criteria, reliability and basis', async () => {
    clearMemoryCache()
    const json = (payload: unknown): Response =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL) => {
        const rawUrl =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const url = new URL(rawUrl)
        if (url.pathname.endsWith('/GetCategories')) {
          return json({
            status: true,
            values: [
              { id: 24, parentId: null, title: 'Автомобили', rank: 1, hasChilds: false, level: 1 },
            ],
          })
        }
        if (url.pathname.endsWith('/GetCities')) {
          return json({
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
          return json({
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
                  { id: 1, propertyId: 31, title: 'BMW', value: '84', rank: 1, parentId: null },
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
                  { id: 2, propertyId: 32, title: '118', value: '321', rank: 1, parentId: 84 },
                ],
              },
            ],
          })
        }
        if (url.pathname.includes('/GetAdById/42')) {
          return json({
            status: true,
            values: [
              {
                adId: 42,
                createdDate: '2026-12-15T10:00:00',
                title: 'BMW 118',
                price: '5200',
                currencyType: '€',
                cityId: 1,
                fullCityText: 'Скопје',
                fullCategoryName: 'Автомобили',
                description: '',
                mainImage: 'https://reklama5.mk/photos/big/a.jpg',
                largeImageList: [],
                smallImageList: [],
                adProperties: [
                  { propertyId: 31, title: 'Марка', value: '84', valueDesc: 'BMW' },
                  { propertyId: 32, title: 'Модел', value: '321', valueDesc: '118' },
                ],
              },
            ],
            userDetails: [],
          })
        }
        if (url.pathname.endsWith('/Search')) {
          return json({
            status: true,
            totalAds: 4,
            totalPages: 1,
            values: [4000, 5000, 6000, 7000].map((price, index) => ({
              id: 43 + index,
              title: `Comparable ${43 + index}`,
              price: String(price),
              currency: '€',
              categoryId: 24,
              cityId: 1,
              createdDate: '2026-12-15T10:00:00',
            })),
          })
        }
        return json({ status: false, errorCode: 404, message: 'not found' })
      },
      { preconnect: () => undefined },
    ) as typeof fetch

    const response = await apiApp.request('/api/v1/ads/42/price-context')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=600')
    const body = await readJson<{
      ad_id: number
      context: {
        sampleSize: number
        min: number
        median: number
        max: number
        typicalLow: number
        typicalHigh: number
        currency: string
        adPrice: number
        position: string
        reliability: string
        basis: string
        comparable: {
          category: string
          brand?: string
          model?: string
          level: string
          criteria: Array<{ key: string; label: string; value: string }>
          filters: Record<string, string>
        }
      }
    }>(response)
    expect(body.ad_id).toBe(42)
    expect(body.context).toMatchObject({
      sampleSize: 4,
      min: 4000,
      median: 5500,
      max: 7000,
      typicalLow: 4750,
      typicalHigh: 6250,
      currency: 'EUR',
      adPrice: 5200,
      position: 'around',
      reliability: 'ok',
      basis: 'cohort',
    })
    expect(body.context.comparable).toMatchObject({
      category: 'Автомобили',
      brand: 'BMW',
      model: '118',
      level: 'model',
      filters: { f31: '84', f32: '321' },
    })
    expect(body.context.comparable.criteria.map((item) => item.key)).toEqual(['f31', 'f32'])
    clearMemoryCache()
  })
})

describe('REST validation and error mapping', () => {
  test('invalid requests return structured 400 errors', async () => {
    const filtersMissing = await apiApp.request('/api/v1/filters')
    expect(filtersMissing.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(filtersMissing)).error.code).toBe(
      'INVALID_CATEGORY',
    )

    const filtersBad = await apiApp.request('/api/v1/filters?catId=abc')
    expect(filtersBad.status).toBe(400)

    const adBad = await apiApp.request('/api/v1/ads/abc')
    expect(adBad.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(adBad)).error.code).toBe('INVALID_AD_ID')

    const adZero = await apiApp.request('/api/v1/ads/0')
    expect(adZero.status).toBe(400)

    const priceContextBad = await apiApp.request('/api/v1/ads/abc/price-context')
    expect(priceContextBad.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(priceContextBad)).error.code).toBe(
      'INVALID_AD_ID',
    )

    const priceContextZero = await apiApp.request('/api/v1/ads/0/price-context')
    expect(priceContextZero.status).toBe(400)

    const similarLimit = await apiApp.request('/api/v1/ads/123/similar?limit=13')
    expect(similarLimit.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(similarLimit)).error.code).toBe(
      'INVALID_LIMIT',
    )

    const badLevel = await apiApp.request('/api/v1/taxonomy/categories?level=9')
    expect(badLevel.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(badLevel)).error.code).toBe('INVALID_LEVEL')

    const badParent = await apiApp.request('/api/v1/taxonomy/categories?parentId=0')
    expect(badParent.status).toBe(400)

    const enrichMissing = await apiApp.request('/api/v1/row-enrichments')
    expect(enrichMissing.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(enrichMissing)).error.code).toBe(
      'INVALID_IDS',
    )

    const enrichBad = await apiApp.request('/api/v1/row-enrichments?ids=1,abc')
    expect(enrichBad.status).toBe(400)

    const enrichTooMany = await apiApp.request('/api/v1/row-enrichments?ids=1,2,3,4,5,6,7,8,9')
    expect(enrichTooMany.status).toBe(400)
    expect((await readJson<{ error: { code: string } }>(enrichTooMany)).error.code).toBe(
      'TOO_MANY_IDS',
    )
  })

  test('unknown /api paths return JSON 404', async () => {
    const response = await apiApp.request('/api/v1/unknown')
    expect(response.status).toBe(404)
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    const body = await readJson<{ error: { code: string; message: string; retryable: boolean } }>(
      response,
    )
    expect(body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'Route not found',
      retryable: false,
    })
  })

  test('upstream failures map to sanitized 503 responses', async () => {
    stubOfflineFetch()
    const response = await apiApp.request('/api/v1/search?q=bmw')
    expect(response.status).toBe(503)
    const body = await readJson<{
      error: { code: string; message: string; retryable: boolean }
    }>(response)
    expect(body.error.code).toBe('UPSTREAM_NETWORK')
    expect(body.error.message).toBe('Upstream unavailable')
    expect(body.error.retryable).toBe(true)
    expect(JSON.stringify(body)).not.toContain('reklama5.mk')
  })

  test('filter schema upstream failures return sanitized 503 instead of an empty schema', async () => {
    clearMemoryCache()
    stubOfflineFetch()
    const response = await apiApp.request('/api/v1/filters?catId=24')
    expect(response.status).toBe(503)
    const body = await readJson<{
      error: { code: string; message: string; retryable: boolean }
    }>(response)
    expect(body.error.code).toBe('UPSTREAM_NETWORK')
    expect(body.error.message).toBe('Upstream unavailable')
    expect(body.error.retryable).toBe(true)
    expect(JSON.stringify(body)).not.toContain('reklama5.mk')
  })
})

function sampleAdDetail(): AdDetail {
  return {
    id: 42,
    title: 'Test ad',
    price: { kind: 'fixed', amount: 100, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    description: 'desc',
    specs: [],
    latitude: null,
    longitude: null,
    locationText: null,
    categoryText: null,
    seller: {
      id: 7,
      name: 'Murat S',
      city: 'Скопје',
      municipality: 'Бутел',
      address: 'Private Street 1',
      description: 'private-bio-text',
      slogan: 'private-slogan',
      phone: '+389 70 000 000',
      email: 'seller@example.com',
      website: 'https://seller.example',
      facebook: 'https://www.facebook.com/private-seller',
      youtube: null,
      instagram: null,
      tiktok: null,
      isVerified: true,
      isPremium: false,
      isCompany: false,
      logoUrl: null,
      onViber: true,
      onWhatsapp: true,
      activeAdsCount: 2,
      latestAds: [
        {
          id: 100,
          title: 'Private other ad',
          price: { kind: 'fixed', amount: 10, currency: 'EUR', previousAmount: null },
          imageUrl: null,
          cityName: null,
          categoryName: null,
          dateLabel: null,
          isCompany: false,
        },
      ],
    },
    originalUrl: 'https://reklama5.mk/AdDetails?ad=42',
    videoUrl: null,
    adType: null,
  }
}

describe('public ad detail sanitization', () => {
  test('strips seller contact fields while keeping identity fields', () => {
    const ad = sampleAdDetail()
    const publicAd = toPublicAdDetail(ad)
    expect(publicAd.seller).toEqual({
      id: 7,
      name: 'Murat S',
      city: 'Скопје',
      municipality: 'Бутел',
      isVerified: true,
      isPremium: false,
      isCompany: false,
      logoUrl: null,
    })
    if (publicAd.seller) {
      expect('phone' in publicAd.seller).toBe(false)
      expect('email' in publicAd.seller).toBe(false)
      expect('website' in publicAd.seller).toBe(false)
      expect('address' in publicAd.seller).toBe(false)
      expect('description' in publicAd.seller).toBe(false)
      expect('slogan' in publicAd.seller).toBe(false)
      expect('facebook' in publicAd.seller).toBe(false)
      expect('latestAds' in publicAd.seller).toBe(false)
      expect('activeAdsCount' in publicAd.seller).toBe(false)
    }
    const serialized = JSON.stringify(publicAd)
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('seller@example.com')
    expect(serialized).not.toContain('seller.example')
    expect(serialized).not.toContain('private-bio-text')
    expect(serialized).not.toContain('private-slogan')
    expect(serialized).not.toContain('facebook.com/private-seller')
    expect(serialized).not.toContain('Private other ad')
    expect(ad.seller?.phone).toBe('+389 70 000 000')
  })

  test('handles a missing seller and documents PublicSeller without contact fields', async () => {
    const withoutSeller = sampleAdDetail()
    withoutSeller.seller = null
    expect(toPublicAdDetail(withoutSeller).seller).toBeNull()

    const response = await apiApp.request('/openapi.json')
    const body = await readJson<{
      components: {
        schemas: Record<string, { properties?: Record<string, unknown>; required?: string[] }>
      }
    }>(response)
    const publicSeller = body.components.schemas.PublicSeller
    expect(publicSeller).toBeDefined()
    const properties = Object.keys(publicSeller?.properties ?? {})
    for (const forbidden of [
      'phone',
      'email',
      'website',
      'address',
      'description',
      'slogan',
      'facebook',
      'latestAds',
      'activeAdsCount',
    ]) {
      expect(properties).not.toContain(forbidden)
      expect(publicSeller?.required ?? []).not.toContain(forbidden)
    }
    expect(body.components.schemas.Seller).toBeUndefined()
    expect(JSON.stringify(body.components.schemas.AdDetail)).toContain(
      '#/components/schemas/PublicSeller',
    )
  })
})

function sampleFilterSchema(): FilterSchema {
  return {
    categoryId: 24,
    controls: [
      {
        kind: 'select',
        key: 'f31',
        propertyId: 31,
        label: 'Марка',
        labelEn: 'Brand',
        multiple: false,
        options: [
          { value: '1', label: 'Volkswagen' },
          { value: '2', label: 'BMW' },
        ],
        display: 'chips',
        group: 'primary',
      },
      {
        kind: 'select',
        key: 'f32',
        propertyId: 32,
        label: 'Модел',
        labelEn: 'Model',
        multiple: false,
        options: [
          { value: '10', label: 'Passat', parentValue: '1' },
          { value: '11', label: 'Golf', parentValue: '1' },
          { value: '20', label: 'X5', parentValue: '2' },
        ],
        dependsOn: 'f31',
        display: 'chips',
        group: 'primary',
      },
      {
        kind: 'select',
        key: 'f33',
        propertyId: 33,
        label: 'Гориво',
        labelEn: 'Fuel',
        multiple: false,
        options: Array.from({ length: 12 }, (_, index) => ({
          value: String(index + 1),
          label: `Option ${index + 1}`,
        })),
        display: 'combobox',
        group: 'more',
      },
      {
        kind: 'range',
        fromKey: 'f34_from',
        toKey: 'f34_to',
        propertyId: 34,
        label: 'Година',
        labelEn: 'Year',
        presets: [
          { label: '2016', value: 2016 },
          { label: '2019', value: 2019 },
        ],
        group: 'more',
      },
    ],
  }
}

function parseToolText(result: {
  content?: Array<{ text: string }>
  isError?: boolean
}): Record<string, unknown> {
  const text = result.content?.[0]?.text ?? ''
  expect(text.length).toBeLessThanOrEqual(1500)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads JSON produced by the tool under test
  return JSON.parse(text) as Record<string, unknown>
}

describe('MCP get_filter_options helpers', () => {
  const category = { id: 24, title: 'Cars' }
  const schema = sampleFilterSchema()

  test('summary branch lists compact controls without options', () => {
    const result = buildMcpFilterControls(schema, category)
    expect(result.isError).toBeUndefined()
    const payload = parseToolText(result)
    expect(payload.category_id).toBe(24)
    expect(payload.category).toBe('Cars')
    expect(payload.total_controls).toBe(4)
    expect(payload.controls_truncated).toBe(false)
    expect(String(payload.hint)).toContain('control')
    const controls = payload.controls as Array<Record<string, unknown>>
    expect(controls.map((control) => control.key ?? control.from_key)).toEqual([
      'f31',
      'f32',
      'f33',
      'f34_from',
    ])
    for (const control of controls) {
      expect('options' in control).toBe(false)
    }
    expect(controls[0]).toEqual({ label: 'Марка', kind: 'select', key: 'f31', options_count: 2 })
    expect(controls[1]?.depends_on).toBe('f31')
    expect(controls[3]).toMatchObject({
      from_key: 'f34_from',
      to_key: 'f34_to',
      kind: 'range',
    })
    expect(Array.isArray(controls[3]?.presets)).toBe(true)
  })

  test('summary truncates long control lists within budget', () => {
    const controls: FilterControl[] = Array.from({ length: 60 }, (_, index) => ({
      kind: 'select',
      key: `f${500 + index}`,
      propertyId: 500 + index,
      label: `Control ${index + 1} ${'very long label '.repeat(8)}`,
      multiple: false,
      options: [{ value: '1', label: 'One' }],
      display: 'chips',
      group: 'more',
    }))
    const payload = parseToolText(buildMcpFilterControls({ categoryId: 24, controls }, category))
    expect(payload.total_controls).toBe(60)
    expect(payload.controls_truncated).toBe(true)
    const included = payload.controls as Array<Record<string, unknown>>
    expect(included.length).toBeGreaterThan(0)
    expect(included.length).toBeLessThan(60)
    expect(included[0]?.key).toBe('f500')
    for (const control of included) {
      expect(String(control.label).length).toBeLessThanOrEqual(60)
    }
    const emptyPayload = parseToolText(
      buildMcpFilterControls({ categoryId: 24, controls: [] }, category),
    )
    expect(emptyPayload.controls).toEqual([])
    expect(emptyPayload.total_controls).toBe(0)
    expect(emptyPayload.controls_truncated).toBe(false)
  })

  test('option branch resolves control by key or folded label and paginates choices', () => {
    const byKey = parseToolText(buildMcpFilterOptions(schema, category, { control: 'f31' }))
    expect(byKey.control).toEqual({ label: 'Марка', kind: 'select', key: 'f31' })
    expect(byKey.options).toEqual([
      { value: '1', label: 'Volkswagen' },
      { value: '2', label: 'BMW' },
    ])
    expect(byKey).toMatchObject({
      category_id: 24,
      category: 'Cars',
      page: 1,
      page_size: 10,
      total_count: 2,
      total_pages: 1,
    })
    const byLabel = parseToolText(buildMcpFilterOptions(schema, category, { control: 'brand' }))
    expect(byLabel.options).toEqual(byKey.options)

    const page2 = parseToolText(
      buildMcpFilterOptions(schema, category, { control: 'Fuel', page: 2 }),
    )
    expect(page2.page).toBe(2)
    expect(page2.page_size).toBe(10)
    expect(page2.total_count).toBe(12)
    expect(page2.total_pages).toBe(2)
    const page2Options = page2.options as Array<{ value: string }>
    expect(page2Options.map((option) => option.value)).toEqual(['11', '12'])

    const filtered = parseToolText(
      buildMcpFilterOptions(schema, category, { control: 'f33', optionQuery: '11' }),
    )
    expect(filtered.options).toEqual([{ value: '11', label: 'Option 11' }])
    expect(filtered.total_count).toBe(1)
    expect(filtered.total_pages).toBe(1)

    const range = parseToolText(
      buildMcpFilterOptions(schema, category, { control: 'f34_to', page: 2 }),
    )
    expect(range.control).toMatchObject({
      from_key: 'f34_from',
      to_key: 'f34_to',
      kind: 'range',
      label: 'Година',
    })
    expect(Array.isArray((range.control as Record<string, unknown>).presets)).toBe(true)
    expect(range.options).toEqual([])
    expect(range.total_count).toBe(0)
    expect(range.total_pages).toBe(0)
    expect(range.page).toBe(2)
  })

  test('dependent controls require and filter by parent_value', () => {
    const missing = buildMcpFilterOptions(schema, category, { control: 'Model' })
    expect(missing.isError).toBe(true)
    const missingPayload = parseToolText(missing)
    expect(missingPayload.code).toBe('FILTER_DEPENDS_ON_PARENT')
    expect(missingPayload.retryable).toBe(false)
    expect(String(missingPayload.error)).toContain('f31')

    const volkswagen = parseToolText(
      buildMcpFilterOptions(schema, category, { control: 'f32', parentValue: 'Volkswagen' }),
    )
    expect(volkswagen.options).toEqual([
      { value: '10', label: 'Passat', parent_value: '1' },
      { value: '11', label: 'Golf', parent_value: '1' },
    ])
    expect(volkswagen.total_count).toBe(2)
    const bmw = parseToolText(
      buildMcpFilterOptions(schema, category, { control: 'Model', parentValue: '2' }),
    )
    expect(bmw.options).toEqual([{ value: '20', label: 'X5', parent_value: '2' }])

    const badParent = buildMcpFilterOptions(schema, category, {
      control: 'Model',
      parentValue: 'Tesla',
    })
    expect(badParent.isError).toBe(true)
    const badParentPayload = parseToolText(badParent)
    expect(badParentPayload.code).toBe('FILTER_UNKNOWN')
    expect(String(badParentPayload.error)).toContain('f31')

    const notDependent = buildMcpFilterOptions(schema, category, {
      control: 'Fuel',
      parentValue: 'Diesel',
    })
    expect(notDependent.isError).toBe(true)
    expect(parseToolText(notDependent).code).toBe('INVALID_INPUT')
  })

  test('unknown control returns actionable error with available keys', () => {
    const result = buildMcpFilterOptions(schema, category, { control: 'Wheels' })
    expect(result.isError).toBe(true)
    const payload = parseToolText(result)
    expect(payload.code).toBe('FILTER_UNKNOWN')
    expect(payload.retryable).toBe(false)
    expect(String(payload.error)).toContain('f31')
    expect(String(payload.error)).toContain('f33')
  })

  test('long option labels still fit the output budget with page_size 10', () => {
    const longControls: FilterControl[] = [
      {
        kind: 'select',
        key: 'f99',
        propertyId: 99,
        label: `Long ${'control label '.repeat(10)}`,
        labelEn: `Long ${'control label '.repeat(10)}`,
        multiple: false,
        options: Array.from({ length: 10 }, (_, index) => ({
          value: String(index + 1),
          label: `Very long option label ${index + 1} ${'x'.repeat(300)}`,
        })),
        display: 'combobox',
        group: 'more',
      },
    ]
    const result = buildMcpFilterOptions({ categoryId: 24, controls: longControls }, category, {
      control: 'f99',
    })
    expect(result.isError).toBeUndefined()
    const payload = parseToolText(result)
    expect(payload.page_size).toBe(10)
    const options = payload.options as Array<{ label: string }>
    expect(options.length).toBe(10)
    for (const option of options) {
      expect(option.label.length).toBeLessThanOrEqual(60)
    }
  })

  test('output budget helper returns isError OUTPUT_TOO_LARGE when shrink cannot fit', () => {
    const result = boundedToolResult({ big: 'x'.repeat(2000) }, () => false)
    expect(result.isError).toBe(true)
    expect(parseToolText(result)).toEqual({
      error: 'Response exceeds size limit',
      code: 'OUTPUT_TOO_LARGE',
      retryable: false,
    })
    const fits = boundedToolResult({ ok: true }, () => false)
    expect(fits.isError).toBeUndefined()
    expect(parseToolText(fits)).toEqual({ ok: true })
    expect(fits.structuredContent).toEqual({ ok: true })
  })
})
