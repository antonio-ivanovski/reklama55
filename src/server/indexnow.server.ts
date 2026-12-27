import { SITE_URL } from '#/lib/seo'
import { currentRequestId } from '#/server/security.server'

import { isKnownStaticSitemapPath } from './api/sitemap'

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
export const INDEXNOW_KEY_MIN_LENGTH = 8
export const INDEXNOW_KEY_MAX_LENGTH = 128
export const INDEXNOW_KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/
export const INDEXNOW_COOLDOWN_MS = 60_000
export const INDEXNOW_DEDUPE_MS = 24 * 60 * 60 * 1000
export const INDEXNOW_DEDUPE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
export const INDEXNOW_TIMEOUT_MS = 5_000
export const INDEXNOW_MAX_URLS = 20

const AD_PATH_PATTERN = /^\/(?:mk|en)\/ad\/[1-9]\d{0,9}$/
const RESERVED_HOST_SUFFIXES = ['.example', '.example.com', '.localhost', '.invalid', '.test']
const RESERVED_HOSTS = new Set(['example.com', 'localhost', '127.0.0.1', '::1', '[::1]'])

export interface IndexNowConfig {
  origin: string
  host: string
  key: string
  keyFileName: string
  keyLocation: string
}

export type IndexNowResult =
  | 'submitted'
  | 'disabled'
  | 'invalid'
  | 'deduped'
  | 'throttled'
  | 'unavailable'
  | 'failed'

export interface IndexNowNotifyOptions {
  canonicalOrigin?: string
  now?: number
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
  cooldownMs?: number
  dedupeMs?: number
  timeoutMs?: number
}

export interface IndexNowPayload {
  host: string
  key: string
  keyLocation: string
  urlList: string[]
}

function safeErrorFields(error: unknown): { errorName: string; errorCode?: string } {
  if (error instanceof Error) {
    const errorName = (error.name || 'Error').slice(0, 80)
    if ('code' in error && typeof error.code === 'string') {
      return { errorName, errorCode: error.code.slice(0, 80) }
    }
    return { errorName }
  }
  return { errorName: 'UnknownError' }
}

function logIndexNowFailure(scope: string, error?: unknown, extra: { status?: number } = {}): void {
  const requestId = currentRequestId()
  console.error(
    JSON.stringify({
      message: 'indexnow request failed',
      ...(requestId ? { requestId } : {}),
      scope,
      ...(extra.status !== undefined ? { status: extra.status } : {}),
      ...(error !== undefined ? safeErrorFields(error) : {}),
    }),
  )
}

/**
 * Strictly validates the fixed build-time production origin used for IndexNow.
 * Request hosts/headers are never used; placeholders, loopback/local hosts,
 * credentials, non-default ports, paths, queries and fragments are rejected.
 */
export function verifiedCanonicalProductionOrigin(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password || url.port) return null
  if (url.pathname !== '/' || url.search || url.hash) return null
  const host = url.hostname.toLowerCase()
  if (!host || !host.includes('.') || RESERVED_HOSTS.has(host)) return null
  if (RESERVED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null
  return url.origin
}

/** IndexNow is opt-in through the server-only key and a verified fixed canonical origin. */
export function resolveIndexNowConfig(
  env: Pick<Env, 'INDEXNOW_KEY'> | undefined,
  canonicalOrigin: string | undefined = SITE_URL,
): IndexNowConfig | null {
  const rawKey = typeof env?.INDEXNOW_KEY === 'string' ? env.INDEXNOW_KEY.trim() : ''
  if (!INDEXNOW_KEY_PATTERN.test(rawKey)) return null
  const origin = verifiedCanonicalProductionOrigin(canonicalOrigin)
  if (!origin) return null
  const host = new URL(origin).hostname
  return {
    origin,
    host,
    key: rawKey,
    keyFileName: `${rawKey}.txt`,
    keyLocation: `${origin}/${rawKey}.txt`,
  }
}

/** Whether a relative public path may be submitted to IndexNow. */
export function isIndexNowPathAllowed(path: string | null | undefined): boolean {
  if (typeof path !== 'string' || path.length === 0 || path.length > 300) return false
  if (!path.startsWith('/') || path.startsWith('//')) return false
  if (AD_PATH_PATTERN.test(path)) return true
  return isKnownStaticSitemapPath(path)
}

export function buildIndexNowPayload(
  config: IndexNowConfig,
  paths: readonly string[],
  maxUrls: number = INDEXNOW_MAX_URLS,
): IndexNowPayload | null {
  const urls: string[] = []
  const seen = new Set<string>()
  const cap = Math.max(1, Math.min(INDEXNOW_MAX_URLS, Math.trunc(maxUrls)))
  for (const path of paths) {
    if (urls.length >= cap) break
    if (!isIndexNowPathAllowed(path) || seen.has(path)) continue
    seen.add(path)
    urls.push(`${config.origin}${path}`)
  }
  if (urls.length === 0) return null
  return {
    host: config.host,
    key: config.key,
    keyLocation: config.keyLocation,
    urlList: urls,
  }
}

function d1Changes(result: D1Result): number {
  const meta: unknown = result.meta
  if (typeof meta === 'object' && meta !== null && 'changes' in meta) {
    const changes = meta.changes
    return typeof changes === 'number' && Number.isFinite(changes) ? changes : 0
  }
  return 0
}

function keyFileNotFound(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/** Path recognised by the Worker entry for the configured key file only. */
export function isIndexNowKeyFilePath(
  pathname: string,
  env: Pick<Env, 'INDEXNOW_KEY'> | undefined,
  canonicalOrigin: string | undefined = SITE_URL,
): boolean {
  if (!pathname.endsWith('.txt')) return false
  const config = resolveIndexNowConfig(env, canonicalOrigin)
  return config !== null && pathname === `/${config.keyFileName}`
}

/**
 * Serves the IndexNow key file only on the fixed canonical production origin.
 * Wrong hosts/queries return 404 without revealing whether a key is configured.
 */
export function handleIndexNowKeyFileRequest(
  request: Request,
  url: URL,
  env: Pick<Env, 'INDEXNOW_KEY'> | undefined,
  canonicalOrigin: string | undefined = SITE_URL,
): Response | null {
  const config = resolveIndexNowConfig(env, canonicalOrigin)
  if (!config || url.pathname !== `/${config.keyFileName}`) return null
  if (url.origin !== config.origin || url.search) return keyFileNotFound()
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    })
  }
  return new Response(request.method === 'HEAD' ? null : config.key, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  })
}

/**
 * Submits actual, deduped sitemap changes to IndexNow when explicitly enabled.
 *
 * - Only generated canonical paths are accepted; origin/host/keyLocation come
 *   from the verified build-time origin, never from request headers.
 * - D1 enforces a per-URL dedupe window and a single global cooldown claim, so
 *   repeated or concurrent page views cannot replay or amplify submissions.
 * - No response body is read; timeouts, redirects and missing bindings fail
 *   soft without logging paths, keys or payloads.
 */
export async function notifyIndexNowChange(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'>,
  paths: readonly string[],
  options: IndexNowNotifyOptions = {},
): Promise<IndexNowResult> {
  const config = resolveIndexNowConfig(env, options.canonicalOrigin)
  if (!config) return 'disabled'
  const payload = buildIndexNowPayload(config, paths)
  if (!payload) return 'invalid'

  const db = env.DB as D1Database | undefined
  if (!db) return 'unavailable'

  const now = options.now ?? Date.now()
  const dedupeMs = options.dedupeMs ?? INDEXNOW_DEDUPE_MS
  const cooldownMs = options.cooldownMs ?? INDEXNOW_COOLDOWN_MS
  const timeoutMs = options.timeoutMs ?? INDEXNOW_TIMEOUT_MS

  let pending: string[]
  try {
    const checks = await Promise.all(
      payload.urlList.map((url) =>
        db
          .prepare('SELECT last_submitted_at FROM indexnow_dedupe WHERE url = ?')
          .bind(url)
          .first<{ last_submitted_at: number }>(),
      ),
    )
    pending = payload.urlList.filter((_, index) => {
      const row = checks[index]
      if (!row || typeof row.last_submitted_at !== 'number') return true
      return now - row.last_submitted_at >= dedupeMs
    })
  } catch (error) {
    logIndexNowFailure('dedupe', error)
    return 'unavailable'
  }
  if (pending.length === 0) return 'deduped'

  try {
    const claim = await db
      .prepare(
        `INSERT INTO indexnow_state (key, value, updated_at)
         VALUES ('last_submission_at', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
         WHERE CAST(indexnow_state.value AS INTEGER) <= ?`,
      )
      .bind(String(now), now, now - cooldownMs)
      .run()
    if (d1Changes(claim) <= 0) return 'throttled'
  } catch (error) {
    logIndexNowFailure('cooldown', error)
    return 'unavailable'
  }

  const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> =
    options.fetchImpl ?? ((input, init) => fetch(input, init))
  try {
    const response = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'reklama55-indexnow/1.0',
      },
      body: JSON.stringify({
        host: config.host,
        key: config.key,
        keyLocation: config.keyLocation,
        urlList: pending,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const ok = response.status >= 200 && response.status < 300
    await response.body?.cancel().catch(() => undefined)
    if (!ok) {
      logIndexNowFailure('submit', undefined, { status: response.status })
      return 'failed'
    }
  } catch (error) {
    logIndexNowFailure('submit', error)
    return 'failed'
  }

  try {
    for (const url of pending) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded (max 20) sequential dedupe writes after one submission
      await db
        .prepare(
          `INSERT INTO indexnow_dedupe (url, last_submitted_at)
           VALUES (?, ?)
           ON CONFLICT(url) DO UPDATE SET last_submitted_at = excluded.last_submitted_at`,
        )
        .bind(url, now)
        .run()
    }
    await db
      .prepare(
        `DELETE FROM indexnow_dedupe
         WHERE url IN (
           SELECT url FROM indexnow_dedupe WHERE last_submitted_at <= ? LIMIT 200
         )`,
      )
      .bind(now - Math.max(dedupeMs, INDEXNOW_DEDUPE_RETENTION_MS))
      .run()
  } catch (error) {
    logIndexNowFailure('dedupe-write', error)
  }
  return 'submitted'
}
