import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import { clearMemoryCache } from '#/server/cache.server'
import { createAccountSession } from '#/server/services/account-session.server'

interface FakeRow {
  id_hash: string
  user_id: number
  token_ciphertext: string
  created_at: number
  expires_at: number
  last_seen_at: number
}

function createFakeD1() {
  const rows = new Map<string, FakeRow>()
  const db = {
    prepare(sql: string) {
      let args: unknown[] = []
      const statement = {
        bind(...values: unknown[]) {
          args = values
          return statement
        },
        async run() {
          if (sql.startsWith('DELETE FROM sessions WHERE expires_at')) {
            const now = Number(args[0])
            for (const [key, row] of rows) if (row.expires_at <= now) rows.delete(key)
          } else if (sql.startsWith('INSERT INTO sessions')) {
            const [idHash, userId, tokenCiphertext, createdAt, expiresAt] = args
            rows.set(String(idHash), {
              id_hash: String(idHash),
              user_id: Number(userId),
              token_ciphertext: String(tokenCiphertext),
              created_at: Number(createdAt),
              expires_at: Number(expiresAt),
              last_seen_at: Number(createdAt),
            })
          } else if (sql.startsWith('UPDATE sessions SET expires_at')) {
            const [expiresAt, lastSeenAt, idHash] = args
            const row = rows.get(String(idHash))
            if (row) {
              row.expires_at = Number(expiresAt)
              row.last_seen_at = Number(lastSeenAt)
            }
          } else if (sql.startsWith('DELETE FROM sessions WHERE user_id')) {
            const [userId, keepIdHash] = args
            for (const [key, row] of rows)
              if (row.user_id === Number(userId) && key !== String(keepIdHash)) rows.delete(key)
          } else if (sql.startsWith('DELETE FROM sessions WHERE id_hash')) {
            rows.delete(String(args[0]))
          }
          return { success: true }
        },
        async first<T>() {
          if (sql.startsWith('SELECT id_hash')) {
            const row = rows.get(String(args[0]))
            return (row ? { ...row } : null) as T | null
          }
          return null
        },
      }
      return statement
    },
  }
  return { db, rows }
}

const ORIGIN = 'https://reklama55.test'
const originalFetch = globalThis.fetch
const originalConsoleLog = console.log
const originalConsoleError = console.error

function jpegBytes(): Uint8Array {
  const bytes: number[] = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]
  bytes.push(0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0)
  bytes.push(0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00)
  bytes.push(0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00)
  bytes.push(0x12, 0x34, 0xff, 0xd9)
  return new Uint8Array(bytes)
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface MultipartPart {
  name: string
  value?: string
  filename?: string
  contentType?: string
  bytes?: Uint8Array
}

function multipartBody(parts: readonly MultipartPart[]): {
  body: Uint8Array
  contentType: string
} {
  const boundary = '----draft-test'
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  for (const part of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"`
    if (part.filename) head += `; filename="${part.filename}"`
    head += '\r\n'
    if (part.contentType) head += `Content-Type: ${part.contentType}\r\n`
    head += '\r\n'
    chunks.push(encoder.encode(head))
    chunks.push(part.bytes ?? encoder.encode(part.value ?? ''))
    chunks.push(encoder.encode('\r\n'))
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`))
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
  const body = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` }
}

function appFetch(
  path: string,
  options: {
    method?: string
    headers?: Record<string, string>
    body?: Uint8Array
  } = {},
  env?: Env,
): Promise<Response> {
  const bodyStream = options.body
    ? new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(options.body!)
          controller.close()
        },
      })
    : undefined
  const request = new Request(`${ORIGIN}${path}`, {
    method: options.method ?? 'GET',
    ...(bodyStream ? { body: bodyStream, duplex: 'half' } : {}),
  } as RequestInit)
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    request.headers.set(key, value)
  }
  return Promise.resolve(apiApp.fetch(request, env))
}

function seedCookie(env: Env, token = 'upstream-draft-secret-1'): Promise<string> {
  return createAccountSession(env, { userId: 42, token }).then(
    (created) => created.setCookie.split(';')[0]!,
  )
}

const CATEGORIES_PAYLOAD = {
  status: true,
  values: [
    { id: 1, parentId: null, title: 'Моторни возила', rank: 1, hasChilds: true, level: 1 },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, hasChilds: true, level: 2 },
    { id: 999, parentId: 24, title: 'Passat', rank: 1, hasChilds: false, level: 3 },
  ],
}

const CITIES_PAYLOAD = {
  status: true,
  values: [
    { id: 1, parentId: null, name: 'Скопје', latitude: 42, longitude: 21.43, hasChilds: true },
    { id: 267, parentId: 1, name: 'Центар', latitude: 42, longitude: 21.43, hasChilds: false },
    { id: 268, parentId: 1, name: 'Карпош', latitude: 42, longitude: 21.43, hasChilds: false },
    {
      id: 30,
      parentId: null,
      name: 'Валандово',
      latitude: 41.31,
      longitude: 22.56,
      hasChilds: false,
    },
  ],
}

const FORM_PAYLOAD = {
  status: true,
  values: [
    {
      id: 1,
      controlID: 'f31',
      title: 'Марка',
      searchControlType: 1,
      isNumber: false,
      multiple: false,
      rank: 1,
      items: [
        { id: 1, title: 'Volkswagen', value: '200', parentId: 0, rank: 1 },
        { id: 2, title: 'Acura', value: '77', parentId: 0, rank: 2 },
      ],
    },
    {
      id: 2,
      controlID: 'f32',
      title: 'Модел',
      searchControlType: 1,
      isNumber: false,
      multiple: false,
      rank: 2,
      items: [
        { id: 3, title: 'Passat', value: '501', parentId: 200, rank: 1 },
        { id: 4, title: 'Golf', value: '502', parentId: 200, rank: 2 },
        { id: 5, title: 'RL', value: '318', parentId: 77, rank: 3 },
      ],
    },
    {
      id: 3,
      controlID: 'f35',
      title: 'Гориво',
      searchControlType: 1,
      isNumber: false,
      multiple: false,
      rank: 3,
      items: [
        { id: 6, title: 'Бензин', value: '257', parentId: 0, rank: 1 },
        { id: 7, title: 'Дизел', value: '258', parentId: 0, rank: 2 },
      ],
    },
    {
      id: 4,
      controlID: 'f10016',
      title: 'Сила на моторот KW',
      searchControlType: 0,
      isNumber: true,
      multiple: false,
      rank: 4,
      items: [],
    },
  ],
}

const BASE_DETAILS = {
  adTitle: 'VW Passat 2015',
  adDescription: 'Продавам VW Passat 2015 во добра состојба.',
  adType: 'sell',
  isNew: null,
  isTrade: null,
  isSuggestPrice: null,
  showDDV: null,
  cargoReady: null,
  adPrice: '1500',
  adCurrency: 'EUR',
  adCity: 'Скопје',
  opstina: 'Центар',
  properties: [
    { key: 'f31', value: '200' },
    { key: 'f32', value: '501' },
    { key: 'f35', value: '258' },
    { key: 'f10016', value: '110' },
  ],
  photoFields: ['adTitle', 'f31'],
}

interface CapturedCall {
  url: string
  method: string
  body: string | null
}

function installFetchMock(options: { failModel?: boolean } = {}) {
  const calls: CapturedCall[] = []
  const aiBodies: Array<Record<string, unknown>> = []
  globalThis.fetch = Object.assign(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? init.body : null
      calls.push({ url, method, body })
      if (url.includes('/apiWeb/GetCategories')) return jsonResponse(CATEGORIES_PAYLOAD)
      if (url.includes('/apiWeb/GetCities')) return jsonResponse(CITIES_PAYLOAD)
      if (url.includes('/apiWeb/GetPlaceAdForm')) return jsonResponse(FORM_PAYLOAD)
      if (url.includes('/apiWeb/AddUpdateAd')) {
        throw new Error('draft endpoint must never publish an ad')
      }
      if (url.includes('opencode.ai') || url.includes('/chat/completions')) {
        const parsed = body ? (JSON.parse(body) as Record<string, unknown>) : {}
        aiBodies.push(parsed)
        if (options.failModel) {
          return jsonResponse({ error: { message: 'model unavailable' } }, 500)
        }
        const content = aiBodies.length === 1 ? { categoryId: 24, category: 'Cars' } : BASE_DETAILS
        return jsonResponse({
          id: 'cmpl-draft',
          object: 'chat.completion',
          created: 1,
          model: 'deepseek-v4.1-flash',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: JSON.stringify(content) },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        })
      }
      return jsonResponse({ status: false, errorCode: 404, message: 'not found' }, 404)
    },
    { preconnect: () => undefined },
  ) as unknown as typeof fetch
  return { calls, aiBodies }
}

function makeEnv(
  fake: ReturnType<typeof createFakeD1>,
  overrides: Record<string, unknown> = {},
): Env {
  return {
    DB: fake.db,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
    AGENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    OPENCODE_API_KEY: 'test-opencode-key',
    ...overrides,
  } as unknown as Env
}

function mutationHeaders(cookie: string | undefined, contentType: string): Record<string, string> {
  return {
    'Content-Type': contentType,
    Origin: ORIGIN,
    'x-r5-csrf': '1',
    ...(cookie ? { Cookie: cookie } : {}),
  }
}

function draftParts(
  overrides: Partial<{ locale: string; note: string; photos: Uint8Array[] }> = {},
) {
  const parts: MultipartPart[] = [
    { name: 'locale', value: overrides.locale ?? 'mk' },
    {
      name: 'note',
      value:
        overrides.note ??
        'Prodavam VW Passat 2015, 150000 km, 1500 evra, Skopje, Centar. Call 070 123 456 ili test@example.com',
    },
  ]
  for (const bytes of overrides.photos ?? [jpegBytes()]) {
    parts.push({
      name: 'photo',
      filename: 'photo-1.jpg',
      contentType: 'image/jpeg',
      bytes,
    })
  }
  return parts
}

beforeEach(() => {
  clearMemoryCache()
  console.log = () => undefined
  console.error = () => undefined
})

afterEach(() => {
  globalThis.fetch = originalFetch
  console.log = originalConsoleLog
  console.error = originalConsoleError
  clearMemoryCache()
})

describe('account ad draft route', () => {
  test('streams actual stages before the validated ad without caching or publishing', async () => {
    const env = makeEnv(createFakeD1())
    const cookie = await seedCookie(env)
    const { calls } = installFetchMock()
    const { body, contentType } = multipartBody(draftParts())
    const response = await appFetch(
      '/api/v1/account/ads/draft',
      {
        method: 'POST',
        headers: { ...mutationHeaders(cookie, contentType), Accept: 'application/x-ndjson' },
        body,
      },
      env,
    )
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Content-Type')).toContain('application/x-ndjson')
    const events = (await response.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as unknown)
    expect(events).toMatchObject([
      { stage: 'identify' },
      { stage: 'compose' },
      { suggestion: { categoryId: 24 } },
    ])
    expect(calls.some((call) => call.url.includes('AddUpdateAd'))).toBe(false)
  })
  test('authenticated same-origin multipart request returns a validated draft without publishing', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const cookie = await seedCookie(env)
    const { calls, aiBodies } = installFetchMock()
    const { body, contentType } = multipartBody(draftParts())
    const response = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      env,
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    const payload = (await response.json()) as {
      categoryId: number
      values: Record<string, unknown>
      photoFields: string[]
    }
    expect(payload.categoryId).toBe(24)
    expect(payload.values).toMatchObject({
      adTitle: 'VW Passat 2015',
      adType: 'sell',
      adPrice: '1500',
      adCurrency: 'EUR',
      adCity: 1,
      opstina: 267,
      properties: { f31: '200', f32: '501', f35: '258', f10016: '110' },
    })
    expect(payload.photoFields).toEqual(['adTitle', 'f31'])

    expect(aiBodies).toHaveLength(2)
    for (const bodyJson of aiBodies) {
      expect(bodyJson.model).toBe('deepseek-v4.1-flash')
      expect(bodyJson.reasoning_effort).toBe('low')
      expect('tools' in bodyJson).toBe(false)
      const serialized = JSON.stringify(bodyJson)
      expect(serialized).not.toContain('070 123 456')
      expect(serialized).not.toContain('test@example.com')
      expect(serialized).toContain('data:image/jpeg;base64')
    }
    expect(calls.some((call) => call.url.includes('/apiWeb/AddUpdateAd'))).toBe(false)
    expect(calls.some((call) => call.url.includes('/apiWeb/GetPlaceAdForm'))).toBe(true)
  })

  test('requires an authenticated session and CSRF/origin headers before any model call', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const { calls } = installFetchMock()
    const { body, contentType } = multipartBody(draftParts())

    const noSession = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(undefined, contentType), body },
      env,
    )
    expect(noSession.status).toBe(401)
    expect(await noSession.json()).toMatchObject({ error: { code: 'SESSION_EXPIRED' } })
    expect(calls).toHaveLength(0)

    const cookie = await seedCookie(env)
    const noCsrf = await appFetch(
      '/api/v1/account/ads/draft',
      {
        method: 'POST',
        headers: {
          'Content-Type': contentType,
          Origin: ORIGIN,
          Cookie: cookie,
        },
        body,
      },
      env,
    )
    expect(noCsrf.status).toBe(403)
    expect(await noCsrf.json()).toMatchObject({ error: { code: 'CSRF_REJECTED' } })

    const crossOrigin = await appFetch(
      '/api/v1/account/ads/draft',
      {
        method: 'POST',
        headers: {
          ...mutationHeaders(cookie, contentType),
          Origin: 'https://evil.example',
        },
        body,
      },
      env,
    )
    expect(crossOrigin.status).toBe(403)
    expect(calls).toHaveLength(0)
  })

  test('a full gallery cannot exhaust drafting or publishing budgets', async () => {
    const fake = createFakeD1()
    const cookie = await seedCookie(makeEnv(fake))
    const keys: string[] = []
    const env = makeEnv(fake, {
      AUTH_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: false }
        },
      },
    })
    for (const path of ['uploads', 'ads/draft', 'ads']) {
      const response = await appFetch(
        `/api/v1/account/${path}`,
        {
          method: 'POST',
          headers: mutationHeaders(cookie, 'application/json'),
          body: new TextEncoder().encode('{}'),
        },
        env,
      )
      expect(response.status).toBe(429)
    }
    expect(keys).toEqual(['auth:upload:local', 'auth:draft:local', 'auth:write:local'])
  })

  test('uses a separate fail-closed draft AI limiter scope', async () => {
    const fake = createFakeD1()
    const cookie = await seedCookie(makeEnv(fake))
    const keys: string[] = []
    const limitedEnv = makeEnv(fake, {
      AGENT_RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: false }
        },
      },
    })
    const { calls } = installFetchMock()
    const { body, contentType } = multipartBody(draftParts())
    const limited = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      limitedEnv,
    )
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('60')
    expect(await limited.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } })
    expect(keys).toEqual(['agent:draft:local'])
    expect(calls).toHaveLength(0)

    const unavailableEnv = makeEnv(fake, {
      AGENT_RATE_LIMITER: {
        limit: async () => {
          throw new Error('limiter down')
        },
      },
    })
    const unavailable = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      unavailableEnv,
    )
    expect(unavailable.status).toBe(503)
    expect(await unavailable.json()).toMatchObject({
      error: { code: 'AGENT_UNAVAILABLE', retryable: true },
    })
    expect(calls).toHaveLength(0)
  })

  test('honors env kill switch/config and rejects non-multipart or oversized bodies', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const cookie = await seedCookie(env)
    installFetchMock()
    const { body, contentType } = multipartBody(draftParts())

    const disabled = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      makeEnv(fake, { AGENT_ENABLED: 'false' }),
    )
    expect(disabled.status).toBe(503)
    expect(await disabled.json()).toMatchObject({ error: { code: 'AGENT_DISABLED' } })

    const unconfigured = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      makeEnv(fake, { OPENCODE_API_KEY: '   ' }),
    )
    expect(unconfigured.status).toBe(503)
    expect(await unconfigured.json()).toMatchObject({ error: { code: 'AGENT_NOT_CONFIGURED' } })

    const jsonBody = await appFetch(
      '/api/v1/account/ads/draft',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, 'application/json'),
        body: new TextEncoder().encode('{}'),
      },
      env,
    )
    expect(jsonBody.status).toBe(400)
    expect(await jsonBody.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })

    const oversized = await appFetch(
      '/api/v1/account/ads/draft',
      {
        method: 'POST',
        headers: mutationHeaders(cookie, contentType),
        body: new Uint8Array(3 * 512 * 1024 + 64 * 1024 + 1),
      },
      env,
    )
    expect(oversized.status).toBe(413)
    expect(await oversized.json()).toMatchObject({ error: { code: 'REQUEST_TOO_LARGE' } })
  })

  test('rejects metadata-bearing photos and maps model failures without leaking content', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const cookie = await seedCookie(env)
    const first = installFetchMock()
    const exif = jpegBytes()
    const withExif = new Uint8Array([
      ...exif.slice(0, 20),
      0xff,
      0xe1,
      0x00,
      0x0c,
      0x45,
      0x78,
      0x69,
      0x66,
      0,
      0,
      1,
      2,
      3,
      4,
      ...exif.slice(20),
    ])
    const parts = draftParts({ photos: [withExif] })
    const { body, contentType } = multipartBody(parts)
    const rejected = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, contentType), body },
      env,
    )
    expect(rejected.status).toBe(400)
    expect(await rejected.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } })
    expect(first.calls).toHaveLength(0)

    const failing = installFetchMock({ failModel: true })
    const valid = multipartBody(draftParts())
    const failed = await appFetch(
      '/api/v1/account/ads/draft',
      { method: 'POST', headers: mutationHeaders(cookie, valid.contentType), body: valid.body },
      env,
    )
    expect(failing.aiBodies.length).toBeGreaterThanOrEqual(1)
    expect(failed.status).toBe(502)
    expect(await failed.json()).toMatchObject({
      error: { code: 'AGENT_UNAVAILABLE', retryable: true },
    })
  })
})
