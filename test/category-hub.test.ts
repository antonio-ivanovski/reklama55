import { afterEach, describe, expect, test } from 'bun:test'

import { CURATED_CATEGORIES, curatedCategoryTitle } from '#/lib/catalog'
import {
  categoryHubBreadcrumbItems,
  categoryHubDescription,
  categoryHubJsonLd,
  categoryHubPath,
  categoryHubTitle,
  curatedCategoryHubSlugForSearch,
  getCategoryHubSlug,
  listCategoryHubPairs,
  listCategoryHubPaths,
  resolveCategoryHub,
} from '#/lib/category-hubs'
import type { AdSummary, SearchResult } from '#/lib/domain'
import { SITE_URL } from '#/lib/seo'
import { buildSitemapXml } from '#/server/api/sitemap'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function stubOfflineFetch(): void {
  const offline = Object.assign(() => Promise.reject(new Error('offline test')), {
    preconnect: () => undefined,
  })
  globalThis.fetch = offline
}

function ad(id: number, title: string): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: null,
    cityName: null,
    categoryId: 1,
    categoryName: 'Моторни возила',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: {
      promoted: false,
      highlighted: false,
      company: false,
      isNew: false,
      urgent: false,
    },
  }
}

describe('category hub helpers', () => {
  test('builds locale paths and resolves curated slugs', () => {
    expect(categoryHubPath('mk', 'vozila')).toBe('/mk/c/vozila')
    expect(categoryHubPath('en', 'nedviznini')).toBe('/en/c/nedviznini')
    expect(getCategoryHubSlug(1)).toBe('vozila')
    expect(getCategoryHubSlug(157)).toBe('nedviznini')
    expect(getCategoryHubSlug(999_999)).toBeNull()
    expect(getCategoryHubSlug(null)).toBeNull()
    expect(resolveCategoryHub('vozila')?.id).toBe(1)
    expect(resolveCategoryHub('  VOZILA  ')?.slug).toBe('vozila')
    expect(resolveCategoryHub('nepostoi')).toBeNull()
    expect(resolveCategoryHub('')).toBeNull()
  })

  test('clean curated category-only searches redirect to their hub', () => {
    expect(curatedCategoryHubSlugForSearch({ cat: 1 })).toBe('vozila')
    expect(curatedCategoryHubSlugForSearch({ cat: 157, view: 'grid' })).toBe('nedviznini')
    expect(curatedCategoryHubSlugForSearch({ cat: 1, sort: 'newest' })).toBe('vozila')
    expect(curatedCategoryHubSlugForSearch({ cat: 24 })).toBeNull()
    expect(curatedCategoryHubSlugForSearch({ cat: 1, q: 'bmw' })).toBeNull()
    expect(curatedCategoryHubSlugForSearch({ cat: 1, city: 1 })).toBeNull()
    expect(curatedCategoryHubSlugForSearch({ cat: 1, f31: '84' })).toBeNull()
    expect(curatedCategoryHubSlugForSearch({ cat: 1, sort: 'price_asc' })).toBeNull()
    expect(curatedCategoryHubSlugForSearch({})).toBeNull()
  })

  test('lists both locales for every curated category', () => {
    const entries = listCategoryHubPaths()
    expect(entries).toHaveLength(CURATED_CATEGORIES.length * 2)
    expect(new Set(entries.map((entry) => entry.path)).size).toBe(entries.length)

    for (const category of CURATED_CATEGORIES) {
      for (const locale of ['mk', 'en'] as const) {
        const expectedPath = `/${locale}/c/${category.slug}`
        const entry = entries.find((item) => item.locale === locale && item.slug === category.slug)
        expect(entry).toEqual({
          id: category.id,
          slug: category.slug,
          locale,
          path: expectedPath,
          title: curatedCategoryTitle(category, locale),
        })
      }
    }

    const pairs = listCategoryHubPairs()
    expect(pairs).toHaveLength(CURATED_CATEGORIES.length)
    for (const pair of pairs) {
      expect(pair.mk).toBe(`/mk/c/${pair.slug}`)
      expect(pair.en).toBe(`/en/c/${pair.slug}`)
    }
  })

  test('derives titles, descriptions and breadcrumbs from curated labels', () => {
    const vehicles = CURATED_CATEGORIES[0]
    if (!vehicles) throw new Error('missing curated category fixture')
    expect(categoryHubTitle('mk', vehicles, 42)).toBe('Моторни возила — 42 резултати | reklama55')
    expect(categoryHubTitle('en', vehicles)).toBe('Vehicles | reklama55')
    expect(categoryHubDescription('mk', vehicles)).toContain(vehicles.mk)
    expect(categoryHubDescription('mk', vehicles)).toContain('reklama55')
    expect(categoryHubDescription('en', vehicles)).toContain(vehicles.en)
    expect(categoryHubBreadcrumbItems('en', vehicles)).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Listings', path: '/en/search' },
      { name: 'Vehicles', path: '/en/c/vozila' },
    ])
  })

  test('builds truthful CollectionPage JSON-LD with nested ItemList', () => {
    const property = CURATED_CATEGORIES.find((category) => category.slug === 'nedviznini')
    if (!property) throw new Error('missing curated category fixture')
    const result: Pick<SearchResult, 'items'> = { items: [ad(501, 'Стан 60м2'), ad(502, 'Куќа')] }
    const nodes = categoryHubJsonLd('en', property, result)
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.['@type']).toBe('BreadcrumbList')

    const collection = nodes[1]
    expect(collection?.['@type']).toBe('CollectionPage')
    expect(collection?.['@id']).toBe(`${SITE_URL}/en/c/nedviznini#collection`)
    expect(collection?.name).toBe('Property')
    expect(collection?.url).toBe(`${SITE_URL}/en/c/nedviznini`)
    expect(collection?.inLanguage).toBe('en-GB')
    expect(collection?.isPartOf).toEqual({
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'reklama55',
      url: SITE_URL,
    })
    const mainEntity = collection?.mainEntity
    expect(mainEntity).toMatchObject({
      '@type': 'ItemList',
      numberOfItems: 2,
      itemListElement: [
        { '@type': 'ListItem', position: 1, url: `${SITE_URL}/en/ad/501`, name: 'Стан 60м2' },
        { '@type': 'ListItem', position: 2, url: `${SITE_URL}/en/ad/502`, name: 'Куќа' },
      ],
    })
    expect(mainEntity).not.toHaveProperty('@context')
  })

  test('dedupes promoted-first visible listings before capping category hub JSON-LD', () => {
    const property = CURATED_CATEGORIES.find((category) => category.slug === 'nedviznini')
    if (!property) throw new Error('missing curated category fixture')
    const promoted = {
      ...ad(501, 'Промовиран стан'),
      badges: { ...ad(501, 'Промовиран стан').badges, promoted: true },
    }
    const organic = Array.from({ length: 12 }, (_, index) => ad(501 + index, `Оглас ${index + 1}`))
    const nodes = categoryHubJsonLd('mk', property, {
      promoted: [promoted, { ...promoted, title: 'Дупликат промовиран' }],
      organic: [ad(501, 'Дупликат во органски'), ...organic, ad(502, 'Дупликат 502')],
      items: [ad(502, 'Стан 502'), promoted, ...organic],
    })
    const mainEntity = nodes[1]?.mainEntity as {
      numberOfItems: number
      itemListElement: Array<Record<string, unknown>>
    }
    expect(mainEntity.numberOfItems).toBe(10)
    expect(mainEntity.itemListElement).toHaveLength(10)
    expect(mainEntity.itemListElement.map((item) => item.position)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(mainEntity.itemListElement.map((item) => item.url)).toEqual(
      [501, 502, 503, 504, 505, 506, 507, 508, 509, 510].map((id) => `${SITE_URL}/mk/ad/${id}`),
    )
    expect(mainEntity.itemListElement[0]?.name).toBe('Промовиран стан')
  })
})

describe('category hub sitemap entries', () => {
  test('includes every hub with locale alternates instead of curated category searches', async () => {
    stubOfflineFetch()
    const xml = await buildSitemapXml()

    for (const entry of listCategoryHubPaths()) {
      expect(xml).toContain(`${SITE_URL}${entry.path}</loc>`)
    }
    expect(xml).not.toContain(`${SITE_URL}/mk/search?cat=1</loc>`)
    expect(xml).not.toContain(`${SITE_URL}/en/search?cat=157</loc>`)
    expect(xml).toContain(`${SITE_URL}/mk/search?cat=24</loc>`)
    expect(xml).toContain('hreflang="mk"')
    expect(xml).toContain('hreflang="en"')
    expect(xml).toContain('hreflang="x-default"')

    const urlCount = xml.match(/<url>/g)?.length ?? 0
    expect(urlCount).toBeGreaterThan(30)
    // Bounded static set: pages + category hubs + brand hubs + key searches (+ capped cities).
    expect(urlCount).toBeLessThan(300)
  })
})
