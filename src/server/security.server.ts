import { AsyncLocalStorage } from 'node:async_hooks'

import { UMAMI_ORIGIN } from '#/lib/analytics'

export const RATE_LIMIT_WINDOW_SECONDS = 60
const MAX_CLIENT_KEY_LENGTH = 64
/** Internal request header carrying the Worker-generated request id downstream. */
export const TRUSTED_REQUEST_ID_HEADER = 'x-r5-request-id'
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const requestIdContext = new AsyncLocalStorage<string>()

/**
 * Clones an inbound request with a server-generated tracing id. Any
 * client-supplied tracing headers are stripped or overwritten so callers can
 * never control request-scoped logs, including when a request is re-dispatched.
 */
export function withTrustedRequestId(request: Request, requestId: string): Request {
  const headers = new Headers(request.headers)
  headers.delete('x-request-id')
  headers.delete(TRUSTED_REQUEST_ID_HEADER)
  headers.set(TRUSTED_REQUEST_ID_HEADER, requestId)
  const next = new Request(request, { headers })
  // Some runtimes strip forbidden request headers (e.g. Origin) when cloning;
  // restore the exact sanitized set while keeping the new request mutable.
  for (const [name, value] of headers) {
    if (next.headers.get(name) !== value) next.headers.set(name, value)
  }
  return next
}

/** Runs one request's work with a request-scoped tracing id for logs that have no Request. */
export function runWithRequestId<T>(requestId: string, callback: () => T): T {
  return requestIdContext.run(requestId, callback)
}

/** Returns the active request-scoped tracing id, when work is running inside a request. */
export function currentRequestId(): string | undefined {
  return requestIdContext.getStore()
}

/**
 * Returns the trusted request id for logs/headers. Production requests get the
 * Worker-generated id via request context or the server-injected header;
 * direct handler invocations in tests fall back to a fresh UUID. Incoming
 * client headers such as `X-Request-Id` are never consulted.
 */
export function getRequestId(request?: Request): string {
  const active = requestIdContext.getStore()
  if (active) return active
  const injected = request?.headers.get(TRUSTED_REQUEST_ID_HEADER)
  if (injected && REQUEST_ID_PATTERN.test(injected)) return injected
  return crypto.randomUUID()
}

export type RateLimitBucket = 'api' | 'mcp' | 'account' | 'og'
export type AuthRateLimitScope =
  | 'login'
  | 'register'
  | 'password'
  | 'upload'
  | 'draft'
  | 'recrawl'
  | 'write'
export type AgentRateLimitScope = 'chat' | 'delegation' | 'draft' | 'images'

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface RateLimitEnv {
  RATE_LIMITER?: RateLimitBinding
  AUTH_RATE_LIMITER?: RateLimitBinding
  AGENT_RATE_LIMITER?: RateLimitBinding
}

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds?: number
  unavailable?: boolean
}

/**
 * Maps a request path to its rate-limit bucket. Only the public API (`/api/v1/*`)
 * and MCP (`/mcp`) are limited; discovery docs (`/llms.txt`, `/openapi.json`,
 * `/robots.txt`, `/sitemap.xml`) stay open for crawlers and tooling.
 */
export function getRateLimitBucket(pathname: string): RateLimitBucket | null {
  if (pathname === '/api/notifications/unsubscribe') return 'account'
  if (pathname === '/mcp') return 'mcp'
  // Account BFF routes use their own auth limiter; never expose them as public API.
  if (pathname === '/api/v1/account' || pathname.startsWith('/api/v1/account/')) return null
  if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) return 'api'
  return null
}

export function getClientIp(request: Request): string {
  const header = request.headers.get('cf-connecting-ip')?.trim()
  if (!header) return 'local'
  return header.slice(0, MAX_CLIENT_KEY_LENGTH)
}

export function rateLimitKey(bucket: RateLimitBucket, clientIp: string): string {
  return `rate:${bucket}:${clientIp}`
}

/**
 * Checks the Workers Rate Limiting binding. Missing binding (local dev/tests)
 * allows the request. Binding errors fail open and are logged, since these are
 * public read-only surfaces and an outage of the limiter should not take the
 * API down.
 */
export async function checkRateLimit(
  env: RateLimitEnv | undefined,
  key: string,
  requestId?: string,
): Promise<RateLimitResult> {
  const limiter = env?.RATE_LIMITER
  if (!limiter || typeof limiter.limit !== 'function') return { allowed: true }
  try {
    const { success } = await limiter.limit({ key })
    if (success) return { allowed: true }
    return { allowed: false, retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS }
  } catch (error) {
    const id = requestId ?? currentRequestId()
    console.error(
      JSON.stringify({
        message: 'rate limit check failed',
        ...(id ? { requestId: id } : {}),
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return { allowed: true }
  }
}

export function authRateLimitKey(scope: AuthRateLimitScope, clientIp: string): string {
  return `auth:${scope}:${clientIp}`
}

export interface AuthRateLimitResult extends RateLimitResult {
  /** True when the limiter binding failed (fail closed for auth/writes). */
  unavailable?: boolean
}

/**
 * Stricter limiter for credential and write endpoints (`AUTH_RATE_LIMITER`,
 * 12/60s per key). Missing binding (local dev/tests without the binding) allows
 * the request; a binding error fails closed so auth/write abuse is not enabled
 * by an outage.
 */
export async function checkAuthRateLimit(
  env: RateLimitEnv | undefined,
  scope: AuthRateLimitScope,
  clientIp: string,
  requestId?: string,
): Promise<AuthRateLimitResult> {
  const limiter = env?.AUTH_RATE_LIMITER
  if (!limiter || typeof limiter.limit !== 'function') return { allowed: true }
  try {
    const { success } = await limiter.limit({ key: authRateLimitKey(scope, clientIp) })
    if (success) return { allowed: true }
    return { allowed: false, retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS }
  } catch (error) {
    const id = requestId ?? currentRequestId()
    console.error(
      JSON.stringify({
        message: 'auth rate limit check failed',
        ...(id ? { requestId: id } : {}),
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return { allowed: false, retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS, unavailable: true }
  }
}

export function agentRateLimitKey(clientIp: string, scope: AgentRateLimitScope = 'chat'): string {
  return `agent:${scope}:${clientIp}`
}

/**
 * Stricter, fail-closed limiter for AI assistant surfaces (`AGENT_RATE_LIMITER`,
 * 20/60s per IP and scope). Missing binding in local dev/tests allows; binding
 * errors deny so a limiter outage cannot turn into uncapped model spending.
 * Chat uses the default `chat` scope; delegation uses its own `delegation` scope.
 */
export async function checkAgentRateLimit(
  env: RateLimitEnv | undefined,
  clientIp: string,
  scope: AgentRateLimitScope = 'chat',
  requestId?: string,
): Promise<RateLimitResult> {
  const limiter = env?.AGENT_RATE_LIMITER
  if (!limiter || typeof limiter.limit !== 'function') return { allowed: true }
  try {
    const { success } = await limiter.limit({ key: agentRateLimitKey(clientIp, scope) })
    if (success) return { allowed: true }
    return { allowed: false, retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS }
  } catch (error) {
    const id = requestId ?? currentRequestId()
    console.error(
      JSON.stringify({
        message: 'agent rate limit check failed',
        ...(id ? { requestId: id } : {}),
        error: error instanceof Error ? error.message : String(error),
      }),
    )
    return { allowed: false, retryAfterSeconds: RATE_LIMIT_WINDOW_SECONDS, unavailable: true }
  }
}

export function rateLimitExceededResponse(retryAfterSeconds: number): Response {
  return new Response(
    JSON.stringify({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Retry shortly.',
        retryable: true,
      },
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))),
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}

export interface SecurityHeaderOptions {
  isProduction: boolean
  isHtml?: boolean
  requestUrl?: string
  /** Public OG image cards must be fetchable by social crawlers. */
  isOgImage?: boolean
}

const FULL_CSP_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://reklama5.mk",
  "img-src 'self' data: https://reklama5.mk https://*.reklama5.mk https://r5.mk https://*.r5.mk",
  "font-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "media-src 'self' https://reklama5.mk https://*.reklama5.mk",
] as const

const NON_HTML_CSP = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ')

export function isLocalHostname(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.localhost')
  )
}

export function isProductionRequestUrl(requestUrl: string | undefined): boolean {
  if (!requestUrl) return true
  try {
    const url = new URL(requestUrl)
    return url.protocol === 'https:' && !isLocalHostname(url.hostname)
  } catch {
    return true
  }
}

/** Public OG card paths may be embedded/fetched cross-origin by social crawlers. */
export function isPublicOgImagePath(pathname: string): boolean {
  return pathname === '/og' || pathname.startsWith('/og/')
}

/**
 * Pure builder for security headers shared by the Worker entry and tests.
 *
 * - Full CSP is used for HTML (and when `isHtml` is unknown); non-HTML
 *   responses (JSON API, plain text, XML) get a locked-down `default-src 'none'` CSP.
 * - Local/dev requests relax `script-src` (Vite HMR needs eval) and allow
 *   WebSocket `connect-src`; production keeps `unsafe-eval` out.
 * - HSTS and `upgrade-insecure-requests` are only emitted for non-local HTTPS
 *   (or production when no request URL is supplied).
 */
export function buildSecurityHeaders(options: SecurityHeaderOptions): Record<string, string> {
  const request = options.requestUrl ? safeUrl(options.requestUrl) : null
  const local = request ? isLocalHostname(request.hostname) : false
  const relax = !options.isProduction || local
  const https = request ? request.protocol === 'https:' : options.isProduction
  const secureProd = !relax && https
  const isHtml = options.isHtml ?? true

  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': options.isOgImage ? 'cross-origin' : 'same-origin',
  }

  if (!isHtml) {
    headers['Content-Security-Policy'] = NON_HTML_CSP
  } else {
    const directives: string[] = [...FULL_CSP_DIRECTIVES]
    directives.push(
      `script-src 'self' 'unsafe-inline'${relax ? " 'unsafe-eval'" : ''} ${UMAMI_ORIGIN}`,
      "style-src 'self' 'unsafe-inline'",
      `connect-src 'self'${relax ? ' ws: wss:' : ''} ${UMAMI_ORIGIN}`,
    )
    if (secureProd) directives.push('upgrade-insecure-requests')
    headers['Content-Security-Policy'] = directives.join('; ')
  }

  if (secureProd) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
  }

  return headers
}

function safeUrl(value: string): URL | null {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

export function isHtmlResponse(response: Response): boolean {
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  return contentType.includes('text/html')
}

/**
 * Clones a response with additional headers, preserving body, status, and
 * existing headers (Content-Type, Cache-Control, Set-Cookie, etc.). Cloning via
 * `new Headers` also works when the incoming response headers are immutable.
 */
export function withSecurityHeaders(response: Response, headers: Record<string, string>): Response {
  const next = new Headers(response.headers)
  for (const [name, value] of Object.entries(headers)) {
    // Signed unsubscribe links must not leak into even same-origin referrers.
    if (name === 'Referrer-Policy' && next.get(name) === 'no-referrer') continue
    next.set(name, value)
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: next,
  })
}

export function applySecurityHeaders(response: Response, options: SecurityHeaderOptions): Response {
  const isHtml = options.isHtml ?? isHtmlResponse(response)
  return withSecurityHeaders(response, buildSecurityHeaders({ ...options, isHtml }))
}

export interface FinalizeResponseOptions {
  requestUrl: string
  requestId: string
  isProduction?: boolean
}

/** Adds security headers plus the tracing request id to a Worker response. */
export function finalizeWorkerResponse(
  response: Response,
  options: FinalizeResponseOptions,
): Response {
  const isProduction = options.isProduction ?? isProductionRequestUrl(options.requestUrl)
  const requestPath = options.requestUrl ? (safeUrl(options.requestUrl)?.pathname ?? '') : ''
  const headers = {
    ...buildSecurityHeaders({
      isProduction,
      isHtml: isHtmlResponse(response),
      requestUrl: options.requestUrl,
      isOgImage: isPublicOgImagePath(requestPath),
    }),
    'X-Request-Id': options.requestId,
  }
  return withSecurityHeaders(response, headers)
}
