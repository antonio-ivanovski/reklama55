import type { ReactNode } from 'react'

import type { AdDetail, Locale } from '#/lib/domain'

import { fetchOgPhoto, pickAdPhotoUrl, type OgPhotoAsset } from './photo.server'
import {
  OG_ERROR_CACHE_CONTROL,
  OG_FALLBACK_CACHE_CONTROL,
  cacheControlForRoute,
  ogCacheKey,
  parseOgRoute,
  type OgRoute,
} from './routes'
import {
  buildAdCardElement,
  buildBrandCardElement,
  buildCategoryCardElement,
  buildStaticCardElement,
} from './templates'

export interface OgHandlerDeps {
  getAdById: (id: number) => Promise<AdDetail | null>
  renderCard: (element: ReactNode) => Promise<Uint8Array>
  fallbackPng: (locale: Locale) => Uint8Array
  fetchPhoto?: (url: string) => Promise<OgPhotoAsset | null>
  logError?: (entry: Record<string, unknown>) => void
  getCache?: () => Cache | null
}

type CacheStorageWithDefault = CacheStorage & { default?: Cache }

function defaultEdgeCache(): Cache | null {
  const storage = (globalThis as { caches?: CacheStorageWithDefault }).caches
  return storage?.default ?? null
}

function defaultLogError(entry: Record<string, unknown>): void {
  console.error(JSON.stringify(entry))
}

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown'
}

function routeLogContext(route: OgRoute): Record<string, unknown> {
  switch (route.type) {
    case 'page':
      return { cardKind: route.page, locale: route.locale }
    case 'category':
      return { cardKind: 'category', locale: route.locale, slug: route.slug }
    case 'brand':
      return { cardKind: 'brand', locale: route.locale, slug: route.slug }
    case 'ad':
      return { cardKind: 'ad', locale: route.locale, adId: route.adId }
  }
}

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function imageResponse(bytes: Uint8Array, cacheControl: string, isHead: boolean): Response {
  return new Response(isHead ? null : exactArrayBuffer(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': cacheControl,
    },
  })
}

function textResponse(
  status: number,
  body: string,
  options: { isHead?: boolean; cacheControl: string; extraHeaders?: Record<string, string> },
): Response {
  const encodedLength = new TextEncoder().encode(body).byteLength
  return new Response(options.isHead ? null : body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': String(encodedLength),
      'Cache-Control': options.cacheControl,
      ...options.extraHeaders,
    },
  })
}

async function readCachedCard(cache: Cache | null, cacheKey: string): Promise<Uint8Array | null> {
  if (!cache) return null
  try {
    const hit = await cache.match(new Request(cacheKey))
    if (!hit) return null
    const bytes = new Uint8Array(await hit.arrayBuffer())
    return isPngBytes(bytes) ? bytes : null
  } catch {
    return null
  }
}

/**
 * Creates the `/og/*` request handler with injectable rendering/upstream/photo
 * dependencies so unit tests can exercise fallbacks without WASM or network.
 */
export function createOgRequestHandler(
  deps: OgHandlerDeps,
): (request: Request, url: URL) => Promise<Response> {
  const logError = deps.logError ?? defaultLogError
  const fetchPhoto = deps.fetchPhoto ?? ((url: string) => fetchOgPhoto(url))
  const getCache = deps.getCache ?? defaultEdgeCache

  function serveFallback(
    locale: Locale,
    isHead: boolean,
    reason: string,
    context: Record<string, unknown>,
    failure?: string,
  ): Response {
    logError({
      message: 'og card fallback',
      reason,
      locale,
      ...context,
      ...(failure ? { error: failure } : {}),
    })
    try {
      const bytes = deps.fallbackPng(locale)
      if (!isPngBytes(bytes)) throw new Error('invalid fallback PNG')
      return imageResponse(bytes, OG_FALLBACK_CACHE_CONTROL, isHead)
    } catch (error) {
      logError({
        message: 'og fallback unavailable',
        locale,
        error: errorName(error),
      })
      return textResponse(500, 'Internal Server Error', {
        isHead,
        cacheControl: OG_ERROR_CACHE_CONTROL,
      })
    }
  }

  return async function handleOgRequest(request: Request, url: URL): Promise<Response> {
    const method = request.method.toUpperCase()
    const isHead = method === 'HEAD'
    if (method !== 'GET' && method !== 'HEAD') {
      return textResponse(405, 'Method Not Allowed', {
        cacheControl: OG_ERROR_CACHE_CONTROL,
        extraHeaders: { Allow: 'GET, HEAD' },
      })
    }

    const route = parseOgRoute(url.pathname)
    if (!route) {
      return textResponse(404, 'Not Found', { isHead, cacheControl: OG_ERROR_CACHE_CONTROL })
    }

    const cache = getCache()
    const cacheKey = ogCacheKey(route)
    const cached = await readCachedCard(cache, cacheKey)
    if (cached) {
      return imageResponse(cached, cacheControlForRoute(route), isHead)
    }

    const context = routeLogContext(route)

    if (route.type === 'ad') {
      let ad: AdDetail | null
      try {
        ad = await deps.getAdById(route.adId)
      } catch (error) {
        return serveFallback(route.locale, isHead, 'ad_lookup_failed', context, errorName(error))
      }
      if (!ad) {
        return serveFallback(route.locale, isHead, 'ad_not_found', context)
      }

      let photo: OgPhotoAsset | null = null
      const photoUrl = pickAdPhotoUrl(ad)
      if (photoUrl) {
        try {
          photo = await fetchPhoto(photoUrl)
        } catch {
          photo = null
        }
      }

      let bytes: Uint8Array
      try {
        const element = buildAdCardElement(ad, route.locale, photo?.dataUri ?? null)
        bytes = await deps.renderCard(element)
      } catch (error) {
        return serveFallback(route.locale, isHead, 'render_failed', context, errorName(error))
      }
      if (!isPngBytes(bytes)) {
        return serveFallback(route.locale, isHead, 'render_invalid', context)
      }

      const cacheControl = cacheControlForRoute(route)
      if (method === 'GET' && cache) {
        try {
          await cache.put(new Request(cacheKey), imageResponse(bytes, cacheControl, false))
        } catch {
          // Caching is best-effort.
        }
      }
      return imageResponse(bytes, cacheControl, isHead)
    }

    let element: ReactNode
    if (route.type === 'page') {
      element = buildStaticCardElement(route.page, route.locale)
    } else if (route.type === 'category') {
      element = buildCategoryCardElement(route.category, route.locale)
    } else {
      element = buildBrandCardElement(route.brand, route.locale)
    }

    let bytes: Uint8Array
    try {
      bytes = await deps.renderCard(element)
    } catch (error) {
      return serveFallback(route.locale, isHead, 'render_failed', context, errorName(error))
    }
    if (!isPngBytes(bytes)) {
      return serveFallback(route.locale, isHead, 'render_invalid', context)
    }

    const cacheControl = cacheControlForRoute(route)
    if (method === 'GET' && cache) {
      try {
        await cache.put(new Request(cacheKey), imageResponse(bytes, cacheControl, false))
      } catch {
        // Caching is best-effort.
      }
    }
    return imageResponse(bytes, cacheControl, isHead)
  }
}
