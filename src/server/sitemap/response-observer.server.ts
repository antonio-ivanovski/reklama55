import { isNoindexObservableSitemapPath } from '#/server/api/sitemap'
import { currentRequestId, isHtmlResponse } from '#/server/security.server'

import {
  recordCanonicalAdObservation,
  recordNoindexObservation,
  type CanonicalAdLocale,
  type SitemapObservationOptions,
} from './observations.server'

export const ROBOTS_HEAD_SCAN_MAX_BYTES = 65_536

export type RobotsObservation = 'index' | 'noindex' | 'unknown'

export interface ObservedSitemapResponse {
  response: Response
  task: Promise<void> | null
}

export interface CanonicalAdPath {
  locale: CanonicalAdLocale
  id: number
}

function logObserverFailure(scope: string, error: unknown): void {
  const errorName = error instanceof Error ? (error.name || 'Error').slice(0, 80) : 'UnknownError'
  const requestId = currentRequestId()
  console.error(
    JSON.stringify({
      message: 'sitemap response observation failed',
      ...(requestId ? { requestId } : {}),
      scope,
      errorName,
    }),
  )
}

function caughtTask(task: Promise<unknown> | null, scope: string): Promise<void> | null {
  if (!task) return null
  return task.then(() => undefined).catch((error: unknown) => logObserverFailure(scope, error))
}

const CANONICAL_AD_PATH = /^\/(mk|en)\/ad\/([1-9]\d{0,9})$/

/** Parses only exact queryless canonical ad page paths. */
export function parseCanonicalAdPath(pathname: string): CanonicalAdPath | null {
  const match = CANONICAL_AD_PATH.exec(pathname)
  if (!match) return null
  const locale = match[1] === 'en' ? 'en' : 'mk'
  const id = Number(match[2])
  if (!Number.isSafeInteger(id) || id <= 0) return null
  return { locale, id }
}

function readHtmlAttribute(tag: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>]+))`, 'i')
  const match = pattern.exec(tag)
  if (!match) return null
  return match[1] ?? match[2] ?? match[3] ?? null
}

/** Extracts the first `<meta name="robots" content="…">` content from HTML. */
export function findRobotsMetaContent(html: string): string | null {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0]
    if ((readHtmlAttribute(tag, 'name') ?? '').trim().toLowerCase() !== 'robots') continue
    const content = readHtmlAttribute(tag, 'content')
    if (content !== null) return content
  }
  return null
}

function classifyHeadPrefix(prefix: string): RobotsObservation | null {
  const headEnd = /<\/head\s*>/i.exec(prefix)
  const head = headEnd ? prefix.slice(0, headEnd.index) : prefix
  const robots = findRobotsMetaContent(head)
  if (robots !== null) return /noindex/i.test(robots) ? 'noindex' : 'index'
  if (headEnd) return 'index'
  return null
}

/**
 * Streams a response through unchanged while inspecting at most the first
 * 64 KiB (typically just `<head>`) for a robots meta directive. The full body
 * is never buffered and chunks are enqueued to the client as-is.
 */
export function observeResponseRobots(
  response: Response,
  maxBytes: number = ROBOTS_HEAD_SCAN_MAX_BYTES,
): { response: Response; result: Promise<RobotsObservation> } {
  if (!response.body) {
    return { response, result: Promise.resolve('unknown') }
  }

  const reader = response.body.getReader()
  const limit = Math.max(0, Math.trunc(maxBytes))
  let buffer = new Uint8Array(0)
  let settled = false
  let resolveResult!: (value: RobotsObservation) => void
  const result = new Promise<RobotsObservation>((resolve) => {
    resolveResult = resolve
  })

  const settle = (value: RobotsObservation): void => {
    if (settled) return
    settled = true
    buffer = new Uint8Array(0)
    resolveResult(value)
  }

  const inspect = (): void => {
    if (settled || buffer.byteLength === 0) return
    const prefix = new TextDecoder('utf-8', { fatal: false }).decode(buffer)
    const classified = classifyHeadPrefix(prefix)
    if (classified !== null) {
      settle(classified)
      return
    }
    if (buffer.byteLength >= limit) settle('unknown')
  }

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          settle('unknown')
          controller.close()
          return
        }
        controller.enqueue(value)
        if (settled || !value || value.byteLength === 0) return
        const remaining = limit - buffer.byteLength
        if (remaining > 0) {
          const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value
          const next = new Uint8Array(buffer.byteLength + slice.byteLength)
          next.set(buffer)
          next.set(slice, buffer.byteLength)
          buffer = next
        }
        inspect()
        if (!settled && buffer.byteLength >= limit) settle('unknown')
      } catch (error) {
        settle('unknown')
        controller.error(error)
      }
    },
    async cancel(reason) {
      settle('unknown')
      await reader.cancel(reason).catch(() => undefined)
    },
  })

  return {
    response: new Response(stream, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
    }),
    result,
  }
}

/**
 * Observes completed Worker HTML responses for the bounded sitemap stores.
 *
 * - Canonical ad GET 200 responses add the public numeric id; confirmed 404
 *   responses remove it. Nothing is inferred from request headers or bodies.
 * - Known static sitemap pages are scanned via the streaming head-only robots
 *   observer above; the response body is passed through without buffering.
 * - The returned task is already caught and safe to pass to `ctx.waitUntil`.
 */
export function observeSitemapResponse(
  request: Request,
  url: URL,
  response: Response,
  env: Pick<Env, 'DB' | 'INDEXNOW_KEY'> | undefined,
  options: SitemapObservationOptions = {},
): ObservedSitemapResponse {
  if (request.method !== 'GET' || url.search) return { response, task: null }

  const adPath = parseCanonicalAdPath(url.pathname)
  if (adPath) {
    if (!isHtmlResponse(response)) return { response, task: null }
    if (response.status !== 200 && response.status !== 404) return { response, task: null }
    const now = options.now ?? Date.now()
    const task = recordCanonicalAdObservation(
      env,
      {
        locale: adPath.locale,
        id: adPath.id,
        outcome: response.status === 200 ? 'seen' : 'missing',
      },
      { ...options, now },
    )
    return { response, task: caughtTask(task, 'ad') }
  }

  if (!isNoindexObservableSitemapPath(url.pathname)) return { response, task: null }
  if (response.status !== 200 || !isHtmlResponse(response) || !response.body) {
    return { response, task: null }
  }

  const now = options.now ?? Date.now()
  const observed = observeResponseRobots(response)
  const task = observed.result.then((robots) => {
    if (robots === 'unknown') return undefined
    return recordNoindexObservation(env, url.pathname, robots, { ...options, now })
  })
  return { response: observed.response, task: caughtTask(task, 'static') }
}
