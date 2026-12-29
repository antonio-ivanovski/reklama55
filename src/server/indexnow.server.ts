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
export const INDEXNOW_PENDING_MAX = 200
export const INDEXNOW_PENDING_TTL_MS = 7 * 24 * 60 * 60 * 1000

const AD_PATH_PATTERN = /^\/(?:mk|en)\/ad\/[1-9]\d{0,9}$/
const SELLER_PATH_PATTERN = /^\/(?:mk|en)\/seller\/[1-9]\d{0,9}$/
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
  if (AD_PATH_PATTERN.test(path) || SELLER_PATH_PATTERN.test(path)) return true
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

/**
 * Re-validates a stored pending URL against the configured canonical origin
 * and public path allowlist. Returns the canonical URL or null.
 */
function allowedPendingUrl(config: IndexNowConfig, rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 1024) return null
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.origin !== config.origin) return null
  if (url.username || url.password || url.port || url.search || url.hash) return null
  if (!isIndexNowPathAllowed(url.pathname)) return null
  return `${config.origin}${url.pathname}`
}

async function prunePendingIndexNow(db: D1Database, now: number): Promise<void> {
  await db
    .prepare(
      `DELETE FROM indexnow_pending
       WHERE id IN (
         SELECT id FROM indexnow_pending WHERE queued_at <= ? LIMIT 200
       )`,
    )
    .bind(now - INDEXNOW_PENDING_TTL_MS)
    .run()
  await db
    .prepare(
      `DELETE FROM indexnow_pending
       WHERE id IN (
         SELECT id FROM indexnow_pending
         ORDER BY queued_at ASC, id ASC
         LIMIT MAX(0, (SELECT count(*) FROM indexnow_pending) - ?)
       )`,
    )
    .bind(INDEXNOW_PENDING_MAX)
    .run()
}

async function queuePendingIndexNow(
  db: D1Database,
  config: IndexNowConfig,
  urls: readonly string[],
  now: number,
): Promise<void> {
  const allowed: string[] = []
  for (const url of urls) {
    const canonical = allowedPendingUrl(config, url)
    if (canonical) allowed.push(canonical)
  }
  if (allowed.length === 0) return
  try {
    for (const url of allowed) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- bounded (max 20) sequential queue writes after one throttled/failed attempt
      await db
        .prepare(
          `INSERT INTO indexnow_pending (url, queued_at)
           VALUES (?, ?)
           ON CONFLICT(url) DO NOTHING`,
        )
        .bind(url, now)
        .run()
    }
    await prunePendingIndexNow(db, now)
  } catch (error) {
    logIndexNowFailure('pending-queue', error)
  }
}

async function claimSubmissionCooldown(
  db: D1Database,
  now: number,
  cooldownMs: number,
): Promise<boolean> {
  const claim = await db
    .prepare(
      `INSERT INTO indexnow_state (key, value, updated_at)
       VALUES ('last_submission_at', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
       WHERE CAST(indexnow_state.value AS INTEGER) <= ?`,
    )
    .bind(String(now), now, now - cooldownMs)
    .run()
  return d1Changes(claim) > 0
}

async function filterUnsubmittedUrls(
  db: D1Database,
  urls: readonly string[],
  now: number,
  dedupeMs: number,
): Promise<{ available: string[]; deduped: string[] }> {
  const rows = await db
    .prepare(
      `SELECT url FROM indexnow_dedupe WHERE last_submitted_at > ? AND url IN (${urls.map(() => '?').join(',')})`,
    )
    .bind(now - dedupeMs, ...urls)
    .all<{ url: string }>()
  const recent = new Set(rows.results.map((row) => row.url))
  return {
    available: urls.filter((url) => !recent.has(url)),
    deduped: urls.filter((url) => recent.has(url)),
  }
}

async function submitIndexNowUrls(
  config: IndexNowConfig,
  urlList: readonly string[],
  timeoutMs: number,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<boolean> {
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
        urlList,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const ok = response.status >= 200 && response.status < 300
    await response.body?.cancel().catch(() => undefined)
    if (!ok) {
      logIndexNowFailure('submit', undefined, { status: response.status })
      return false
    }
    return true
  } catch (error) {
    logIndexNowFailure('submit', error)
    return false
  }
}

async function recordIndexNowSubmission(
  db: D1Database,
  urls: readonly string[],
  now: number,
  dedupeMs: number,
): Promise<void> {
  try {
    await db
      .prepare(`INSERT INTO indexnow_dedupe (url, last_submitted_at)
       VALUES ${urls.map(() => '(?, ?)').join(',')}
       ON CONFLICT(url) DO UPDATE SET last_submitted_at = excluded.last_submitted_at`)
      .bind(...urls.flatMap((url) => [url, now]))
      .run()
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
 * - Throttled or failed eligible URLs are stored in a bounded D1 pending queue
 *   for later `flushPendingIndexNow` retries (never removed until submitted or
 *   found deduped).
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
    pending = (await filterUnsubmittedUrls(db, payload.urlList, now, dedupeMs)).available
  } catch (error) {
    logIndexNowFailure('dedupe', error)
    return 'unavailable'
  }
  if (pending.length === 0) return 'deduped'

  try {
    const claimed = await claimSubmissionCooldown(db, now, cooldownMs)
    if (!claimed) {
      await queuePendingIndexNow(db, config, pending, now)
      return 'throttled'
    }
  } catch (error) {
    logIndexNowFailure('cooldown', error)
    return 'unavailable'
  }

  const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> =
    options.fetchImpl ?? ((input, init) => fetch(input, init))
  const submitted = await submitIndexNowUrls(config, pending, timeoutMs, fetchImpl)
  if (!submitted) {
    await queuePendingIndexNow(db, config, pending, now)
    return 'failed'
  }

  await recordIndexNowSubmission(db, pending, now, dedupeMs)
  return 'submitted'
}

/**
 * Drains up to one IndexNow batch (20) of the oldest pending eligible URLs.
 *
 * - Returns `disabled` without touching D1 when IndexNow is unconfigured.
 * - Preserves the global submission cooldown; throttled or failed attempts
 *   keep the pending rows for a later call.
 * - Stored URLs are re-validated against the configured origin and path
 *   allowlist; arbitrary hosts and non-allowlisted paths are discarded unsent.
 * - Only submitted or already-deduped rows are removed; expired rows and
 *   excess rows beyond the bounded cap are pruned.
 */
export async function flushPendingIndexNow(
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'>,
  options: IndexNowNotifyOptions = {},
): Promise<IndexNowResult> {
  const config = resolveIndexNowConfig(env, options.canonicalOrigin)
  if (!config) return 'disabled'
  const db = env.DB as D1Database | undefined
  if (!db) return 'unavailable'

  const now = options.now ?? Date.now()
  const dedupeMs = options.dedupeMs ?? INDEXNOW_DEDUPE_MS
  const cooldownMs = options.cooldownMs ?? INDEXNOW_COOLDOWN_MS
  const timeoutMs = options.timeoutMs ?? INDEXNOW_TIMEOUT_MS
  const fetchImpl: (input: string, init?: RequestInit) => Promise<Response> =
    options.fetchImpl ?? ((input, init) => fetch(input, init))

  try {
    // Most observations have nothing to send. Avoid cleanup and per-URL
    // work until the queue is populated and the cooldown has elapsed.
    const state = await db
      .prepare(
        `SELECT (SELECT updated_at FROM indexnow_state WHERE key = 'last_submission_at') AS last FROM indexnow_pending LIMIT 1`,
      )
      .first<{ last: number | null }>()
    if (!state) return 'deduped'
    if (state.last !== null && state.last > now - cooldownMs) return 'throttled'
    await prunePendingIndexNow(db, now)
  } catch (error) {
    logIndexNowFailure('pending-prune', error)
  }

  let rows: Array<{ id: number; url: string }>
  try {
    const result = await db
      .prepare(
        `SELECT id, url FROM indexnow_pending
         WHERE queued_at > ?
         ORDER BY queued_at ASC, id ASC
         LIMIT ?`,
      )
      .bind(now - INDEXNOW_PENDING_TTL_MS, INDEXNOW_MAX_URLS)
      .all<{ id: number; url: string }>()
    rows = (result.results ?? []).filter(
      (row): row is { id: number; url: string } =>
        typeof row?.id === 'number' && Number.isFinite(row.id) && typeof row?.url === 'string',
    )
  } catch (error) {
    logIndexNowFailure('pending-load', error)
    return 'unavailable'
  }

  const eligible: Array<{ id: number; url: string }> = []
  const discardIds: number[] = []
  const seenUrls = new Set<string>()
  for (const row of rows) {
    const canonical = allowedPendingUrl(config, row.url)
    if (!canonical || seenUrls.has(canonical)) {
      discardIds.push(row.id)
      continue
    }
    seenUrls.add(canonical)
    eligible.push({ id: row.id, url: canonical })
  }
  if (discardIds.length > 0) {
    try {
      for (const id of discardIds) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- bounded (max 20) sequential pending discards
        await db.prepare('DELETE FROM indexnow_pending WHERE id = ?').bind(id).run()
      }
    } catch (error) {
      logIndexNowFailure('pending-discard', error)
    }
  }
  if (eligible.length === 0) return 'deduped'

  let available: string[]
  try {
    const filtered = await filterUnsubmittedUrls(
      db,
      eligible.map((row) => row.url),
      now,
      dedupeMs,
    )
    available = filtered.available
    if (filtered.deduped.length > 0) {
      const dedupedSet = new Set(filtered.deduped)
      for (const row of eligible) {
        if (!dedupedSet.has(row.url)) continue
        // oxlint-disable-next-line eslint/no-await-in-loop -- bounded (max 20) sequential dedupe row removals
        await db.prepare('DELETE FROM indexnow_pending WHERE id = ?').bind(row.id).run()
      }
    }
  } catch (error) {
    logIndexNowFailure('dedupe', error)
    return 'unavailable'
  }
  if (available.length === 0) return 'deduped'

  try {
    const claimed = await claimSubmissionCooldown(db, now, cooldownMs)
    if (!claimed) return 'throttled'
  } catch (error) {
    logIndexNowFailure('cooldown', error)
    return 'unavailable'
  }

  const submitted = await submitIndexNowUrls(config, available, timeoutMs, fetchImpl)
  if (!submitted) return 'failed'

  await recordIndexNowSubmission(db, available, now, dedupeMs)
  try {
    await db
      .prepare(`DELETE FROM indexnow_pending WHERE url IN (${available.map(() => '?').join(',')})`)
      .bind(...available)
      .run()
  } catch (error) {
    logIndexNowFailure('pending-remove', error)
  }
  return 'submitted'
}
