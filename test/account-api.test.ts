import { afterEach, describe, expect, test } from 'bun:test'

import { decryptSessionToken } from '#/server/account-crypto.server'
import { apiApp } from '#/server/api/app'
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
  const statements: string[] = []
  const db = {
    prepare(sql: string) {
      statements.push(sql)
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
  return { db, rows, statements }
}

const ORIGIN = 'https://reklama55.test'

/** happy-dom's Request strips forbidden Cookie/Origin headers; re-apply them. */
function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Request {
  const request = new Request(url, {
    method: init.method ?? 'GET',
    ...(init.body !== undefined ? { body: init.body } : {}),
  })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return request
}

function appRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  env?: Env,
): Promise<Response> {
  return Promise.resolve(apiApp.fetch(makeRequest(`${ORIGIN}${path}`, init), env))
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function makeEnv(fake: ReturnType<typeof createFakeD1>): Env {
  return {
    DB: fake.db,
    UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456',
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
  } as unknown as Env
}

const USER_PAYLOAD = {
  userID: 42,
  name: 'Test User',
  email: 'test@example.com',
  phone: '070000000',
  isEmailVerified: true,
}

function mutationHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
    'x-r5-csrf': '1',
    ...extra,
  }
}

async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T
}

describe('account BFF security', () => {
  test('guest /me is same-origin only, no-store and not CORS-open', async () => {
    const response = await appRequest('/api/v1/account/me')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(await readJson(response)).toEqual({ authenticated: false, user: null })
  })

  test('mutations require same-origin and the CSRF header', async () => {
    const missing = await appRequest('/api/v1/account/logout', {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    })
    expect(missing.status).toBe(403)
    expect(await readJson<{ error: { code: string } }>(missing)).toMatchObject({
      error: { code: 'CSRF_REJECTED' },
    })

    const wrongOrigin = await appRequest('/api/v1/account/logout', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'x-r5-csrf': '1' },
    })
    expect(wrongOrigin.status).toBe(403)

    const valid = await appRequest('/api/v1/account/logout', {
      method: 'POST',
      headers: mutationHeaders(),
    })
    expect(valid.status).toBe(200)
    expect(valid.headers.get('Cache-Control')).toBe('no-store')
    expect(await readJson(valid)).toEqual({ ok: true })
  })

  test('rejects invalid login payloads before touching upstream', async () => {
    const response = await appRequest('/api/v1/account/login', {
      method: 'POST',
      headers: mutationHeaders(),
      body: JSON.stringify({ email: 'not-an-email', password: '' }),
    })
    expect(response.status).toBe(400)
    const body = await readJson<{ error: { code: string; fields?: Record<string, string> } }>(
      response,
    )
    expect(body.error.code).toBe('VALIDATION_ERROR')
    expect(body.error.fields?.email).toBeTruthy()
    expect(body.error.fields?.password).toBeTruthy()
  })

  test('auth limiter fails closed with 503 when the binding throws and denies with 429', async () => {
    const errorSpy = console.error
    console.error = () => undefined
    try {
      const brokenEnv = {
        AUTH_RATE_LIMITER: {
          limit: async () => {
            throw new Error('limiter down')
          },
        },
      } as unknown as Env
      const failed = await appRequest(
        '/api/v1/account/login',
        {
          method: 'POST',
          headers: mutationHeaders({ 'cf-connecting-ip': '203.0.113.5' }),
          body: JSON.stringify({ email: 'test@example.com', password: 'password123' }),
        },
        brokenEnv,
      )
      expect(failed.status).toBe(503)
      expect(await readJson<{ error: { code: string; retryable: boolean } }>(failed)).toMatchObject(
        { error: { code: 'ACCOUNTS_UNAVAILABLE', retryable: true } },
      )

      const keys: string[] = []
      const denyEnv = {
        AUTH_RATE_LIMITER: {
          limit: async ({ key }: { key: string }) => {
            keys.push(key)
            return { success: false }
          },
        },
      } as unknown as Env
      const limited = await appRequest(
        '/api/v1/account/login',
        {
          method: 'POST',
          headers: mutationHeaders({ 'cf-connecting-ip': '203.0.113.6' }),
          body: JSON.stringify({ email: 'test@example.com', password: 'password123' }),
        },
        denyEnv,
      )
      expect(limited.status).toBe(429)
      expect(limited.headers.get('Retry-After')).toBe('60')
      expect(keys).toEqual(['auth:login:203.0.113.6'])
    } finally {
      console.error = errorSpy
    }
  })

  test('GET account routes use the public account bucket limiter', async () => {
    const keys: string[] = []
    const env = {
      RATE_LIMITER: {
        limit: async ({ key }: { key: string }) => {
          keys.push(key)
          return { success: false }
        },
      },
    } as unknown as Env
    const response = await appRequest(
      '/api/v1/account/me',
      { headers: { 'cf-connecting-ip': '203.0.113.7' } },
      env,
    )
    expect(response.status).toBe(429)
    expect(keys).toEqual(['rate:account:203.0.113.7'])
  })
})

describe('account BFF session flow', () => {
  test('login encrypts upstream token in D1; /me uses it; upstream 401 clears the session', async () => {
    const fake = createFakeD1()
    const env = makeEnv(fake)
    const calls: Array<{ url: string; method: string; body: string | null }> = []
    let userStatus = 200
    let userPayload: unknown = { status: true, errorCode: 200, values: [USER_PAYLOAD] }

    globalThis.fetch = Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        calls.push({
          url,
          method: init?.method ?? 'GET',
          body: typeof init?.body === 'string' ? init.body : null,
        })
        if (url.includes('/apiWeb/Login')) {
          return jsonResponse({
            status: true,
            errorCode: 200,
            token: 'upstream-token-secret-1',
            userId: 42,
            values: [USER_PAYLOAD],
          })
        }
        if (url.includes('/apiWeb/GetUserInfo') || url.includes('/apiWeb/GetSavedAds')) {
          return jsonResponse(userPayload, userStatus)
        }
        return jsonResponse({ status: false, errorCode: 404, message: 'Not found' }, 404)
      },
      { preconnect: () => undefined },
    ) as unknown as typeof fetch

    const login = await appRequest(
      '/api/v1/account/login',
      {
        method: 'POST',
        headers: mutationHeaders({ 'cf-connecting-ip': '203.0.113.8' }),
        body: JSON.stringify({ email: 'test@example.com', password: 'password123' }),
      },
      env,
    )
    expect(login.status).toBe(200)
    const loginBody = await readJson<{ authenticated: boolean; user: { name: string } }>(login)
    expect(loginBody.authenticated).toBe(true)
    expect(loginBody.user.name).toBe('Test User')
    expect(login.headers.get('Cache-Control')).toBe('no-store')

    const loginCall = calls.find((call) => call.url.includes('/apiWeb/Login'))
    expect(loginCall?.method).toBe('POST')
    expect(loginCall?.body).toBe(
      new URLSearchParams({ email: 'test@example.com', password: 'password123' }).toString(),
    )
    expect(fake.rows.size).toBe(1)
    const row = [...fake.rows.values()][0]!
    expect(row.id_hash).toHaveLength(64)
    expect(row.user_id).toBe(42)
    expect(row.token_ciphertext).not.toContain('upstream-token-secret-1')
    expect(await decryptSessionToken(row.token_ciphertext, env)).toBe('upstream-token-secret-1')

    // Happy-dom strips Set-Cookie from Response headers; issue a session directly to
    // exercise cookie-authenticated reads with the same D1 + encryption path.
    fake.rows.clear()
    const created = await createAccountSession(env, {
      userId: 42,
      token: 'upstream-token-secret-1',
    })
    expect(created.setCookie).toContain('__Host-r5_session=')
    expect(created.setCookie).toContain('HttpOnly')
    expect(created.setCookie).toContain('Secure')
    expect(created.setCookie).toContain('SameSite=Lax')
    const cookie = created.setCookie.split(';')[0]!
    const sessionId = cookie.slice('__Host-r5_session='.length)
    expect([...fake.rows.values()][0]!.id_hash).not.toBe(sessionId)

    const me = await appRequest(
      '/api/v1/account/me',
      { headers: { Cookie: cookie, 'cf-connecting-ip': '203.0.113.8' } },
      env,
    )
    expect(me.status).toBe(200)
    const meText = await me.text()
    expect(meText).not.toContain('upstream-token-secret-1')
    expect(JSON.parse(meText)).toMatchObject({
      authenticated: true,
      user: { id: 42, name: 'Test User', email: 'test@example.com' },
    })
    expect(
      calls.some((call) => call.url.includes('GetUserInfo?token=upstream-token-secret-1')),
    ).toBe(true)

    // Upstream invalidates the token -> protected route returns 401 and clears cookie + row.
    userStatus = 401
    userPayload = { status: false, errorCode: 2, message: 'Invalid token' }
    const errorSpy = console.error
    console.error = () => undefined
    try {
      const expired = await appRequest(
        '/api/v1/account/favorites',
        { headers: { Cookie: cookie, 'cf-connecting-ip': '203.0.113.8' } },
        env,
      )
      expect(expired.status).toBe(401)
      expect(expired.headers.get('Cache-Control')).toBe('no-store')
      expect(await readJson<{ error: { code: string } }>(expired)).toMatchObject({
        error: { code: 'SESSION_EXPIRED' },
      })
      expect(fake.rows.size).toBe(0)

      const unauth = await appRequest('/api/v1/account/favorites', {
        headers: { 'cf-connecting-ip': '203.0.113.8' },
      })
      expect(unauth.status).toBe(401)
    } finally {
      console.error = errorSpy
    }
  })
})
