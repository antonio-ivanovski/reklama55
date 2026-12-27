import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { apiApp } from '#/server/api/app'
import { canonicalRedirectLocation } from '#/server/api/origin'
import { clearMemoryCache } from '#/server/cache.server'
import { formatMonitorFailureLog, safeErrorFields } from '#/server/notifications/monitor.server'
import {
  currentRequestId,
  finalizeWorkerResponse,
  getRequestId,
  runWithRequestId,
  TRUSTED_REQUEST_ID_HEADER,
  withTrustedRequestId,
} from '#/server/security.server'

const originalFetch = globalThis.fetch
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REQUEST_ID_A = '11111111-1111-4111-8111-111111111111'
const REQUEST_ID_B = '22222222-2222-4222-8222-222222222222'

afterEach(() => {
  globalThis.fetch = originalFetch
  clearMemoryCache()
})

function stubOfflineFetch(): void {
  globalThis.fetch = Object.assign(() => Promise.reject(new Error('offline test')), {
    preconnect: () => undefined,
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJsonRecord(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed)) throw new Error('Expected JSON object')
  return parsed
}

function captureJsonLogs(spy: { mock: { calls: unknown[][] } }): Array<Record<string, unknown>> {
  const logs: Array<Record<string, unknown>> = []
  for (const call of spy.mock.calls) {
    const raw = call[0]
    if (typeof raw !== 'string') continue
    try {
      const parsed: unknown = JSON.parse(raw)
      if (isRecord(parsed)) logs.push(parsed)
    } catch {
      // Ignore non-JSON console output.
    }
  }
  return logs
}

function makeMutationRequest(url: string, body: string): Request {
  const request = new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })
  // happy-dom's Request strips forbidden Origin headers; re-apply them after construction.
  request.headers.set('Origin', 'https://reklama55.test')
  request.headers.set('x-r5-csrf', '1')
  return request
}

describe('canonical production redirects', () => {
  test('upgrades HTTP and strips trailing slashes while preserving queries', () => {
    expect(canonicalRedirectLocation(new URL('http://reklama55.antonio.mk/mk?x=1'))).toBe(
      'https://reklama55.antonio.mk/mk?x=1',
    )
    expect(canonicalRedirectLocation(new URL('https://reklama55.antonio.mk/mk/'))).toBe(
      'https://reklama55.antonio.mk/mk',
    )
    expect(canonicalRedirectLocation(new URL('https://reklama55.antonio.mk/mk///?a=1&b=2'))).toBe(
      'https://reklama55.antonio.mk/mk?a=1&b=2',
    )
  })

  test('leaves canonical URLs and local development hosts untouched', () => {
    expect(canonicalRedirectLocation(new URL('https://reklama55.antonio.mk/mk'))).toBeNull()
    expect(canonicalRedirectLocation(new URL('https://reklama55.antonio.mk/'))).toBeNull()
    expect(canonicalRedirectLocation(new URL('http://localhost:3000/mk/'))).toBeNull()
    expect(canonicalRedirectLocation(new URL('http://127.0.0.1:8787/mk'))).toBeNull()
  })
})

describe('trusted request id propagation', () => {
  test('overwrites client tracing headers while preserving request method, body and other headers', async () => {
    const original = new Request('https://reklama55.test/api/agent/chat?q=keep-private', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-custom': 'kept',
        'x-request-id': 'client-controlled',
        [TRUSTED_REQUEST_ID_HEADER]: 'client-internal',
      },
      body: JSON.stringify({ ok: true }),
    })
    // happy-dom's Request strips forbidden Origin headers; re-apply after construction.
    original.headers.set('Origin', 'https://reklama55.test')
    const prepared = withTrustedRequestId(original, REQUEST_ID_A)
    expect(prepared).not.toBe(original)
    expect(prepared.url).toBe(original.url)
    expect(prepared.method).toBe('POST')
    expect(prepared.headers.get(TRUSTED_REQUEST_ID_HEADER)).toBe(REQUEST_ID_A)
    expect(prepared.headers.get('x-request-id')).toBeNull()
    expect(prepared.headers.get('x-custom')).toBe('kept')
    expect(prepared.headers.get('Origin')).toBe('https://reklama55.test')
    expect(await prepared.text()).toBe('{"ok":true}')
    expect(getRequestId(prepared)).toBe(REQUEST_ID_A)
  })

  test('ignores client-supplied x-request-id and invalid internal header values', () => {
    const clientRequest = new Request('https://reklama55.test/', {
      headers: {
        'x-request-id': 'client-controlled',
        [TRUSTED_REQUEST_ID_HEADER]: 'not-a-uuid',
      },
    })
    const fallback = getRequestId(clientRequest)
    expect(fallback).not.toBe('client-controlled')
    expect(fallback).not.toBe('not-a-uuid')
    expect(fallback).toMatch(UUID_PATTERN)

    const injectedRequest = new Request('https://reklama55.test/', {
      headers: { [TRUSTED_REQUEST_ID_HEADER]: REQUEST_ID_B },
    })
    expect(getRequestId(injectedRequest)).toBe(REQUEST_ID_B)
  })

  test('request context propagates across async work and stays isolated per request', async () => {
    expect(currentRequestId()).toBeUndefined()
    const [first, second] = await Promise.all([
      runWithRequestId(REQUEST_ID_A, async () => {
        await Promise.resolve()
        return {
          current: currentRequestId(),
          request: getRequestId(
            new Request('https://reklama55.test/', {
              headers: { [TRUSTED_REQUEST_ID_HEADER]: REQUEST_ID_B },
            }),
          ),
        }
      }),
      runWithRequestId(REQUEST_ID_B, async () => {
        await Promise.resolve()
        return { current: currentRequestId(), request: getRequestId() }
      }),
    ])
    expect(first).toEqual({ current: REQUEST_ID_A, request: REQUEST_ID_A })
    expect(second).toEqual({ current: REQUEST_ID_B, request: REQUEST_ID_B })
    expect(currentRequestId()).toBeUndefined()
  })
})

describe('API log and response request id correlation', () => {
  test('API and upstream error logs share the trusted id and ignore spoofed headers', async () => {
    clearMemoryCache()
    stubOfflineFetch()
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const raw = new Request('https://reklama55.test/api/v1/search?q=private-query', {
        headers: {
          'x-request-id': 'client-request-id',
          [TRUSTED_REQUEST_ID_HEADER]: 'client-request-id',
        },
      })
      const prepared = withTrustedRequestId(raw, REQUEST_ID_A)
      const response = await runWithRequestId(REQUEST_ID_A, () => apiApp.fetch(prepared))
      expect(response.status).toBe(503)
      const finalized = finalizeWorkerResponse(response, {
        requestUrl: raw.url,
        requestId: REQUEST_ID_A,
      })
      expect(finalized.headers.get('X-Request-Id')).toBe(REQUEST_ID_A)

      const logs = captureJsonLogs(errorSpy)
      const serialized = JSON.stringify(logs)
      expect(serialized).not.toContain('client-request-id')
      expect(serialized).not.toContain('private-query')
      expect(logs.find((entry) => entry.message === 'api upstream error')).toMatchObject({
        requestId: REQUEST_ID_A,
        path: '/api/v1/search',
        code: 'UPSTREAM_NETWORK',
      })
      const upstreamFailures = logs.filter((entry) => entry.message === 'upstream fetch failed')
      expect(upstreamFailures.length).toBeGreaterThan(0)
      for (const entry of upstreamFailures) expect(entry.requestId).toBe(REQUEST_ID_A)
    } finally {
      errorSpy.mockRestore()
    }
  })

  test('account error and upstream logs share the trusted id and never log credentials', async () => {
    clearMemoryCache()
    stubOfflineFetch()
    const errorSpy = spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const raw = makeMutationRequest(
        'https://reklama55.test/api/v1/account/login',
        JSON.stringify({ email: 'user@example.com', password: 'super-secret-password' }),
      )
      raw.headers.set('x-request-id', 'client-request-id')
      const prepared = withTrustedRequestId(raw, REQUEST_ID_B)
      const response = await runWithRequestId(REQUEST_ID_B, () => apiApp.fetch(prepared))
      expect(response.status).toBe(503)
      const finalized = finalizeWorkerResponse(response, {
        requestUrl: raw.url,
        requestId: REQUEST_ID_B,
      })
      expect(finalized.headers.get('X-Request-Id')).toBe(REQUEST_ID_B)

      const logs = captureJsonLogs(errorSpy)
      const serialized = JSON.stringify(logs)
      expect(serialized).not.toContain('client-request-id')
      expect(serialized).not.toContain('super-secret-password')
      expect(serialized).not.toContain('user@example.com')
      expect(logs.find((entry) => entry.message === 'account upstream error')).toMatchObject({
        requestId: REQUEST_ID_B,
        path: '/api/v1/account/login',
        code: 'UPSTREAM_NETWORK',
      })
      const upstreamFailures = logs.filter((entry) => entry.message === 'upstream fetch failed')
      expect(upstreamFailures.length).toBeGreaterThan(0)
      for (const entry of upstreamFailures) expect(entry.requestId).toBe(REQUEST_ID_B)
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe('scheduled monitor failure logging', () => {
  test('classifies errors by name and code only, never raw messages', () => {
    const error = new Error('RAW_UPSTREAM_SECRET <html>token=abc</html>')
    Object.assign(error, { code: 'D1_ERROR' })
    expect(safeErrorFields(error)).toEqual({ errorName: 'Error', errorCode: 'D1_ERROR' })

    const parsed = parseJsonRecord(formatMonitorFailureLog(1_900_000_000_000, error))
    expect(parsed).toEqual({
      message: 'Alert monitoring failed',
      scheduledTime: 1_900_000_000_000,
      errorName: 'Error',
      errorCode: 'D1_ERROR',
    })
    const serialized = JSON.stringify(parsed)
    expect(serialized).not.toContain('RAW_UPSTREAM_SECRET')
    expect(serialized).not.toContain('token=abc')

    expect(safeErrorFields('not an error')).toEqual({ errorName: 'UnknownError' })
    expect(parseJsonRecord(formatMonitorFailureLog(123, 'not an error'))).toEqual({
      message: 'Alert monitoring failed',
      scheduledTime: 123,
      errorName: 'UnknownError',
    })
  })
})
