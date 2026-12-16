import { describe, expect, spyOn, test } from 'bun:test'

import {
  AccountConfigError,
  buildClearedSessionCookie,
  buildSessionCookie,
  decryptSessionToken,
  encryptSessionToken,
  getSessionIdFromRequest,
  hashSessionId,
  isSameOriginMutation,
  randomSessionId,
  readCookie,
  shouldRenewSession,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from '#/server/account-crypto.server'
import {
  checkAuthRateLimit,
  getRateLimitBucket,
  rateLimitKey,
  type RateLimitEnv,
} from '#/server/security.server'

const SECRET_ENV = { UPSTREAM_PROXY_TOKEN: 'test-upstream-secret-123456' } as Env

/** happy-dom's Request strips forbidden Cookie/Origin headers; re-apply them. */
function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string> } = {},
) {
  const request = new Request(url, { method: init.method ?? 'GET' })
  for (const [key, value] of Object.entries(init.headers ?? {})) request.headers.set(key, value)
  return request
}

describe('account session crypto', () => {
  test('encrypts and decrypts the upstream token with AES-GCM', async () => {
    const token = 'upstream-token-abc123'
    const first = await encryptSessionToken(token, SECRET_ENV)
    const second = await encryptSessionToken(token, SECRET_ENV)
    expect(first).not.toBe(token)
    expect(second).not.toBe(first)
    expect(first).not.toContain(token)
    expect(await decryptSessionToken(first, SECRET_ENV)).toBe(token)
    expect(await decryptSessionToken(second, SECRET_ENV)).toBe(token)
  })

  test('rejects tampered ciphertext and missing keys', async () => {
    const packed = await encryptSessionToken('token', SECRET_ENV)
    expect(await decryptSessionToken(`${packed}tampered`, SECRET_ENV)).toBeNull()
    expect(await decryptSessionToken('not-a-pack', SECRET_ENV)).toBeNull()
    let caught: unknown
    try {
      await encryptSessionToken('token', {} as unknown as Env)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(AccountConfigError)
  })

  test('supports an optional dedicated SESSION_ENCRYPTION_KEY', async () => {
    const env = {
      SESSION_ENCRYPTION_KEY: 'dedicated-key-0123456789abcdef',
      UPSTREAM_PROXY_TOKEN: 'fallback-token-xyz',
    } as unknown as Env
    const packed = await encryptSessionToken('token-x', env)
    expect(await decryptSessionToken(packed, env)).toBe('token-x')
    expect(await decryptSessionToken(packed, SECRET_ENV)).toBeNull()
  })

  test('session cookies are host-only, HttpOnly, Secure and SameSite=Lax', () => {
    const id = randomSessionId()
    expect(id.length).toBeGreaterThanOrEqual(32)
    const cookie = buildSessionCookie(id)
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=${id}`)
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`)
    expect(cookie).not.toContain('Domain=')
    const cleared = buildClearedSessionCookie()
    expect(cleared).toContain('Max-Age=0')
    expect(cleared).toContain('HttpOnly')
  })

  test('hashes session ids and reads only valid cookie values', async () => {
    const id = randomSessionId()
    const hash = await hashSessionId(id)
    expect(hash).toHaveLength(64)
    expect(await hashSessionId(id)).toBe(hash)
    expect(hash).not.toContain(id)
    const request = makeRequest('https://reklama55.test/api/v1/account/me', {
      headers: { cookie: `other=1; ${SESSION_COOKIE_NAME}=${id}; another=2` },
    })
    expect(readCookie(request, SESSION_COOKIE_NAME)).toBe(id)
    expect(getSessionIdFromRequest(request)).toBe(id)
    expect(
      getSessionIdFromRequest(
        makeRequest('https://reklama55.test/', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=short` },
        }),
      ),
    ).toBeNull()
  })

  test('renews sessions only in the second half of their lifetime', () => {
    const now = 1_000_000
    expect(shouldRenewSession(now + SESSION_TTL_SECONDS * 1000, now)).toBe(false)
    expect(shouldRenewSession(now + (SESSION_TTL_SECONDS / 2 - 1) * 1000, now)).toBe(true)
    expect(shouldRenewSession(now - 1, now)).toBe(true)
  })
})

describe('account CSRF and rate-limit guards', () => {
  const origin = 'https://reklama55.test'

  test('requires same-origin plus the x-r5-csrf header on mutations', () => {
    const accepted = makeRequest(`${origin}/api/v1/account/logout`, {
      method: 'POST',
      headers: { origin, 'x-r5-csrf': '1' },
    })
    expect(isSameOriginMutation(accepted)).toBe(true)
    expect(
      isSameOriginMutation(
        makeRequest(`${origin}/api/v1/account/logout`, {
          method: 'POST',
          headers: { origin },
        }),
      ),
    ).toBe(false)
    expect(
      isSameOriginMutation(
        makeRequest(`${origin}/api/v1/account/logout`, {
          method: 'POST',
          headers: { origin: 'https://evil.example', 'x-r5-csrf': '1' },
        }),
      ),
    ).toBe(false)
    expect(
      isSameOriginMutation(
        makeRequest(`${origin}/api/v1/account/me`, {
          method: 'GET',
          headers: { origin: 'https://evil.example' },
        }),
      ),
    ).toBe(true)
  })

  test('account routes use their own limiter instead of the public API bucket', () => {
    expect(getRateLimitBucket('/api/v1/account')).toBeNull()
    expect(getRateLimitBucket('/api/v1/account/me')).toBeNull()
    expect(getRateLimitBucket('/api/v1/account/favorites')).toBeNull()
    expect(getRateLimitBucket('/api/v1/search')).toBe('api')
  })

  test('checkAuthRateLimit honours scope keys, denies and fails closed', async () => {
    const keys: string[] = []
    const allowEnv: RateLimitEnv = {
      AUTH_RATE_LIMITER: {
        limit: async ({ key }) => {
          keys.push(key)
          return { success: true }
        },
      },
    }
    expect(await checkAuthRateLimit(undefined, 'login', '203.0.113.9')).toEqual({
      allowed: true,
    })
    expect(await checkAuthRateLimit(allowEnv, 'login', '203.0.113.9')).toEqual({
      allowed: true,
    })
    expect(keys).toEqual(['auth:login:203.0.113.9'])
    expect(rateLimitKey('account', '203.0.113.9')).toBe('rate:account:203.0.113.9')

    const denyEnv: RateLimitEnv = {
      AUTH_RATE_LIMITER: { limit: async () => ({ success: false }) },
    }
    expect(await checkAuthRateLimit(denyEnv, 'write', '203.0.113.9')).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    })

    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const brokenEnv: RateLimitEnv = {
        AUTH_RATE_LIMITER: {
          limit: async () => {
            throw new Error('limiter down')
          },
        },
      }
      expect(await checkAuthRateLimit(brokenEnv, 'login', '203.0.113.9')).toEqual({
        allowed: false,
        retryAfterSeconds: 60,
        unavailable: true,
      })
      const logged = String(errorSpy.mock.calls[0]?.[0])
      expect(logged).toContain('auth rate limit check failed')
      expect(logged).not.toContain('login')
    } finally {
      errorSpy.mockRestore()
    }
  })
})
