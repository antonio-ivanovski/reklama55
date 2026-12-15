import { afterEach, describe, expect, test } from 'bun:test'

import { apiApp } from '#/server/api/app'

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
    capabilities?: { tools?: { listChanged?: boolean } }
    serverInfo?: { name?: string; version?: string }
    tools?: Array<{
      name: string
      description: string
      inputSchema: Record<string, unknown>
      annotations?: Record<string, unknown>
    }>
    content?: Array<{ type: string; text: string }>
    isError?: boolean
  }
  error?: { code: number; message: string }
}

function postMcp(body: unknown): Promise<Response> {
  return Promise.resolve(
    apiApp.request('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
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
    expect(body.siteUrl).toBe('https://reklama55.antonioivanovski.workers.dev')
    expect(body.openapi).toBe('/api/openapi.json')
    expect(body.mcp).toBe('/mcp')
    expect(body.llms).toBe('/llms.txt')
    expect(Array.isArray(body.endpoints)).toBe(true)
    expect(typeof body.disclaimer).toBe('string')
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
      const paths = body?.paths as Record<string, unknown>
      for (const expected of [
        '/api/v1/meta',
        '/api/v1/taxonomy/categories',
        '/api/v1/taxonomy/cities',
        '/api/v1/search',
        '/api/v1/filters',
        '/api/v1/ads/{id}',
        '/api/v1/ads/{id}/similar',
        '/api/v1/row-enrichments',
      ]) {
        expect(Object.hasOwn(paths, expected)).toBe(true)
      }
    }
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

  test('GET /llms.txt describes pages, API and MCP', async () => {
    const response = await apiApp.request('/llms.txt')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/plain')
    const text = await response.text()
    expect(text).toContain('# reklama55')
    expect(text).toContain('/api/v1')
    expect(text).toContain('/mcp')
    expect(text).toContain('/openapi.json')
    expect(text).toContain('search_ads')
    expect(text).not.toContain('UPSTREAM_PROXY_TOKEN')
  })

  test('GET /robots.txt points to the sitemap', async () => {
    const response = await apiApp.request('/robots.txt')
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('User-agent: *')
    expect(text).toContain('Allow: /')
    expect(text).toContain('Sitemap: https://reklama55.antonioivanovski.workers.dev/sitemap.xml')
  })

  test('GET /sitemap.xml is bounded valid XML with locale alternates', async () => {
    stubOfflineFetch()
    const response = await apiApp.request('/sitemap.xml')
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('application/xml')
    const xml = await response.text()
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
    expect(xml).toContain('https://reklama55.antonioivanovski.workers.dev/mk</loc>')
    expect(xml).toContain('https://reklama55.antonioivanovski.workers.dev/en</loc>')
    expect(xml).toContain('https://reklama55.antonioivanovski.workers.dev/mk/search?cat=24</loc>')
    expect(xml).toContain('hreflang="mk"')
    expect(xml).toContain('hreflang="en"')
    expect(xml).toContain('hreflang="x-default"')
    const urlCount = xml.match(/<url>/g)?.length ?? 0
    expect(urlCount).toBeGreaterThan(30)
    expect(urlCount).toBeLessThan(100)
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
      'get_filter_options',
      'list_categories',
      'similar_ads',
    ])
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint).toBe(true)
      expect(tool.annotations?.untrustedContentHint).toBe(true)
      expect(tool.inputSchema.type).toBe('object')
    }
  })

  test('protocol errors and method handling', async () => {
    const unknownMethod = await postMcp({ jsonrpc: '2.0', id: 3, method: 'resources/list' })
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
    expect(noCategoryBody.result?.isError).toBeUndefined()
    expect(noCategoryBody.result?.content?.[0]?.text).toContain('category')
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
})
