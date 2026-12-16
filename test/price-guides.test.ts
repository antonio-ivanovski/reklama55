import { afterEach, describe, expect, test } from 'bun:test'

import { resolveBrandHub } from '#/lib/brand-hubs'
import type { AdSummary } from '#/lib/domain'
import {
  PRICE_GUIDES,
  PRICE_GUIDE_MAX_YEAR_BANDS,
  PRICE_GUIDE_YEAR_BANDS,
  findPriceGuideForComparable,
  listPriceGuidePairs,
  priceGuideBreadcrumbItems,
  priceGuideCategoryTitle,
  priceGuideDescription,
  priceGuideHeading,
  priceGuideIndexBreadcrumbItems,
  priceGuideIndexDescription,
  priceGuideIndexHeading,
  priceGuideIndexJsonLd,
  priceGuideIndexPath,
  priceGuideIndexTitle,
  priceGuideJsonLd,
  priceGuidePath,
  priceGuideSummary,
  priceGuideTitle,
  priceGuideYearBandLabel,
  resolvePriceGuide,
} from '#/lib/price-guides'
import { SITE_URL } from '#/lib/seo'
import { buildSitemapXml } from '#/server/api/sitemap'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

function stubOfflineFetch(): () => number {
  let fetchCalls = 0
  const offline = Object.assign(
    () => {
      fetchCalls += 1
      return Promise.reject(new Error('offline test'))
    },
    { preconnect: () => undefined },
  )
  globalThis.fetch = offline
  return () => fetchCalls
}

function ad(id: number, title: string): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 5000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: null,
    cityName: null,
    categoryId: 24,
    categoryName: 'Автомобили',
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

function guide(slug: string) {
  const seed = resolvePriceGuide(slug)
  if (!seed) throw new Error(`missing guide fixture: ${slug}`)
  return seed
}

describe('price guide registry', () => {
  test('has a small curated set with unique slugs and verified car brand values', () => {
    expect(PRICE_GUIDES.length).toBeGreaterThanOrEqual(4)
    expect(PRICE_GUIDES.length).toBeLessThanOrEqual(6)
    const slugs = new Set(PRICE_GUIDES.map((seed) => seed.slug))
    expect(slugs.size).toBe(PRICE_GUIDES.length)
    expect(slugs.has('bmw-118')).toBe(true)

    for (const seed of PRICE_GUIDES) {
      expect(seed.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(seed.categoryId).toBe(24)
      expect(seed.categoryHubSlug).toBe('vozila')
      expect(seed.brandFilterKey).toBe('f31')
      expect(seed.modelControlKey).toBe('f32')
      expect(seed.modelLabels.length).toBeGreaterThan(0)
      expect(seed.modelLabels).toContain(seed.modelName)
      const brand = resolveBrandHub(seed.brandHubSlug)
      expect(brand).not.toBeNull()
      expect(brand?.categoryId).toBe(24)
      expect(brand?.value).toBe(seed.brandValue)
      expect(brand?.displayName).toBe(seed.brandName)
    }
  })

  test('resolves curated slugs case-insensitively and rejects everything else', () => {
    expect(resolvePriceGuide('bmw-118')?.brandValue).toBe('84')
    expect(resolvePriceGuide('  VW-GOLF  ')?.slug).toBe('vw-golf')
    expect(resolvePriceGuide('audi-a4')?.brandHubSlug).toBe('audi')
    expect(resolvePriceGuide('unknown-model')).toBeNull()
    expect(resolvePriceGuide('../bmw-118')).toBeNull()
    expect(resolvePriceGuide('')).toBeNull()
    expect(resolvePriceGuide(null)).toBeNull()
  })

  test('keeps bounded year bands with localized labels', () => {
    expect(PRICE_GUIDE_YEAR_BANDS.length).toBeGreaterThan(0)
    expect(PRICE_GUIDE_YEAR_BANDS.length).toBeLessThanOrEqual(PRICE_GUIDE_MAX_YEAR_BANDS)
    expect(PRICE_GUIDE_YEAR_BANDS.map((band) => band.key)).toEqual([
      '2021-2026',
      '2016-2020',
      '2011-2015',
      '2006-2010',
    ])
    for (const band of PRICE_GUIDE_YEAR_BANDS) {
      expect(band.from).toBeLessThan(band.to)
      expect(priceGuideYearBandLabel(band, 'mk')).toBe(band.label)
      expect(priceGuideYearBandLabel(band, 'en')).toBe(band.labelEn)
    }
  })

  test('builds paths, pairs, headings, descriptions and summaries in both locales', () => {
    expect(priceGuidePath('mk', 'bmw-118')).toBe('/mk/prices/bmw-118')
    expect(priceGuideIndexPath('en')).toBe('/en/prices')

    const pairs = listPriceGuidePairs()
    expect(pairs).toHaveLength(PRICE_GUIDES.length + 1)
    expect(pairs[0]).toEqual({ slug: 'index', mk: '/mk/prices', en: '/en/prices' })
    for (const seed of PRICE_GUIDES) {
      expect(pairs).toContainEqual({
        slug: seed.slug,
        mk: `/mk/prices/${seed.slug}`,
        en: `/en/prices/${seed.slug}`,
      })
    }

    const bmw = guide('bmw-118')
    expect(priceGuideHeading('mk', bmw)).toBe('Цени за BMW 118 по години')
    expect(priceGuideTitle('mk', bmw)).toBe('Цени за BMW 118 по години | reklama55')
    expect(priceGuideHeading('en', bmw)).toBe('BMW 118 prices by year')
    expect(priceGuideTitle('en', bmw)).toBe('BMW 118 prices by year | reklama55')
    expect(priceGuideDescription('mk', bmw)).toContain('BMW 118')
    expect(priceGuideDescription('mk', bmw)).toContain('Не е официјална проценка')
    expect(priceGuideDescription('en', bmw)).toContain('BMW 118')
    expect(priceGuideDescription('en', bmw)).toContain('Not an official valuation')
    expect(priceGuideSummary('mk', bmw)).toContain('BMW 118')
    expect(priceGuideSummary('en', bmw)).toContain('BMW 118')
    expect(priceGuideCategoryTitle(bmw, 'en')).toBe('Vehicles')
    expect(priceGuideCategoryTitle(bmw, 'mk')).toBe('Моторни возила')

    expect(priceGuideIndexHeading('mk')).toBe('Цени за автомобили по модел и години')
    expect(priceGuideIndexHeading('en')).toBe('Car prices by model and year')
    expect(priceGuideIndexTitle('en')).toBe('Car prices by model and year | reklama55')
    expect(priceGuideIndexDescription('en')).toContain('not an official valuation')
    expect(priceGuideIndexDescription('mk')).toContain('не официјална проценка')
  })

  test('builds breadcrumbs for the index and one guide', () => {
    const bmw = guide('bmw-118')
    expect(priceGuideIndexBreadcrumbItems('en')).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Car prices by model and year', path: '/en/prices' },
    ])
    expect(priceGuideBreadcrumbItems('en', bmw)).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Listings', path: '/en/search' },
      { name: 'Vehicles', path: '/en/c/vozila' },
      { name: 'BMW', path: '/en/b/bmw' },
      { name: 'BMW 118', path: '/en/prices/bmw-118' },
    ])
  })
})

describe('findPriceGuideForComparable', () => {
  test('matches confident normalized brand and model aliases', () => {
    expect(findPriceGuideForComparable({ brand: 'BMW', model: '118' })?.slug).toBe('bmw-118')
    expect(findPriceGuideForComparable({ brand: ' bmw ', model: ' 118 ' })?.slug).toBe('bmw-118')
    expect(findPriceGuideForComparable({ brand: 'VW Volkswagen', model: 'Golf 7' })?.slug).toBe(
      'vw-golf',
    )
    expect(findPriceGuideForComparable({ brand: 'vw', model: 'golf' })?.slug).toBe('vw-golf')
    expect(findPriceGuideForComparable({ brand: 'Audi', model: 'A4' })?.slug).toBe('audi-a4')
    expect(findPriceGuideForComparable({ brand: 'Renault', model: 'Clio' })?.slug).toBe(
      'renault-clio',
    )
  })

  test('returns null for missing, unknown or ambiguous comparable fields', () => {
    expect(findPriceGuideForComparable({ brand: 'BMW' })).toBeNull()
    expect(findPriceGuideForComparable({ model: '118' })).toBeNull()
    expect(findPriceGuideForComparable({ brand: 'BMW', model: '320' })).toBeNull()
    expect(findPriceGuideForComparable({ brand: 'Toyota', model: '118' })).toBeNull()
    expect(findPriceGuideForComparable({ brand: '', model: '' })).toBeNull()
  })
})

describe('price guide JSON-LD and sitemap', () => {
  test('emits breadcrumb and truthful CollectionPage without offer or valuation markup', () => {
    const bmw = guide('bmw-118')
    const nodes = priceGuideJsonLd('en', bmw, [ad(601, 'BMW 118d'), ad(602, 'BMW 118i')])
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.['@type']).toBe('BreadcrumbList')
    const breadcrumbItems = nodes[0]?.itemListElement
    expect(Array.isArray(breadcrumbItems)).toBe(true)
    if (Array.isArray(breadcrumbItems)) {
      expect(breadcrumbItems).toHaveLength(5)
      expect(breadcrumbItems[4]).toMatchObject({
        '@type': 'ListItem',
        position: 5,
        name: 'BMW 118',
        item: `${SITE_URL}/en/prices/bmw-118`,
      })
    }
    const collection = nodes[1]
    expect(collection?.['@type']).toBe('CollectionPage')
    expect(collection?.['@id']).toBe(`${SITE_URL}/en/prices/bmw-118#collection`)
    expect(collection?.name).toBe('BMW 118 prices by year')
    expect(collection?.url).toBe(`${SITE_URL}/en/prices/bmw-118`)
    expect(collection?.inLanguage).toBe('en-GB')
    const mainEntity = collection?.mainEntity
    expect(mainEntity).toMatchObject({
      '@type': 'ItemList',
      numberOfItems: 2,
      itemListElement: [
        { '@type': 'ListItem', position: 1, url: `${SITE_URL}/en/ad/601`, name: 'BMW 118d' },
        { '@type': 'ListItem', position: 2, url: `${SITE_URL}/en/ad/602`, name: 'BMW 118i' },
      ],
    })
    expect(mainEntity).not.toHaveProperty('@context')
    const serialized = JSON.stringify(nodes)
    expect(serialized).not.toContain('"offers"')
    expect(serialized).not.toContain('aggregateRating')
    expect(serialized).not.toContain('"price"')

    const empty = priceGuideJsonLd('en', bmw, [])
    expect(empty[1]).not.toHaveProperty('mainEntity')
  })

  test('index JSON-LD lists only curated guide pages', () => {
    const nodes = priceGuideIndexJsonLd('mk')
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.['@type']).toBe('BreadcrumbList')
    const collection = nodes[1]
    expect(collection?.['@type']).toBe('CollectionPage')
    expect(collection?.['@id']).toBe(`${SITE_URL}/mk/prices#collection`)
    expect(collection?.url).toBe(`${SITE_URL}/mk/prices`)
    expect(collection?.mainEntity).toMatchObject({
      '@type': 'ItemList',
      numberOfItems: PRICE_GUIDES.length,
      itemListElement: PRICE_GUIDES.map((seed, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${SITE_URL}/mk/prices/${seed.slug}`,
        name: priceGuideHeading('mk', seed),
      })),
    })
  })

  test('sitemap includes the static index and guide pairs without upstream calls', async () => {
    const fetchCalls = stubOfflineFetch()
    const xml = await buildSitemapXml()
    expect(fetchCalls()).toBe(0)
    for (const pair of listPriceGuidePairs()) {
      expect(xml).toContain(`${SITE_URL}${pair.mk}</loc>`)
      expect(xml).toContain(`${SITE_URL}${pair.en}</loc>`)
    }
    expect(xml).toContain(`${SITE_URL}/mk/prices</loc>`)
    expect(xml).toContain(`${SITE_URL}/en/prices/bmw-118</loc>`)
    const guideBlock = xml.slice(
      xml.indexOf(`${SITE_URL}/en/prices/bmw-118</loc>`) - 200,
      xml.indexOf(`${SITE_URL}/en/prices/bmw-118</loc>`) + 500,
    )
    expect(guideBlock).toContain('hreflang="mk"')
    expect(guideBlock).toContain('hreflang="en"')
    expect(guideBlock).toContain(`${SITE_URL}/mk/prices/bmw-118`)
  })
})
