import type { z } from 'zod'

import { currentRequestId } from '#/server/security.server'

const API_BASE = 'https://reklama5.mk/apiWeb/'
const UPSTREAM_TIMEOUT_MS = 8_000
const PROXY_TIMEOUT_MS = 65_000

const DIRECT_HEADERS = {
  Accept: 'application/json',
  'Accept-Language': 'mk-MK,mk;q=0.9,en;q=0.8',
  'User-Agent': 'Reklama5App/2',
} as const

async function getRuntimeEnv(): Promise<Env | null> {
  try {
    const mod = await import('cloudflare:workers')
    return mod.env
  } catch {
    // Outside workerd (unit tests) there is no runtime env; callers fall back to direct fetch.
    return null
  }
}

export type UpstreamErrorCode =
  | 'UPSTREAM_BLOCKED'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_NETWORK'
  | 'UPSTREAM_HTTP'
  | 'UPSTREAM_BAD_RESPONSE'
  | 'UPSTREAM_API_ERROR'

export class UpstreamError extends Error {
  readonly code: UpstreamErrorCode
  readonly status: number | null
  readonly retryable: boolean

  constructor(
    code: UpstreamErrorCode,
    message: string,
    options: { status?: number | null; retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause })
    this.name = 'UpstreamError'
    this.code = code
    this.status = options.status ?? null
    this.retryable = options.retryable ?? code !== 'UPSTREAM_BAD_RESPONSE'
  }
}

export type QueryValue = string | number | null | undefined

export function buildUpstreamUrl(path: string, query: Record<string, QueryValue> = {}): string {
  const url = new URL(path.replace(/^\/+/, ''), API_BASE)
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue
    const stringValue = String(value)
    if (stringValue === '') continue
    url.searchParams.set(key, stringValue)
  }
  return url.toString()
}

function requestIdLogFields(): { requestId?: string } {
  const requestId = currentRequestId()
  return requestId ? { requestId } : {}
}

function isBlockedResponse(response: Response): boolean {
  if (response.headers.get('cf-mitigated') === 'challenge') return true
  if (response.status !== 403) return false
  // Business errors (wrong password, duplicate email, invalid token) return
  // HTTP 403 with a JSON envelope; only HTML/other 403s are treated as blocked.
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  return !contentType.includes('application/json')
}

export async function upstreamRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  options: { query?: Record<string, QueryValue>; timeoutMs?: number } = {},
): Promise<T> {
  const url = buildUpstreamUrl(path, options.query)
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS
  const runtimeEnv = await getRuntimeEnv()
  const proxy =
    runtimeEnv?.UPSTREAM_TRANSPORT === 'proxy' && runtimeEnv.REKLAMA5_PROXY
      ? runtimeEnv.REKLAMA5_PROXY
      : null
  const mode = proxy ? 'proxy' : 'direct'
  let response: Response

  try {
    if (proxy) {
      const proxyUrl = `https://proxy.internal/fetch?url=${encodeURIComponent(url)}`
      const proxyRequest = new Request(proxyUrl, {
        method: 'GET',
        headers: { 'x-proxy-token': runtimeEnv?.UPSTREAM_PROXY_TOKEN ?? '' },
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      })
      response = await proxy.getByName('reklama5').fetch(proxyRequest)
    } else {
      response = await fetch(url, {
        method: 'GET',
        headers: DIRECT_HEADERS,
        signal: AbortSignal.timeout(timeoutMs),
      })
    }
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    const code = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK'
    console.error(
      JSON.stringify({
        message: 'upstream fetch failed',
        ...requestIdLogFields(),
        path,
        mode,
        code,
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    throw new UpstreamError(
      code,
      isTimeout ? 'Upstream request timed out' : 'Upstream network error',
      { cause: error },
    )
  }

  if (isBlockedResponse(response)) {
    console.error(
      JSON.stringify({
        message: 'upstream request blocked',
        ...requestIdLogFields(),
        path,
        status: response.status,
      }),
    )
    throw new UpstreamError(
      'UPSTREAM_BLOCKED',
      `Upstream rejected the request (HTTP ${response.status})`,
      {
        status: response.status,
        retryable: false,
      },
    )
  }

  if (!response.ok) {
    let proxyError: string | null = null
    if (proxy && response.status >= 500) {
      try {
        const text = await response.text()
        proxyError = text.slice(0, 140)
      } catch {
        proxyError = null
      }
    }
    console.error(
      JSON.stringify({
        message: 'upstream http error',
        ...requestIdLogFields(),
        path,
        mode,
        status: response.status,
        ...(proxyError ? { proxyError } : {}),
      }),
    )
    throw new UpstreamError('UPSTREAM_HTTP', `Upstream responded with HTTP ${response.status}`, {
      status: response.status,
      retryable: response.status >= 500 || response.status === 429,
    })
  }

  let json: unknown
  try {
    json = await response.json()
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'upstream returned invalid json',
        ...requestIdLogFields(),
        path,
      }),
    )
    throw new UpstreamError('UPSTREAM_BAD_RESPONSE', 'Upstream returned invalid JSON', {
      cause: error,
    })
  }

  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    console.error(
      JSON.stringify({
        message: 'upstream schema mismatch',
        ...requestIdLogFields(),
        path,
        issues: parsed.error.issues
          .slice(0, 4)
          .map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
      }),
    )
    throw new UpstreamError('UPSTREAM_BAD_RESPONSE', 'Upstream response shape changed', {
      retryable: false,
      cause: parsed.error,
    })
  }

  return parsed.data
}

export function assertApiOk(
  envelope: { status?: boolean | null; errorCode?: number | null; message?: string | null },
  path: string,
): void {
  if (envelope.status === false) {
    console.error(
      JSON.stringify({
        message: 'upstream api error',
        ...requestIdLogFields(),
        path,
        errorCode: envelope.errorCode ?? null,
      }),
    )
    throw new UpstreamError(
      'UPSTREAM_API_ERROR',
      envelope.message || 'Upstream returned an error',
      {
        retryable: true,
      },
    )
  }
}

export interface UpstreamJsonResult<T> {
  status: number
  data: T
}

export interface UpstreamJsonCallOptions<T> {
  method: 'GET' | 'POST'
  path: string
  schema: z.ZodType<T>
  query?: Record<string, QueryValue>
  form?: Record<string, string>
  timeoutMs?: number
}

/**
 * Account/write transport: calls the Reklama5 API with GET or a
 * URL-encoded form POST and returns the parsed envelope for any HTTP status
 * below 500, so callers can map upstream 400/401/403 business errors without
 * leaking bodies or URLs into logs. Never logs query strings or form data.
 */
export async function callUpstreamJson<T>(
  options: UpstreamJsonCallOptions<T>,
): Promise<UpstreamJsonResult<T>> {
  const { method, path, schema, timeoutMs = UPSTREAM_TIMEOUT_MS } = options
  const url = buildUpstreamUrl(path, options.query)
  const body = method === 'POST' ? new URLSearchParams(options.form ?? {}).toString() : undefined
  const runtimeEnv = await getRuntimeEnv()
  const proxy =
    runtimeEnv?.UPSTREAM_TRANSPORT === 'proxy' && runtimeEnv.REKLAMA5_PROXY
      ? runtimeEnv.REKLAMA5_PROXY
      : null
  const mode = proxy ? 'proxy' : 'direct'
  let response: Response

  try {
    if (proxy) {
      const proxyUrl = `https://proxy.internal/fetch?url=${encodeURIComponent(url)}`
      const headers: Record<string, string> = {
        'x-proxy-token': runtimeEnv?.UPSTREAM_PROXY_TOKEN ?? '',
      }
      if (body !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded'
      const proxyRequest = new Request(proxyUrl, {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      })
      response = await proxy.getByName('reklama5').fetch(proxyRequest)
    } else {
      const headers: Record<string, string> = { ...DIRECT_HEADERS }
      if (body !== undefined) headers['Content-Type'] = 'application/x-www-form-urlencoded'
      response = await fetch(url, {
        method,
        headers,
        ...(body === undefined ? {} : { body }),
        signal: AbortSignal.timeout(timeoutMs),
      })
    }
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    const code = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK'
    console.error(
      JSON.stringify({
        message: 'upstream fetch failed',
        ...requestIdLogFields(),
        path,
        mode,
        code,
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    throw new UpstreamError(
      code,
      isTimeout ? 'Upstream request timed out' : 'Upstream network error',
      {
        cause: error,
      },
    )
  }

  if (isBlockedResponse(response)) {
    console.error(
      JSON.stringify({
        message: 'upstream request blocked',
        ...requestIdLogFields(),
        path,
        status: response.status,
      }),
    )
    throw new UpstreamError(
      'UPSTREAM_BLOCKED',
      `Upstream rejected the request (HTTP ${response.status})`,
      {
        status: response.status,
        retryable: false,
      },
    )
  }

  if (response.status >= 500) {
    console.error(
      JSON.stringify({
        message: 'upstream http error',
        ...requestIdLogFields(),
        path,
        mode,
        status: response.status,
      }),
    )
    throw new UpstreamError('UPSTREAM_HTTP', `Upstream responded with HTTP ${response.status}`, {
      status: response.status,
      retryable: response.status >= 500 || response.status === 429,
    })
  }

  let json: unknown
  try {
    json = await response.json()
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'upstream returned invalid json',
        ...requestIdLogFields(),
        path,
      }),
    )
    throw new UpstreamError('UPSTREAM_BAD_RESPONSE', 'Upstream returned invalid JSON', {
      cause: error,
    })
  }

  const parsed = schema.safeParse(json)
  if (!parsed.success) {
    console.error(
      JSON.stringify({
        message: 'upstream schema mismatch',
        ...requestIdLogFields(),
        path,
        issues: parsed.error.issues
          .slice(0, 4)
          .map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
      }),
    )
    throw new UpstreamError('UPSTREAM_BAD_RESPONSE', 'Upstream response shape changed', {
      retryable: false,
      cause: parsed.error,
    })
  }

  return { status: response.status, data: parsed.data }
}

export const UPLOAD_URL = 'https://m.reklama5.mk/PlaceAd/apiUploadFiles'
const UPLOAD_TIMEOUT_MS = 20_000

/**
 * Uploads one image to the configured Reklama5 upload endpoint. This is the only
 * absolute URL allowed outside `/apiWeb/`; the container proxy allowlists the
 * exact host and path. Returns the raw status/text body (upstream replies with
 * a plain-text generated filename on success).
 */
export async function uploadUpstreamImage(
  form: FormData,
): Promise<{ status: number; text: string }> {
  const runtimeEnv = await getRuntimeEnv()
  const proxy =
    runtimeEnv?.UPSTREAM_TRANSPORT === 'proxy' && runtimeEnv.REKLAMA5_PROXY
      ? runtimeEnv.REKLAMA5_PROXY
      : null
  const mode = proxy ? 'proxy' : 'direct'
  let response: Response
  try {
    if (proxy) {
      const proxyUrl = `https://proxy.internal/fetch?url=${encodeURIComponent(UPLOAD_URL)}`
      const proxyRequest = new Request(proxyUrl, {
        method: 'POST',
        headers: { 'x-proxy-token': runtimeEnv?.UPSTREAM_PROXY_TOKEN ?? '' },
        body: form,
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      })
      response = await proxy.getByName('reklama5').fetch(proxyRequest)
    } else {
      response = await fetch(UPLOAD_URL, {
        method: 'POST',
        headers: { 'User-Agent': DIRECT_HEADERS['User-Agent'], Accept: '*/*' },
        body: form,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      })
    }
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    const code = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK'
    console.error(
      JSON.stringify({
        message: 'upstream upload failed',
        ...requestIdLogFields(),
        path: '/PlaceAd/apiUploadFiles',
        mode,
        code,
      }),
    )
    throw new UpstreamError(
      code,
      isTimeout ? 'Upstream upload timed out' : 'Upstream network error',
      {
        cause: error,
      },
    )
  }
  if (isBlockedResponse(response)) {
    console.error(
      JSON.stringify({
        message: 'upstream request blocked',
        ...requestIdLogFields(),
        path: '/PlaceAd/apiUploadFiles',
        status: response.status,
      }),
    )
    throw new UpstreamError(
      'UPSTREAM_BLOCKED',
      `Upstream rejected the upload (HTTP ${response.status})`,
      {
        status: response.status,
        retryable: false,
      },
    )
  }
  const text = await response.text()
  return { status: response.status, text: text.slice(0, 500) }
}
