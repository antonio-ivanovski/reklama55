import type { ReactNode } from 'react'

import type { BrandHubSeed } from '#/lib/brand-hubs'
import type { CuratedCategory } from '#/lib/category-hubs'
import type { AdDetail, Locale } from '#/lib/domain'
import { buildCompareSummary, toSummaryAd, type SummaryCardModel } from '#/lib/page-summary'
import type { SearchUrlState } from '#/lib/search-params'
import {
  RATE_LIMIT_WINDOW_SECONDS,
  type RateLimitEnv,
  type RateLimitResult,
} from '#/server/security.server'

import { fetchOgPhoto, pickAdPhotoUrl, type OgPhotoAsset } from './photo.server'
import {
  OG_ERROR_CACHE_CONTROL,
  OG_FALLBACK_CACHE_CONTROL,
  cacheControlForRoute,
  ogCacheKey,
  parseOgRoute,
  type OgRoute,
} from './routes'
import { buildAdCardElement, buildStaticCardElement, buildSummaryCardElement } from './templates'

export interface OgHandlerDeps {
  getAdById: (id: number) => Promise<AdDetail | null>
  loadSearchCard: (state: SearchUrlState, locale: Locale) => Promise<SummaryCardModel>
  loadHomeCard: (locale: Locale) => Promise<SummaryCardModel>
  loadCategoryCard: (category: CuratedCategory, locale: Locale) => Promise<SummaryCardModel | null>
  loadBrandCard: (brand: BrandHubSeed, locale: Locale) => Promise<SummaryCardModel | null>
  loadSellerCard: (sellerId: number, locale: Locale) => Promise<SummaryCardModel | null>
  renderCard: (element: ReactNode) => Promise<Uint8Array>
  fallbackPng: (locale: Locale) => Uint8Array
  fetchPhoto?: (url: string) => Promise<OgPhotoAsset | null>
  checkRateLimit?: (env: RateLimitEnv | undefined, request: Request) => Promise<RateLimitResult>
  logError?: (entry: Record<string, unknown>) => void
  getCache?: () => Cache | null
}

export type OgRequestHandler = (request: Request, url: URL, env?: RateLimitEnv) => Promise<Response>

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
    case 'search':
      return { cardKind: 'search', locale: route.locale }
    case 'compare':
      return { cardKind: 'compare', locale: route.locale }
    case 'category':
      return { cardKind: 'category', locale: route.locale, slug: route.slug }
    case 'brand':
      return { cardKind: 'brand', locale: route.locale, slug: route.slug }
    case 'ad':
      return { cardKind: 'ad', locale: route.locale, adId: route.adId }
    case 'seller':
      return { cardKind: 'seller', locale: route.locale, sellerId: route.sellerId }
  }
}

function routeNeedsData(route: OgRoute): boolean {
  switch (route.type) {
    case 'search':
    case 'compare':
    case 'category':
    case 'brand':
    case 'ad':
    case 'seller':
      return true
    case 'page':
      return route.page === 'home'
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
 * dependencies so unit tests can exercise dynamic summaries and fallbacks
 * without WASM or network.
 */
export function createOgRequestHandler(deps: OgHandlerDeps): OgRequestHandler {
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

  async function renderRouteCard(
    route: OgRoute,
    context: Record<string, unknown>,
    buildElement: () => ReactNode,
    isHead: boolean,
    cache: Cache | null,
    cacheKey: string,
  ): Promise<Response> {
    const cacheControl = cacheControlForRoute(route)
    let bytes: Uint8Array
    try {
      bytes = await deps.renderCard(buildElement())
    } catch (error) {
      return serveFallback(route.locale, isHead, 'render_failed', context, errorName(error))
    }
    if (!isPngBytes(bytes)) {
      return serveFallback(route.locale, isHead, 'render_invalid', context)
    }
    if (!isHead && cache) {
      try {
        await cache.put(new Request(cacheKey), imageResponse(bytes, cacheControl, false))
      } catch {
        // Caching is best-effort.
      }
    }
    return imageResponse(bytes, cacheControl, isHead)
  }

  return async function handleOgRequest(
    request: Request,
    url: URL,
    env?: RateLimitEnv,
  ): Promise<Response> {
    const method = request.method.toUpperCase()
    const isHead = method === 'HEAD'
    if (method !== 'GET' && method !== 'HEAD') {
      return textResponse(405, 'Method Not Allowed', {
        cacheControl: OG_ERROR_CACHE_CONTROL,
        extraHeaders: { Allow: 'GET, HEAD' },
      })
    }

    const route = parseOgRoute(url.pathname, url.search)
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

    if (routeNeedsData(route) && deps.checkRateLimit) {
      let limit: RateLimitResult
      try {
        limit = await deps.checkRateLimit(env, request)
      } catch {
        limit = { allowed: true }
      }
      if (!limit.allowed) {
        return textResponse(429, 'Too Many Requests', {
          isHead,
          cacheControl: OG_ERROR_CACHE_CONTROL,
          extraHeaders: {
            'Retry-After': String(limit.retryAfterSeconds ?? RATE_LIMIT_WINDOW_SECONDS),
          },
        })
      }
    }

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
      const foundAd = ad

      let photo: OgPhotoAsset | null = null
      const photoUrl = pickAdPhotoUrl(foundAd)
      if (photoUrl) {
        try {
          photo = await fetchPhoto(photoUrl)
        } catch {
          photo = null
        }
      }

      return renderRouteCard(
        route,
        context,
        () => buildAdCardElement(foundAd, route.locale, photo?.dataUri ?? null),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.type === 'search') {
      let model: SummaryCardModel
      try {
        model = await deps.loadSearchCard(route.state, route.locale)
      } catch (error) {
        return serveFallback(
          route.locale,
          isHead,
          'search_lookup_failed',
          context,
          errorName(error),
        )
      }
      return renderRouteCard(
        route,
        context,
        () => buildSummaryCardElement(model),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.type === 'compare') {
      const settled = await Promise.allSettled(route.ids.map((id) => deps.getAdById(id)))
      const ads = settled.flatMap((result) =>
        result.status === 'fulfilled' && result.value ? [toSummaryAd(result.value)] : [],
      )
      if (ads.length === 0 && settled.every((result) => result.status === 'rejected')) {
        return serveFallback(route.locale, isHead, 'compare_lookup_failed', context)
      }
      return renderRouteCard(
        route,
        context,
        () =>
          ads.length > 0
            ? buildSummaryCardElement(buildCompareSummary(route.locale, ads).card)
            : buildStaticCardElement('compare', route.locale),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.type === 'category') {
      let model: SummaryCardModel | null
      try {
        model = await deps.loadCategoryCard(route.category, route.locale)
      } catch (error) {
        return serveFallback(
          route.locale,
          isHead,
          'category_lookup_failed',
          context,
          errorName(error),
        )
      }
      if (!model) {
        return serveFallback(route.locale, isHead, 'category_unavailable', context)
      }
      const foundModel = model
      return renderRouteCard(
        route,
        context,
        () => buildSummaryCardElement(foundModel),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.type === 'brand') {
      let model: SummaryCardModel | null
      try {
        model = await deps.loadBrandCard(route.brand, route.locale)
      } catch (error) {
        return serveFallback(route.locale, isHead, 'brand_lookup_failed', context, errorName(error))
      }
      if (!model) {
        return serveFallback(route.locale, isHead, 'brand_unavailable', context)
      }
      const foundModel = model
      return renderRouteCard(
        route,
        context,
        () => buildSummaryCardElement(foundModel),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.type === 'seller') {
      let model: SummaryCardModel | null
      try {
        model = await deps.loadSellerCard(route.sellerId, route.locale)
      } catch (error) {
        return serveFallback(
          route.locale,
          isHead,
          'seller_lookup_failed',
          context,
          errorName(error),
        )
      }
      if (!model) {
        return serveFallback(route.locale, isHead, 'seller_unavailable', context)
      }
      const foundModel = model
      return renderRouteCard(
        route,
        context,
        () => buildSummaryCardElement(foundModel),
        isHead,
        cache,
        cacheKey,
      )
    }

    if (route.page === 'home') {
      let model: SummaryCardModel
      try {
        model = await deps.loadHomeCard(route.locale)
      } catch (error) {
        return serveFallback(route.locale, isHead, 'home_lookup_failed', context, errorName(error))
      }
      return renderRouteCard(
        route,
        context,
        () => buildSummaryCardElement(model),
        isHead,
        cache,
        cacheKey,
      )
    }

    return renderRouteCard(
      route,
      context,
      () => buildStaticCardElement(route.page, route.locale),
      isHead,
      cache,
      cacheKey,
    )
  }
}
