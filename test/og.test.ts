import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AdDetail } from '#/lib/domain'
import { createOgRequestHandler } from '#/server/og/handler.server'
import {
  fetchOgPhoto,
  normalizePhotoMime,
  pickAdPhotoUrl,
  sanitizeOgPhotoUrl,
  sniffImageMime,
} from '#/server/og/photo.server'
import { initOgRenderer, renderOgPng, type OgRendererFont } from '#/server/og/renderer.server'
import {
  OG_AD_CACHE_CONTROL,
  OG_FALLBACK_CACHE_CONTROL,
  OG_STATIC_CACHE_CONTROL,
  OG_STATIC_KINDS,
  cacheControlForRoute,
  isOgPath,
  ogCacheKey,
  ogRoutePath,
  parseOgRoute,
} from '#/server/og/routes'
import {
  OG_HEIGHT,
  OG_WIDTH,
  buildAdCardElement,
  buildStaticCardElement,
} from '#/server/og/templates'
import {
  buildSecurityHeaders,
  finalizeWorkerResponse,
  getRateLimitBucket,
  isPublicOgImagePath,
} from '#/server/security.server'

const ROOT = join(import.meta.dir, '..')

function readBytes(path: string): Uint8Array<ArrayBuffer> {
  const buffer = readFileSync(join(ROOT, path))
  const copy = new Uint8Array(buffer.byteLength)
  copy.set(buffer)
  return copy
}

function pngSignature(bytes: Uint8Array): number[] {
  return Array.from(bytes.subarray(0, 8))
}

const FALLBACK_MK = readBytes('public/og/fallback-mk.png')
const FALLBACK_EN = readBytes('public/og/fallback-en.png')

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function adFixture(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 123456,
    title: 'BMW 320d автомат, одлично зачуван',
    price: { kind: 'fixed', amount: 12500, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    cityId: 1,
    cityName: 'Скопје › Центар',
    categoryId: 24,
    categoryName: 'Моторни возила / Автомобили',
    publishedAt: '2026-12-14T10:30:00.000Z',
    dateLabel: null,
    badges: { promoted: false, highlighted: false, company: false, isNew: true, urgent: false },
    description: '',
    specs: [],
    images: [],
    latitude: null,
    longitude: null,
    locationText: 'Скопје › Центар',
    categoryText: 'Моторни возила / Автомобили',
    seller: null,
    originalUrl: 'https://reklama5.mk/AdDetails?ad=123456',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

describe('OG route parsing', () => {
  test('parses static, category, brand and ad card URLs', () => {
    expect(parseOgRoute('/og/mk/home.png')).toMatchObject({
      type: 'page',
      locale: 'mk',
      page: 'home',
    })
    expect(parseOgRoute('/og/en/default.png')).toMatchObject({
      type: 'page',
      locale: 'en',
      page: 'default',
    })
    for (const locale of ['mk', 'en'] as const) {
      for (const kind of OG_STATIC_KINDS) {
        expect(parseOgRoute(`/og/${locale}/${kind}.png`)).toEqual({
          type: 'page',
          locale,
          page: kind,
        })
      }
    }
    const category = parseOgRoute('/og/mk/c/vozila.png')
    expect(category).toMatchObject({ type: 'category', locale: 'mk', slug: 'vozila' })
    if (category?.type === 'category') expect(category.category.id).toBe(1)
    const brand = parseOgRoute('/og/en/b/mercedes-benz.png')
    expect(brand).toMatchObject({ type: 'brand', locale: 'en', slug: 'mercedes-benz' })
    if (brand?.type === 'brand') expect(brand.brand.displayName).toBe('Mercedes-Benz')
    expect(parseOgRoute('/og/mk/ad/123456.png')).toEqual({
      type: 'ad',
      locale: 'mk',
      adId: 123456,
    })
  })

  test('rejects invalid locales, kinds, slugs and ids strictly', () => {
    const invalid = [
      '/og',
      '/og/',
      '/og/mk',
      '/og/mk/home',
      '/og/mk/home.PNG',
      '/og/mk/home.png/',
      '/og/xx/home.png',
      '/og/MK/home.png',
      '/og/mk/unknown.png',
      '/og/mk/home/extra.png',
      '/og/mk//home.png',
      '/og/mk/c/nope.png',
      '/og/mk/c/vozila--1.png',
      '/og/mk/c/Vozila.png',
      '/og/mk/c/%76ozila.png',
      '/og/mk/c/vozila.png?x=1',
      '/og/mk/b/unknown-brand.png',
      '/og/mk/ad/0.png',
      '/og/mk/ad/01.png',
      '/og/mk/ad/abc.png',
      '/og/mk/ad/-1.png',
      '/og/mk/ad/1.5.png',
      `/og/mk/ad/${'9'.repeat(12)}.png`,
      '/og/mk/ad/123.png/extra',
      '/mk/home.png',
    ]
    for (const pathname of invalid) {
      expect(parseOgRoute(pathname)).toBeNull()
    }
    expect(isOgPath('/og')).toBe(true)
    expect(isOgPath('/og/mk/home.png')).toBe(true)
    expect(isOgPath('/ogs')).toBe(false)
    expect(isOgPath('/mk')).toBe(false)
    expect(getRateLimitBucket('/og/mk/home.png')).toBeNull()
  })

  test('selects cache-control policy per route kind', () => {
    const staticRoute = parseOgRoute('/og/mk/home.png')
    const categoryRoute = parseOgRoute('/og/mk/c/vozila.png')
    const brandRoute = parseOgRoute('/og/en/b/bmw.png')
    const adRoute = parseOgRoute('/og/mk/ad/123456.png')
    if (!staticRoute || !categoryRoute || !brandRoute || !adRoute) throw new Error('fixture')
    expect(cacheControlForRoute(staticRoute)).toBe(OG_STATIC_CACHE_CONTROL)
    expect(cacheControlForRoute(categoryRoute)).toBe(OG_STATIC_CACHE_CONTROL)
    expect(cacheControlForRoute(brandRoute)).toBe(OG_STATIC_CACHE_CONTROL)
    expect(cacheControlForRoute(adRoute)).toBe(OG_AD_CACHE_CONTROL)
    expect(OG_FALLBACK_CACHE_CONTROL).toBe('public, max-age=300')
    expect(ogRoutePath(adRoute)).toBe('/og/mk/ad/123456.png')
    expect(ogCacheKey(staticRoute)).toBe('https://cache.reklama55.internal/og-v2/og/mk/home.png')
    expect(ogCacheKey(categoryRoute)).toBe(
      'https://cache.reklama55.internal/og-v2/og/mk/c/vozila.png',
    )
    expect(ogCacheKey(categoryRoute)).not.toBe(ogCacheKey(staticRoute))
    expect(ogCacheKey(adRoute)).not.toBe(ogCacheKey(staticRoute))
  })
})

describe('OG photo safety', () => {
  test('accepts only HTTPS allowlisted image URLs', () => {
    expect(sanitizeOgPhotoUrl('https://reklama5.mk/photos/big/abc.jpg')).toBe(
      'https://reklama5.mk/photos/big/abc.jpg',
    )
    expect(sanitizeOgPhotoUrl('https://img.r5.mk/photos/medium/a.png')).toBe(
      'https://img.r5.mk/photos/big/a.png',
    )
    const rejected = [
      'http://reklama5.mk/photos/big/abc.jpg',
      '//reklama5.mk/photos/big/abc.jpg',
      '/photos/big/abc.jpg',
      'https://evil.example/photos/big/abc.jpg',
      'https://reklama5.mk.evil.example/photos/big/abc.jpg',
      'https://evilreklama5.mk/photos/big/abc.jpg',
      'https://user:pass@reklama5.mk/photos/big/abc.jpg',
      'https://reklama5.mk:8443/photos/big/abc.jpg',
      'https://reklama5.mk/photos/big/',
      'https://reklama5.mk/photos/big/a b.jpg',
      '',
      null,
    ]
    for (const raw of rejected) expect(sanitizeOgPhotoUrl(raw)).toBeNull()
  })

  test('picks the first safe normalized photo and falls back to imageUrl', () => {
    expect(
      pickAdPhotoUrl({
        images: [
          { small: 'https://reklama5.mk/photos/small/a.jpg', big: 'http://reklama5.mk/bad' },
          {
            small: 'https://reklama5.mk/photos/small/b.jpg',
            big: 'https://reklama5.mk/photos/big/b.jpg',
          },
        ],
        imageUrl: 'https://reklama5.mk/photos/medium/c.jpg',
      }),
    ).toBe('https://reklama5.mk/photos/big/b.jpg')
    expect(
      pickAdPhotoUrl({
        images: [],
        imageUrl: 'https://img.r5.mk/photos/medium/c.jpg',
      }),
    ).toBe('https://img.r5.mk/photos/big/c.jpg')
    expect(pickAdPhotoUrl({ images: [], imageUrl: 'https://evil.example/x.jpg' })).toBeNull()
  })

  test('validates photo MIME types and sniffs image bytes', () => {
    expect(normalizePhotoMime('image/jpeg')).toBe('image/jpeg')
    expect(normalizePhotoMime('image/png; charset=binary')).toBe('image/png')
    expect(normalizePhotoMime('image/webp')).toBeNull()
    expect(normalizePhotoMime('text/html')).toBeNull()
    expect(sniffImageMime(FALLBACK_MK)).toBe('image/png')
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffImageMime(new TextEncoder().encode('not an image'))).toBeNull()
  })

  test('fetches photos with manual redirects, MIME checks and a byte cap', async () => {
    const redirects: Array<string | null> = []
    const okFetch = (input: string, init?: RequestInit) => {
      expect(input).toBe('https://reklama5.mk/photos/big/a.png')
      redirects.push(init?.redirect ?? null)
      return Promise.resolve(
        new Response(exactArrayBuffer(FALLBACK_MK), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
      )
    }
    const photo = await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', {
      fetchImpl: okFetch,
    })
    expect(redirects).toEqual(['manual'])
    expect(photo?.mime).toBe('image/png')
    expect(photo?.dataUri.startsWith('data:image/png;base64,')).toBe(true)

    const redirectFetch = () =>
      Promise.resolve(new Response(null, { status: 302, headers: { Location: 'https://x.test' } }))
    expect(
      await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', { fetchImpl: redirectFetch }),
    ).toBeNull()

    const htmlFetch = () =>
      Promise.resolve(
        new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
      )
    expect(
      await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', { fetchImpl: htmlFetch }),
    ).toBeNull()

    const mismatchedFetch = () =>
      Promise.resolve(
        new Response('not png', { status: 200, headers: { 'Content-Type': 'image/png' } }),
      )
    expect(
      await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', {
        fetchImpl: mismatchedFetch,
      }),
    ).toBeNull()

    const capped = await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', {
      fetchImpl: okFetch,
      maxBytes: 32,
    })
    expect(capped).toBeNull()

    const networkErrorFetch = () => Promise.reject(new Error('offline'))
    expect(
      await fetchOgPhoto('https://reklama5.mk/photos/big/a.png', {
        fetchImpl: networkErrorFetch,
      }),
    ).toBeNull()
    expect(
      await fetchOgPhoto('https://evil.example/photos/big/a.png', { fetchImpl: okFetch }),
    ).toBeNull()
  })
})

describe('OG renderer', () => {
  test('renders 1200x630 PNGs with Cyrillic long titles and long prices', async () => {
    const font = (
      name: string,
      weight: OgRendererFont['weight'],
      file: string,
    ): OgRendererFont => ({
      name,
      weight,
      data: exactArrayBuffer(readBytes(`src/server/og/fonts/${file}`)),
    })
    await initOgRenderer({
      fonts: [
        font('Unbounded', 700, 'unbounded-700.woff2'),
        font('Unbounded', 800, 'unbounded-800.woff2'),
        font('Onest', 400, 'onest-400.woff2'),
        font('Onest', 500, 'onest-500.woff2'),
        font('Onest', 700, 'onest-700.woff2'),
      ],
      satoriWasm: new WebAssembly.Module(
        readFileSync(join(ROOT, 'node_modules/satori/layout.wasm')),
      ),
      resvgWasm: new WebAssembly.Module(
        readFileSync(join(ROOT, 'node_modules/@resvg/resvg-wasm/index_bg.wasm')),
      ),
    })

    const staticCard = await renderOgPng(buildStaticCardElement('home', 'mk'))
    expect(pngSignature(staticCard)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(pngDimensions(staticCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })

    const longAd = adFixture({
      title:
        'Многу долг наслов на оглас на македонски јазик со многу детали за автомобилот и дополнителна опрема што треба да се скрати уредно',
      price: { kind: 'fixed', amount: 1234567890, currency: 'MKD', previousAmount: null },
      categoryName: 'Моторни возила / Автомобили / Комби и теренски возила',
      locationText: 'Скопје › Центар › Карпош',
    })
    const adCard = await renderOgPng(buildAdCardElement(longAd, 'mk', null))
    expect(pngSignature(adCard)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(pngDimensions(adCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })

    const photoBytes = readBytes('public/icons/icon-192.png')
    const photoDataUri = `data:image/png;base64,${Buffer.from(photoBytes).toString('base64')}`
    const photoCard = await renderOgPng(buildAdCardElement(adFixture(), 'en', photoDataUri))
    expect(pngDimensions(photoCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })
  })
})

describe('OG request handler', () => {
  interface HandlerHarness {
    adIds: number[]
    renderCount: number
    logs: Record<string, unknown>[]
    handle: ReturnType<typeof createOgRequestHandler>
  }

  function makeHandler(
    overrides: Partial<Parameters<typeof createOgRequestHandler>[0]> = {},
  ): HandlerHarness {
    const state: HandlerHarness = {
      adIds: [],
      renderCount: 0,
      logs: [],
      handle: createOgRequestHandler({
        getAdById: (id) => {
          state.adIds.push(id)
          return Promise.resolve(adFixture({ id }))
        },
        renderCard: () => {
          state.renderCount += 1
          return Promise.resolve(FALLBACK_EN)
        },
        fallbackPng: (locale) => (locale === 'mk' ? FALLBACK_MK : FALLBACK_EN),
        fetchPhoto: () => Promise.resolve(null),
        logError: (entry) => {
          state.logs.push(entry)
        },
        getCache: () => null,
        ...overrides,
      }),
    }
    return state
  }

  test('returns cacheable PNGs and supports HEAD for static cards', async () => {
    const harness = makeHandler()
    const url = new URL('https://reklama55.example/og/mk/home.png')
    const response = await harness.handle(new Request(url), url)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('Cache-Control')).toBe(OG_STATIC_CACHE_CONTROL)
    expect(response.headers.get('Content-Length')).toBe(String(FALLBACK_EN.byteLength))
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(FALLBACK_EN)

    const head = await harness.handle(new Request(url, { method: 'HEAD' }), url)
    expect(head.status).toBe(200)
    expect(head.headers.get('Content-Length')).toBe(String(FALLBACK_EN.byteLength))
    expect(await head.text()).toBe('')
  })

  test('rejects invalid paths and methods without touching upstream or the renderer', async () => {
    const harness = makeHandler()
    for (const path of [
      '/og/xx/home.png',
      '/og/mk/unknown.png',
      '/og/mk/c/nope.png',
      '/og/mk/ad/0.png',
    ]) {
      const url = new URL(`https://reklama55.example${path}`)
      const response = await harness.handle(new Request(url), url)
      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    }
    const url = new URL('https://reklama55.example/og/mk/home.png')
    const post = await harness.handle(new Request(url, { method: 'POST' }), url)
    expect(post.status).toBe(405)
    expect(post.headers.get('Allow')).toBe('GET, HEAD')
    expect(post.headers.get('Cache-Control')).toBe('no-store')
    expect(harness.adIds).toEqual([])
    expect(harness.renderCount).toBe(0)
  })

  test('serves the locale fallback with short cache for missing ads and renderer errors', async () => {
    const missing = makeHandler({
      getAdById: () => Promise.resolve(null),
    })
    const missingUrl = new URL('https://reklama55.example/og/en/ad/999.png')
    const missingResponse = await missing.handle(new Request(missingUrl), missingUrl)
    expect(missingResponse.status).toBe(200)
    expect(missingResponse.headers.get('Content-Type')).toBe('image/png')
    expect(missingResponse.headers.get('Cache-Control')).toBe(OG_FALLBACK_CACHE_CONTROL)
    expect(new Uint8Array(await missingResponse.arrayBuffer())).toEqual(FALLBACK_EN)
    expect(missing.logs[0]).toMatchObject({
      message: 'og card fallback',
      reason: 'ad_not_found',
      locale: 'en',
      cardKind: 'ad',
      adId: 999,
    })
    expect(JSON.stringify(missing.logs)).not.toContain('BMW')

    const broken = makeHandler({
      renderCard: () => Promise.reject(new Error('satori exploded')),
    })
    const brokenUrl = new URL('https://reklama55.example/og/mk/home.png')
    const brokenResponse = await broken.handle(new Request(brokenUrl), brokenUrl)
    expect(brokenResponse.status).toBe(200)
    expect(brokenResponse.headers.get('Cache-Control')).toBe(OG_FALLBACK_CACHE_CONTROL)
    expect(new Uint8Array(await brokenResponse.arrayBuffer())).toEqual(FALLBACK_MK)
    expect(broken.logs[0]).toMatchObject({
      message: 'og card fallback',
      reason: 'render_failed',
      locale: 'mk',
      error: 'Error',
    })
  })

  test('renders ad cards without a photo and uses ad cache headers', async () => {
    const harness = makeHandler()
    const url = new URL('https://reklama55.example/og/mk/ad/123456.png')
    const response = await harness.handle(new Request(url), url)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe(OG_AD_CACHE_CONTROL)
    expect(harness.adIds).toEqual([123456])
    expect(harness.renderCount).toBe(1)
    expect(harness.logs).toEqual([])
  })
})

describe('OG security headers', () => {
  test('allows cross-origin CORP only on public OG image paths', () => {
    expect(isPublicOgImagePath('/og/mk/home.png')).toBe(true)
    expect(isPublicOgImagePath('/og')).toBe(true)
    expect(isPublicOgImagePath('/mk')).toBe(false)
    expect(isPublicOgImagePath('/api/v1/meta')).toBe(false)
    expect(
      buildSecurityHeaders({ isProduction: true, isHtml: false, isOgImage: true })[
        'Cross-Origin-Resource-Policy'
      ],
    ).toBe('cross-origin')
    expect(
      buildSecurityHeaders({ isProduction: true, isHtml: false })['Cross-Origin-Resource-Policy'],
    ).toBe('same-origin')

    const png = new Response(exactArrayBuffer(FALLBACK_MK), {
      status: 200,
      headers: { 'Content-Type': 'image/png' },
    })
    const ogResponse = finalizeWorkerResponse(png, {
      requestUrl: 'https://reklama55.example/og/mk/home.png',
      requestId: 'req-1',
    })
    expect(ogResponse.headers.get('Cross-Origin-Resource-Policy')).toBe('cross-origin')
    expect(ogResponse.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(ogResponse.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
    expect(ogResponse.headers.get('X-Request-Id')).toBe('req-1')

    const pageResponse = finalizeWorkerResponse(
      new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
      {
        requestUrl: 'https://reklama55.example/mk/home',
        requestId: 'req-2',
      },
    )
    expect(pageResponse.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin')
  })
})
