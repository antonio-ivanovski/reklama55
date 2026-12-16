import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AdDetail } from '#/lib/domain'
import type { SummaryCardModel } from '#/lib/page-summary'
import type { SearchUrlState } from '#/lib/search-params'
import { createOgRequestHandler, type OgHandlerDeps } from '#/server/og/handler.server'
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
  OG_DYNAMIC_CACHE_CONTROL,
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
  buildSummaryCardElement,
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

function summaryFixture(overrides: Partial<SummaryCardModel> = {}): SummaryCardModel {
  return {
    kind: 'search',
    locale: 'en',
    eyebrow: 'Search',
    title: 'Listings for “bmw”',
    tone: 'sky',
    count: { value: '24', label: 'results' },
    chips: ['Category: Cars', 'Location: Skopje'],
    listings: [
      {
        id: 123,
        title: 'BMW 320d',
        priceText: '€12,500',
        location: 'Skopje',
        promoted: false,
      },
    ],
    emptyTitle: 'No results for this combination.',
    emptyBody: 'Try adjusting the filters.',
    ...overrides,
  }
}

describe('OG route parsing', () => {
  test('parses static, stateful search/compare, hub and ad card URLs', () => {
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
    expect(parseOgRoute('/og/mk/search.png')).toEqual({
      type: 'search',
      locale: 'mk',
      state: {},
      query: '',
    })
    for (const locale of ['mk', 'en'] as const) {
      for (const kind of OG_STATIC_KINDS) {
        if (kind === 'search') continue
        expect(parseOgRoute(`/og/${locale}/${kind}.png`)).toEqual({
          type: 'page',
          locale,
          page: kind,
        })
      }
    }
    expect(
      parseOgRoute(
        '/og/en/search.png',
        '?cat=24&city=1&f31=84&priceFrom=5000&priceTo=20000&sort=price_asc&q=bmw+320',
      ),
    ).toEqual({
      type: 'search',
      locale: 'en',
      state: {
        q: 'bmw 320',
        cat: 24,
        city: 1,
        priceFrom: 5000,
        priceTo: 20000,
        sort: 'price_asc',
        f31: '84',
      },
      query: 'q=bmw+320&cat=24&city=1&priceFrom=5000&priceTo=20000&sort=price_asc&f31=84',
    })
    expect(parseOgRoute('/og/mk/compare.png', '?ids=42,43')).toEqual({
      type: 'compare',
      locale: 'mk',
      ids: [42, 43],
      query: 'ids=42,43',
    })
    const category = parseOgRoute('/og/mk/c/vozila.png')
    expect(category).toMatchObject({ type: 'category', locale: 'mk', slug: 'vozila' })
    if (category?.type === 'category') expect(category.category.id).toBe(1)
    const brand = parseOgRoute('/og/en/b/mercedes-benz.png')
    expect(brand).toMatchObject({ type: 'brand', locale: 'en', slug: 'mercedes-benz' })
    if (brand?.type === 'brand') expect(brand.brand.displayName).toBe('Mercedes-Benz')
    expect(parseOgRoute('/og/mk/seller/890384.png')).toEqual({
      type: 'seller',
      locale: 'mk',
      sellerId: 890384,
    })
    expect(parseOgRoute('/og/en/seller/0.png')).toBeNull()
    expect(parseOgRoute('/og/en/seller/abc.png')).toBeNull()
    expect(parseOgRoute('/og/mk/ad/123456.png')).toEqual({
      type: 'ad',
      locale: 'mk',
      adId: 123456,
    })
  })

  test('rejects invalid paths, stateful queries and methods strictly', () => {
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
    for (const base of [
      '/og/mk/home.png',
      '/og/mk/c/vozila.png',
      '/og/mk/b/bmw.png',
      '/og/mk/ad/123456.png',
    ]) {
      expect(parseOgRoute(base, '?x=1')).toBeNull()
    }
    const invalidSearch = [
      '?view=grid',
      '?q=',
      `?q=${'a'.repeat(81)}`,
      '?cat=0',
      '?cat=abc',
      '?city=-1',
      '?priceFrom=-1',
      '?priceFrom=1000000001',
      '?sort=oldest',
      '?f31=abc',
      '?unknown=1',
      '?q=a&q=b',
      '?f31=84&f31=85',
      `?${Array.from({ length: 17 }, (_, index) => `f${index + 1}=1`).join('&')}`,
      `?q=${'a'.repeat(1025)}`,
    ]
    for (const query of invalidSearch) {
      expect(parseOgRoute('/og/en/search.png', query)).toBeNull()
    }
    for (const query of [
      '?ids=0',
      '?ids=1,1',
      '?ids=1,2,3,4,5',
      '?ids=abc',
      '?foo=1',
      '?ids=1&ids=2',
    ]) {
      expect(parseOgRoute('/og/en/compare.png', query)).toBeNull()
    }
    expect(isOgPath('/og')).toBe(true)
    expect(isOgPath('/og/mk/home.png')).toBe(true)
    expect(isOgPath('/ogs')).toBe(false)
    expect(isOgPath('/mk')).toBe(false)
    expect(getRateLimitBucket('/og/mk/home.png')).toBeNull()
  })

  test('selects cache-control policy and canonical cache keys per route kind', () => {
    const staticRoute = parseOgRoute('/og/mk/agent.png')
    const homeRoute = parseOgRoute('/og/mk/home.png')
    const categoryRoute = parseOgRoute('/og/mk/c/vozila.png')
    const brandRoute = parseOgRoute('/og/en/b/bmw.png')
    const adRoute = parseOgRoute('/og/mk/ad/123456.png')
    const sellerRoute = parseOgRoute('/og/mk/seller/890384.png')
    const searchRoute = parseOgRoute('/og/en/search.png', '?cat=24&q=bmw')
    const compareRoute = parseOgRoute('/og/en/compare.png', '?ids=42,43')
    if (
      !staticRoute ||
      !homeRoute ||
      !categoryRoute ||
      !brandRoute ||
      !adRoute ||
      !searchRoute ||
      !compareRoute
    ) {
      throw new Error('fixture')
    }
    expect(cacheControlForRoute(staticRoute)).toBe(OG_STATIC_CACHE_CONTROL)
    expect(cacheControlForRoute(homeRoute)).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(cacheControlForRoute(categoryRoute)).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(cacheControlForRoute(brandRoute)).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(cacheControlForRoute(searchRoute)).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(cacheControlForRoute(compareRoute)).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(cacheControlForRoute(adRoute)).toBe(OG_AD_CACHE_CONTROL)
    expect(OG_FALLBACK_CACHE_CONTROL).toBe('public, max-age=300')
    expect(ogRoutePath(adRoute)).toBe('/og/mk/ad/123456.png')
    expect(ogRoutePath(sellerRoute!)).toBe('/og/mk/seller/890384.png')
    expect(sellerRoute ? cacheControlForRoute(sellerRoute) : null).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(ogRoutePath(searchRoute)).toBe('/og/en/search.png?q=bmw&cat=24')
    expect(ogRoutePath(compareRoute)).toBe('/og/en/compare.png?ids=42,43')
    expect(ogCacheKey(staticRoute)).toBe('https://cache.reklama55.internal/og-v3/og/mk/agent.png')
    expect(ogCacheKey(categoryRoute)).toBe(
      'https://cache.reklama55.internal/og-v3/og/mk/c/vozila.png',
    )
    expect(ogCacheKey(categoryRoute)).not.toBe(ogCacheKey(staticRoute))
    expect(ogCacheKey(adRoute)).not.toBe(ogCacheKey(staticRoute))
    const reordered = parseOgRoute('/og/en/search.png', '?q=bmw&cat=24')
    if (!reordered) throw new Error('fixture')
    expect(ogCacheKey(reordered)).toBe(ogCacheKey(searchRoute))
    const otherSearch = parseOgRoute('/og/en/search.png', '?q=audi')
    if (!otherSearch) throw new Error('fixture')
    expect(ogCacheKey(otherSearch)).not.toBe(ogCacheKey(searchRoute))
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
      specs: [
        { propertyId: 1, label: 'Година', value: '2019' },
        { propertyId: 2, label: 'Километража', value: '145.000 км' },
      ],
    })
    const adCard = await renderOgPng(buildAdCardElement(longAd, 'mk', null))
    expect(pngSignature(adCard)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(pngDimensions(adCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })

    const photoBytes = readBytes('public/icons/icon-192.png')
    const photoDataUri = `data:image/png;base64,${Buffer.from(photoBytes).toString('base64')}`
    const photoCard = await renderOgPng(buildAdCardElement(adFixture(), 'en', photoDataUri))
    expect(pngDimensions(photoCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })

    const summaryCard = await renderOgPng(
      buildSummaryCardElement(
        summaryFixture({
          locale: 'mk',
          eyebrow: 'Пребарување',
          title: 'Огласи за „bmw“ во Скопје со долг опис на критериуми',
          tone: 'butter',
          count: { value: '1.234', label: 'резултати' },
          chips: [
            'Категорија: Моторни возила / Автомобили',
            'Локација: Скопје',
            'Цена: €5.000–€20.000',
            'Марка: BMW',
            'Гориво: Дизел',
          ],
          listings: [
            {
              id: 101,
              title: 'BMW 320d автомат, одлично зачуван со целосна сервисна историја',
              priceText: '12.500 €',
              location: 'Скопје › Центар',
              promoted: true,
            },
            {
              id: 102,
              title: 'BMW X5 xDrive40d',
              priceText: '45.000 €',
              location: 'Битола',
              promoted: false,
            },
            {
              id: 103,
              title: 'BMW 118i',
              priceText: 'По договор',
              location: 'Куманово',
              promoted: false,
            },
          ],
        }),
      ),
    )
    expect(pngSignature(summaryCard)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    expect(pngDimensions(summaryCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })

    const emptySummaryCard = await renderOgPng(
      buildSummaryCardElement(
        summaryFixture({
          locale: 'en',
          kind: 'home',
          tone: 'peach',
          count: { value: '0', label: 'results' },
          listings: [],
          emptyTitle: 'No results for this combination.',
          emptyBody:
            'Try removing the upper price, widening the location or choosing a broader category.',
        }),
      ),
    )
    expect(pngDimensions(emptySummaryCard)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT })
  })
})

describe('OG request handler', () => {
  class MemoryCache implements Cache {
    private readonly store = new Map<string, Response>()

    private urlOf(request: RequestInfo | URL): string {
      if (typeof request === 'string') return request
      if (request instanceof URL) return request.href
      return request.url
    }

    async add(request: RequestInfo | URL): Promise<void> {
      const response = await fetch(request)
      await this.put(request, response)
    }

    async addAll(requests: RequestInfo[]): Promise<void> {
      await Promise.all(requests.map((request) => this.add(request)))
    }

    async delete(request: RequestInfo | URL): Promise<boolean> {
      return this.store.delete(this.urlOf(request))
    }

    async keys(request?: RequestInfo | URL): Promise<readonly Request[]> {
      const urls = request ? [this.urlOf(request)] : [...this.store.keys()]
      return urls.filter((url) => this.store.has(url)).map((url) => new Request(url))
    }

    async match(request: RequestInfo | URL): Promise<Response | undefined> {
      return this.store.get(this.urlOf(request))?.clone()
    }

    async matchAll(request?: RequestInfo | URL): Promise<readonly Response[]> {
      const requests = await this.keys(request)
      return requests.flatMap((item) => {
        const hit = this.store.get(item.url)
        return hit ? [hit.clone()] : []
      })
    }

    async put(request: RequestInfo | URL, response: Response): Promise<void> {
      this.store.set(this.urlOf(request), response.clone())
    }
  }

  function makeHandler(overrides: Partial<OgHandlerDeps> = {}) {
    const state = {
      adIds: [] as number[],
      sellerIds: [] as number[],
      searchStates: [] as SearchUrlState[],
      homeCalls: 0,
      categoryIds: [] as number[],
      brandSlugs: [] as string[],
      renderCount: 0,
      logs: [] as Record<string, unknown>[],
    }
    const deps: OgHandlerDeps = {
      getAdById:
        overrides.getAdById ??
        ((id) => {
          state.adIds.push(id)
          return Promise.resolve(adFixture({ id }))
        }),
      loadSearchCard:
        overrides.loadSearchCard ??
        ((searchState, locale) => {
          state.searchStates.push(searchState)
          return Promise.resolve(
            summaryFixture({
              locale,
              title: locale === 'mk' ? 'Огласи за „bmw“' : 'Listings for “bmw”',
            }),
          )
        }),
      loadHomeCard:
        overrides.loadHomeCard ??
        ((locale) => {
          state.homeCalls += 1
          return Promise.resolve(
            summaryFixture({
              kind: 'home',
              locale,
              title:
                locale === 'mk' ? 'Огласи низ Македонија' : 'Classifieds across North Macedonia',
              tone: 'butter',
            }),
          )
        }),
      loadCategoryCard:
        overrides.loadCategoryCard ??
        ((category, locale) => {
          state.categoryIds.push(category.id)
          return Promise.resolve(
            summaryFixture({ kind: 'category', locale, title: category.en, tone: category.tone }),
          )
        }),
      loadBrandCard:
        overrides.loadBrandCard ??
        ((brand, locale) => {
          state.brandSlugs.push(brand.slug)
          return Promise.resolve(
            summaryFixture({
              kind: 'brand',
              locale,
              title: `${brand.displayName} listings — Vehicles`,
              tone: 'butter',
            }),
          )
        }),
      loadSellerCard:
        overrides.loadSellerCard ??
        ((sellerId, locale) => {
          state.sellerIds.push(sellerId)
          return Promise.resolve(
            summaryFixture({
              kind: 'seller',
              locale,
              eyebrow: locale === 'mk' ? 'Продавач' : 'Seller',
              title: 'Auto Dealer',
              tone: 'sky',
            }),
          )
        }),
      renderCard:
        overrides.renderCard ??
        (() => {
          state.renderCount += 1
          return Promise.resolve(FALLBACK_EN)
        }),
      fallbackPng:
        overrides.fallbackPng ?? ((locale) => (locale === 'mk' ? FALLBACK_MK : FALLBACK_EN)),
      fetchPhoto: overrides.fetchPhoto ?? (() => Promise.resolve(null)),
      logError:
        overrides.logError ??
        ((entry) => {
          state.logs.push(entry)
        }),
      getCache: overrides.getCache ?? (() => null),
      ...(overrides.checkRateLimit ? { checkRateLimit: overrides.checkRateLimit } : {}),
    }
    return Object.assign(state, { handle: createOgRequestHandler(deps) })
  }

  test('returns cacheable PNGs and supports HEAD for static cards', async () => {
    const harness = makeHandler()
    const url = new URL('https://reklama55.example/og/mk/agent.png')
    const response = await harness.handle(new Request(url), url)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('Cache-Control')).toBe(OG_STATIC_CACHE_CONTROL)
    expect(response.headers.get('Content-Length')).toBe(String(FALLBACK_EN.byteLength))
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(FALLBACK_EN)
    expect(harness.homeCalls).toBe(0)
    expect(harness.renderCount).toBe(1)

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
      '/og/mk/search.png?view=grid',
    ]) {
      const url = new URL(`https://reklama55.example${path}`)
      const response = await harness.handle(new Request(url), url)
      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    }
    const url = new URL('https://reklama55.example/og/mk/agent.png')
    const post = await harness.handle(new Request(url, { method: 'POST' }), url)
    expect(post.status).toBe(405)
    expect(post.headers.get('Allow')).toBe('GET, HEAD')
    expect(post.headers.get('Cache-Control')).toBe('no-store')
    expect(harness.adIds).toEqual([])
    expect(harness.searchStates).toEqual([])
    expect(harness.homeCalls).toBe(0)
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

  test('renders dynamic search, home, category and brand cards from live models', async () => {
    const harness = makeHandler()
    const searchUrl = new URL('https://reklama55.example/og/en/search.png?cat=24&q=bmw&f31=84')
    const search = await harness.handle(new Request(searchUrl), searchUrl)
    expect(search.status).toBe(200)
    expect(search.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(harness.searchStates).toEqual([{ q: 'bmw', cat: 24, f31: '84' }])

    const homeUrl = new URL('https://reklama55.example/og/mk/home.png')
    const home = await harness.handle(new Request(homeUrl), homeUrl)
    expect(home.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)

    const categoryUrl = new URL('https://reklama55.example/og/en/c/vozila.png')
    const category = await harness.handle(new Request(categoryUrl), categoryUrl)
    expect(category.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(harness.categoryIds).toEqual([1])

    const brandUrl = new URL('https://reklama55.example/og/en/b/bmw.png')
    const brand = await harness.handle(new Request(brandUrl), brandUrl)
    expect(brand.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(harness.brandSlugs).toEqual(['bmw'])

    const sellerUrl = new URL('https://reklama55.example/og/mk/seller/890384.png')
    const seller = await harness.handle(new Request(sellerUrl), sellerUrl)
    expect(seller.status).toBe(200)
    expect(seller.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(harness.sellerIds).toEqual([890384])
    expect(harness.homeCalls).toBe(1)
    expect(harness.renderCount).toBe(5)
    expect(harness.logs).toEqual([])
  })

  test('serves cache hits without reloading data for equivalent normalized search URLs', async () => {
    const cache = new MemoryCache()
    const harness = makeHandler({ getCache: () => cache })
    const firstUrl = new URL('https://reklama55.example/og/en/search.png?cat=24&q=bmw')
    const first = await harness.handle(new Request(firstUrl), firstUrl)
    expect(first.status).toBe(200)
    expect(harness.searchStates).toHaveLength(1)
    expect(harness.renderCount).toBe(1)

    const secondUrl = new URL('https://reklama55.example/og/en/search.png?q=bmw&cat=24')
    const second = await harness.handle(new Request(secondUrl), secondUrl)
    expect(second.status).toBe(200)
    expect(second.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(FALLBACK_EN)
    expect(harness.searchStates).toHaveLength(1)
    expect(harness.renderCount).toBe(1)
  })

  test('falls back safely when a dynamic loader is unavailable or fails', async () => {
    const unavailable = makeHandler({ loadBrandCard: () => Promise.resolve(null) })
    const brandUrl = new URL('https://reklama55.example/og/en/b/bmw.png')
    const brand = await unavailable.handle(new Request(brandUrl), brandUrl)
    expect(brand.status).toBe(200)
    expect(brand.headers.get('Cache-Control')).toBe(OG_FALLBACK_CACHE_CONTROL)
    expect(new Uint8Array(await brand.arrayBuffer())).toEqual(FALLBACK_EN)
    expect(unavailable.logs[0]).toMatchObject({
      message: 'og card fallback',
      reason: 'brand_unavailable',
      cardKind: 'brand',
      slug: 'bmw',
    })
    expect(unavailable.renderCount).toBe(0)

    const failed = makeHandler({
      loadSearchCard: () => Promise.reject(new Error('upstream offline')),
    })
    const searchUrl = new URL('https://reklama55.example/og/mk/search.png?q=bmw&city=1')
    const search = await failed.handle(new Request(searchUrl), searchUrl)
    expect(search.status).toBe(200)
    expect(new Uint8Array(await search.arrayBuffer())).toEqual(FALLBACK_MK)
    expect(failed.logs[0]).toMatchObject({
      message: 'og card fallback',
      reason: 'search_lookup_failed',
      cardKind: 'search',
      locale: 'mk',
      error: 'Error',
    })
    expect(JSON.stringify(failed.logs)).not.toContain('bmw')
  })

  test('renders URL-shared compare cards and handles missing or failed ads', async () => {
    const harness = makeHandler()
    const url = new URL('https://reklama55.example/og/en/compare.png?ids=42,43')
    const response = await harness.handle(new Request(url), url)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(harness.adIds).toEqual([42, 43])
    expect(harness.renderCount).toBe(1)
    expect(harness.logs).toEqual([])

    const missing = makeHandler({ getAdById: () => Promise.resolve(null) })
    const missingUrl = new URL('https://reklama55.example/og/en/compare.png?ids=999')
    const missingResponse = await missing.handle(new Request(missingUrl), missingUrl)
    expect(missingResponse.status).toBe(200)
    expect(missingResponse.headers.get('Cache-Control')).toBe(OG_DYNAMIC_CACHE_CONTROL)
    expect(missing.renderCount).toBe(1)
    expect(missing.logs).toEqual([])

    const failed = makeHandler({ getAdById: () => Promise.reject(new Error('offline')) })
    const failedUrl = new URL('https://reklama55.example/og/mk/compare.png?ids=999')
    const failedResponse = await failed.handle(new Request(failedUrl), failedUrl)
    expect(failedResponse.status).toBe(200)
    expect(failedResponse.headers.get('Cache-Control')).toBe(OG_FALLBACK_CACHE_CONTROL)
    expect(failed.logs[0]).toMatchObject({
      reason: 'compare_lookup_failed',
      cardKind: 'compare',
      locale: 'mk',
    })
  })

  test('rate-limits only uncached data-backed cards and skips static cards', async () => {
    let limited = false
    let limitCalls = 0
    const harness = makeHandler({
      checkRateLimit: () => {
        limitCalls += 1
        return Promise.resolve(
          limited ? { allowed: false, retryAfterSeconds: 30 } : { allowed: true },
        )
      },
    })
    const homeUrl = new URL('https://reklama55.example/og/mk/home.png')
    const allowed = await harness.handle(new Request(homeUrl), homeUrl)
    expect(allowed.status).toBe(200)
    expect(harness.homeCalls).toBe(1)
    expect(limitCalls).toBe(1)

    limited = true
    const blocked = await harness.handle(new Request(homeUrl), homeUrl)
    expect(blocked.status).toBe(429)
    expect(blocked.headers.get('Cache-Control')).toBe('no-store')
    expect(blocked.headers.get('Retry-After')).toBe('30')
    expect(harness.homeCalls).toBe(1)

    const staticUrl = new URL('https://reklama55.example/og/mk/agent.png')
    const staticResponse = await harness.handle(new Request(staticUrl), staticUrl)
    expect(staticResponse.status).toBe(200)
    expect(limitCalls).toBe(2)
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
