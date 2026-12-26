import { describe, expect, spyOn, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import {
  applySecurityHeaders,
  buildSecurityHeaders,
  checkRateLimit,
  finalizeWorkerResponse,
  getClientIp,
  getRateLimitBucket,
  isHtmlResponse,
  isLocalHostname,
  isProductionRequestUrl,
  rateLimitExceededResponse,
  rateLimitKey,
  withSecurityHeaders,
  type RateLimitEnv,
} from '#/server/security.server'

const PROD_URL = 'https://reklama55.example/mk'
const DEV_URL = 'http://localhost:3030/mk'

function fakeEnv(limit: (key: string) => Promise<{ success: boolean }>): Env {
  const env: RateLimitEnv = { RATE_LIMITER: { limit: ({ key }) => limit(key) } }
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- partial test env only needs the rate limiter binding
  return env as Env
}

async function readJson<T>(response: Response): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test helper reads known JSON shapes from the app under test
  return (await response.json()) as T
}

describe('security request helpers', () => {
  test('maps only API v1 and MCP paths to rate-limit buckets', () => {
    expect(getRateLimitBucket('/api/v1/meta')).toBe('api')
    expect(getRateLimitBucket('/api/v1')).toBe('api')
    expect(getRateLimitBucket('/api/v1/search')).toBe('api')
    expect(getRateLimitBucket('/mcp')).toBe('mcp')
    expect(getRateLimitBucket('/api/openapi.json')).toBeNull()
    expect(getRateLimitBucket('/openapi.json')).toBeNull()
    expect(getRateLimitBucket('/llms.txt')).toBeNull()
    expect(getRateLimitBucket('/robots.txt')).toBeNull()
    expect(getRateLimitBucket('/sitemap.xml')).toBeNull()
    expect(getRateLimitBucket('/mk/search')).toBeNull()
    expect(getRateLimitBucket('/api/v2/search')).toBeNull()
    expect(getRateLimitBucket('/api/v10/search')).toBeNull()
  })

  test('derives client IP from cf-connecting-ip with a local fallback', () => {
    expect(getClientIp(new Request('http://localhost/'))).toBe('local')
    expect(
      getClientIp(
        new Request('http://localhost/', { headers: { 'cf-connecting-ip': ' 203.0.113.7 ' } }),
      ),
    ).toBe('203.0.113.7')
    expect(
      getClientIp(
        new Request('http://localhost/', { headers: { 'cf-connecting-ip': 'a'.repeat(200) } }),
      ),
    ).toHaveLength(64)
    expect(rateLimitKey('api', '203.0.113.7')).toBe('rate:api:203.0.113.7')
    expect(rateLimitKey('mcp', 'local')).toBe('rate:mcp:local')
  })

  test('checkRateLimit fails open when the binding is absent', async () => {
    expect(await checkRateLimit(undefined, 'rate:api:local')).toEqual({ allowed: true })
    expect(await checkRateLimit({}, 'rate:api:local')).toEqual({ allowed: true })
  })

  test('checkRateLimit allows and denies based on binding outcome', async () => {
    const seen: string[] = []
    const allowEnv = fakeEnv(async (key) => {
      seen.push(key)
      return { success: true }
    })
    const denyEnv = fakeEnv(async (key) => {
      seen.push(key)
      return { success: false }
    })
    expect(await checkRateLimit(allowEnv, 'rate:api:1.2.3.4')).toEqual({ allowed: true })
    expect(await checkRateLimit(denyEnv, 'rate:mcp:1.2.3.4')).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    })
    expect(seen).toEqual(['rate:api:1.2.3.4', 'rate:mcp:1.2.3.4'])
  })

  test('checkRateLimit fails open and logs structured error when binding throws', async () => {
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const env = fakeEnv(async () => {
        throw new Error('limiter offline')
      })
      expect(await checkRateLimit(env, 'rate:api:local')).toEqual({ allowed: true })
      expect(errorSpy).toHaveBeenCalledTimes(1)
      const raw = String(errorSpy.mock.calls[0]?.[0])
      const logged: unknown = JSON.parse(raw)
      expect(logged).toMatchObject({ message: 'rate limit check failed', error: 'limiter offline' })
      expect(raw).not.toContain('rate:api:')
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe('API rate limiting middleware', () => {
  test('blocks /api/v1/* with 429 JSON, Retry-After and CORS headers', async () => {
    const keys: string[] = []
    const env = fakeEnv(async (key) => {
      keys.push(key)
      return { success: false }
    })
    const response = await apiApp.request(
      '/api/v1/meta',
      { headers: { 'cf-connecting-ip': '203.0.113.7' } },
      env,
    )
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Content-Type')).toContain('application/json')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    const body = await readJson<{
      error: { code: string; message: string; retryable: boolean }
    }>(response)
    expect(body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Retry shortly.',
        retryable: true,
      },
    })
    expect(keys).toEqual(['rate:api:203.0.113.7'])
  })

  test('uses the local fallback key when cf-connecting-ip is absent', async () => {
    const keys: string[] = []
    const env = fakeEnv(async (key) => {
      keys.push(key)
      return { success: true }
    })
    const response = await apiApp.request('/api/v1/meta', undefined, env)
    expect(response.status).toBe(200)
    expect(keys).toEqual(['rate:api:local'])
  })

  test('allows requests through when the binding is missing', async () => {
    const response = await apiApp.request('/api/v1/meta')
    expect(response.status).toBe(200)
  })

  test('limits /mcp with a separate key and serves JSON-RPC when allowed', async () => {
    const blockedKeys: string[] = []
    const blockedEnv = fakeEnv(async (key) => {
      blockedKeys.push(key)
      return { success: false }
    })
    const blocked = await apiApp.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.9' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      },
      blockedEnv,
    )
    expect(blocked.status).toBe(429)
    expect(blockedKeys).toEqual(['rate:mcp:198.51.100.9'])

    const allowedEnv = fakeEnv(async () => ({ success: true }))
    const allowed = await apiApp.request(
      '/mcp',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      },
      allowedEnv,
    )
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} })
  })

  test('exempts discovery docs and CORS preflight from rate limiting', async () => {
    let calls = 0
    const env = fakeEnv(async () => {
      calls += 1
      return { success: false }
    })
    const docs = ['/llms.txt', '/api/openapi.json', '/openapi.json', '/robots.txt']
    const responses = await Promise.all(
      docs.map((path) => Promise.resolve(apiApp.request(path, undefined, env))),
    )
    for (const response of responses) expect(response.status).toBe(200)
    const preflight = await apiApp.request('/api/v1/meta', { method: 'OPTIONS' }, env)
    expect(preflight.status).toBe(204)
    expect(calls).toBe(0)
  })

  test('rateLimitExceededResponse keeps error shape stable', async () => {
    const response = rateLimitExceededResponse(60)
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})

describe('security response headers', () => {
  test('production HTML CSP is strict with HSTS and no unsafe-eval', () => {
    const headers = buildSecurityHeaders({
      isProduction: true,
      isHtml: true,
      requestUrl: PROD_URL,
    })
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['X-Frame-Options']).toBe('DENY')
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(headers['Permissions-Policy']).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    )
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin')
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains')

    const csp = headers['Content-Security-Policy'] ?? ''
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp).toContain("object-src 'none'")
    expect(csp).toContain("base-uri 'self'")
    expect(csp).toContain("form-action 'self' https://reklama5.mk")
    expect(csp).toContain("script-src 'self' 'unsafe-inline'")
    expect(csp).not.toContain('unsafe-eval')
    expect(csp).toContain("style-src 'self' 'unsafe-inline'")
    expect(csp).toContain('https://reklama5.mk https://*.reklama5.mk')
    expect(csp).toContain('https://r5.mk https://*.r5.mk')
    expect(csp).toContain("connect-src 'self'")
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://umami.antonio.mk")
    expect(csp).toContain("connect-src 'self' https://umami.antonio.mk")
    expect(csp).not.toContain('ws:')
    expect(csp).toContain("worker-src 'self'")
    expect(csp).toContain("manifest-src 'self'")
    expect(csp).toContain('upgrade-insecure-requests')
  })

  test('local dev HTML CSP relaxes eval and WebSocket and omits HSTS', () => {
    const headers = buildSecurityHeaders({
      isProduction: false,
      isHtml: true,
      requestUrl: DEV_URL,
    })
    const csp = headers['Content-Security-Policy'] ?? ''
    expect(csp).toContain(
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://umami.antonio.mk",
    )
    expect(csp).toContain("connect-src 'self' ws: wss: https://umami.antonio.mk")
    expect(csp).not.toContain('upgrade-insecure-requests')
    expect(headers['Strict-Transport-Security']).toBeUndefined()
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['X-Frame-Options']).toBe('DENY')
  })

  test('localhost HTTPS requests stay relaxed and never get HSTS', () => {
    const headers = buildSecurityHeaders({
      isProduction: true,
      isHtml: true,
      requestUrl: 'https://localhost:3030/mk',
    })
    const csp = headers['Content-Security-Policy'] ?? ''
    expect(csp).toContain("'unsafe-eval'")
    expect(csp).not.toContain('upgrade-insecure-requests')
    expect(headers['Strict-Transport-Security']).toBeUndefined()
  })

  test('production defaults without a request URL are strict', () => {
    const headers = buildSecurityHeaders({ isProduction: true, isHtml: true })
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains')
    expect(headers['Content-Security-Policy']).toContain('upgrade-insecure-requests')
    expect(headers['Content-Security-Policy']).not.toContain('unsafe-eval')
  })

  test('non-HTML responses get a locked-down CSP but keep HSTS in production', () => {
    const headers = buildSecurityHeaders({
      isProduction: true,
      isHtml: false,
      requestUrl: 'https://reklama55.example/api/v1/meta',
    })
    expect(headers['Content-Security-Policy']).toBe(
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
    )
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains')
    expect(headers['X-Frame-Options']).toBe('DENY')
  })

  test('hostname and production URL helpers', () => {
    expect(isLocalHostname('localhost')).toBe(true)
    expect(isLocalHostname('127.0.0.1')).toBe(true)
    expect(isLocalHostname('[::1]')).toBe(true)
    expect(isLocalHostname('app.localhost')).toBe(true)
    expect(isLocalHostname('reklama55.example')).toBe(false)
    expect(isProductionRequestUrl(PROD_URL)).toBe(true)
    expect(isProductionRequestUrl(DEV_URL)).toBe(false)
    expect(isProductionRequestUrl(undefined)).toBe(true)
    expect(isProductionRequestUrl('not a url')).toBe(true)
  })

  test('isHtmlResponse only matches HTML content types', () => {
    expect(
      isHtmlResponse(
        new Response('<html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
      ),
    ).toBe(true)
    expect(
      isHtmlResponse(new Response('{}', { headers: { 'Content-Type': 'application/json' } })),
    ).toBe(false)
    expect(isHtmlResponse(new Response(null, { status: 204 }))).toBe(false)
  })

  test('withSecurityHeaders preserves body, status and existing headers', async () => {
    const original = new Response('hello', {
      status: 201,
      statusText: 'Created',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-Custom': 'kept',
        'X-Frame-Options': 'ALLOWALL',
      },
    })
    const wrapped = withSecurityHeaders(original, {
      'X-Frame-Options': 'DENY',
      'X-Request-Id': 'req-1',
    })
    expect(wrapped.status).toBe(201)
    expect(wrapped.statusText).toBe('Created')
    expect(wrapped.headers.get('Content-Type')).toBe('text/plain; charset=utf-8')
    expect(wrapped.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(wrapped.headers.get('X-Custom')).toBe('kept')
    expect(wrapped.headers.get('X-Frame-Options')).toBe('DENY')
    expect(wrapped.headers.get('X-Request-Id')).toBe('req-1')
    expect(await wrapped.text()).toBe('hello')
  })

  test('applySecurityHeaders chooses CSP from response content type', () => {
    const html = applySecurityHeaders(
      new Response('<!doctype html><html></html>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
      { isProduction: true, requestUrl: PROD_URL },
    )
    expect(html.headers.get('Content-Security-Policy')).toContain("default-src 'self'")
    expect(html.headers.get('Strict-Transport-Security')).not.toBeNull()

    const json = applySecurityHeaders(
      new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
      { isProduction: true, requestUrl: PROD_URL },
    )
    expect(json.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
    expect(json.headers.get('Content-Type')).toBe('application/json')
  })

  test('applySecurityHeaders handles 204 responses with a null body', () => {
    const response = applySecurityHeaders(new Response(null, { status: 204 }), {
      isProduction: false,
      requestUrl: DEV_URL,
    })
    expect(response.status).toBe(204)
    expect(response.body).toBeNull()
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  test('finalizing a signed unsubscribe page preserves its stricter referrer policy', () => {
    const response = finalizeWorkerResponse(
      new Response('', { headers: { 'Referrer-Policy': 'no-referrer' } }),
      { requestUrl: 'https://reklama55.example/api/notifications/unsubscribe', requestId: 'req' },
    )
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer')
  })

  test('finalizeWorkerResponse adds request id plus security headers', async () => {
    const response = finalizeWorkerResponse(
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'old' },
      }),
      {
        requestUrl: 'https://reklama55.example/api/v1/meta',
        requestId: 'req-123',
      },
    )
    expect(response.headers.get('X-Request-Id')).toBe('req-123')
    expect(response.headers.get('Strict-Transport-Security')).toBe(
      'max-age=31536000; includeSubDomains',
    )
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
    expect(response.headers.get('Content-Type')).toBe('application/json')
    expect(await response.text()).toBe('{"ok":true}')
  })
})
