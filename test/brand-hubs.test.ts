import { afterEach, describe, expect, test } from 'bun:test'

import {
  BRAND_HUBS,
  brandHubBreadcrumbItems,
  brandHubDescription,
  brandHubFilterApplied,
  brandHubHeading,
  brandHubJsonLd,
  brandHubPath,
  brandHubSearchState,
  brandHubTitle,
  brandHubVisibleItems,
  brandHubsForCategory,
  listBrandHubPairs,
  resolveBrandHub,
} from '#/lib/brand-hubs'
import type { AdSummary } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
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
    categoryId: 24,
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

describe('brand hub registry', () => {
  test('has unique slugs and unique filter values per category', () => {
    const slugs = new Set(BRAND_HUBS.map((seed) => seed.slug))
    expect(slugs.size).toBe(BRAND_HUBS.length)
    expect(BRAND_HUBS.length).toBeGreaterThanOrEqual(55)

    const values = new Set<string>()
    for (const seed of BRAND_HUBS) {
      expect(seed.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(seed.brandLabel.trim().length).toBeGreaterThan(0)
      expect(seed.value).toMatch(/^\d+$/)
      expect(seed.filterKey).toMatch(/^f\d+$/)
      expect(seed.categoryHubSlug).toBe(
        seed.categoryId === 24
          ? 'vozila'
          : seed.categoryId === 559
            ? 'telefoni'
            : seed.categoryId === 582 || seed.categoryId === 583
              ? 'kompjuteri'
              : 'multimedia',
      )
      const key = `${seed.categoryId}:${seed.filterKey}:${seed.value}`
      expect(values.has(key)).toBe(false)
      values.add(key)
      if (seed.categoryId === 24) expect(seed.modelControlKey).toBe('f32')
      else expect(seed.modelControlKey).toBeUndefined()
    }
  })

  test('covers the seeded categories with verified counts', () => {
    const counts = new Map<number, number>()
    for (const seed of BRAND_HUBS)
      counts.set(seed.categoryId, (counts.get(seed.categoryId) ?? 0) + 1)
    expect(Object.fromEntries(counts)).toEqual({
      24: 30,
      559: 13,
      582: 8,
      583: 8,
      638: 7,
      640: 8,
    })
    expect(brandHubsForCategory(24).some((seed) => seed.slug === 'bmw')).toBe(true)
    expect(brandHubsForCategory(999_999)).toEqual([])
  })

  test('resolves slugs case-insensitively and trims input', () => {
    expect(resolveBrandHub('bmw')?.value).toBe('84')
    expect(resolveBrandHub('  BMW  ')?.slug).toBe('bmw')
    expect(resolveBrandHub('mercedes-benz')?.categoryId).toBe(24)
    expect(resolveBrandHub('nepostoi')).toBeNull()
    expect(resolveBrandHub('')).toBeNull()
    expect(resolveBrandHub(null)).toBeNull()
  })

  test('keeps the live-verified Toshiba laptop value distinct from "Other"', () => {
    const toshiba = resolveBrandHub('toshiba')
    expect(toshiba?.categoryId).toBe(582)
    expect(toshiba?.value).toBe('3088')
    const toshibaTv = resolveBrandHub('toshiba-tv')
    expect(toshibaTv?.value).toBe('3271')
  })

  test('builds paths, pairs and brand search state', () => {
    expect(brandHubPath('mk', 'bmw')).toBe('/mk/b/bmw')
    expect(brandHubPath('en', 'apple-iphone')).toBe('/en/b/apple-iphone')

    const pairs = listBrandHubPairs()
    expect(pairs).toHaveLength(BRAND_HUBS.length)
    for (const pair of pairs) {
      expect(pair.mk).toBe(`/mk/b/${pair.slug}`)
      expect(pair.en).toBe(`/en/b/${pair.slug}`)
    }

    const bmw = resolveBrandHub('bmw')
    if (!bmw) throw new Error('missing bmw fixture')
    expect(brandHubSearchState(bmw)).toEqual({ cat: 24, f31: '84' })
  })

  test('derives headings, titles, descriptions and breadcrumbs', () => {
    const bmw = resolveBrandHub('bmw')
    if (!bmw) throw new Error('missing bmw fixture')
    expect(brandHubHeading('mk', bmw)).toBe('BMW огласи — Моторни возила')
    expect(brandHubHeading('en', bmw)).toBe('BMW listings — Vehicles')
    expect(brandHubTitle('mk', bmw, 42)).toBe(
      'BMW огласи — Моторни возила — 42 резултати | reklama55',
    )
    expect(brandHubTitle('en', bmw)).toBe('BMW listings — Vehicles | reklama55')
    expect(brandHubDescription('mk', bmw)).toContain('BMW')
    expect(brandHubDescription('mk', bmw)).toContain('reklama55')
    expect(brandHubDescription('en', bmw)).toContain('Vehicles')
    expect(brandHubBreadcrumbItems('en', bmw)).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Listings', path: '/en/search' },
      { name: 'Vehicles', path: '/en/c/vozila' },
      { name: 'BMW', path: '/en/b/bmw' },
    ])
  })

  test('builds truthful CollectionPage JSON-LD with nested ItemList', () => {
    const bmw = resolveBrandHub('bmw')
    if (!bmw) throw new Error('missing bmw fixture')
    const visible = [ad(601, 'BMW 320d'), ad(602, 'BMW X5')]
    const nodes = brandHubJsonLd('en', bmw, visible)
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.['@type']).toBe('BreadcrumbList')
    const breadcrumbItems = nodes[0]?.itemListElement
    expect(Array.isArray(breadcrumbItems)).toBe(true)
    if (Array.isArray(breadcrumbItems)) {
      expect(breadcrumbItems).toHaveLength(4)
      expect(breadcrumbItems[3]).toMatchObject({
        '@type': 'ListItem',
        position: 4,
        name: 'BMW',
        item: `${SITE_URL}/en/b/bmw`,
      })
    }

    const collection = nodes[1]
    expect(collection?.['@type']).toBe('CollectionPage')
    expect(collection?.['@id']).toBe(`${SITE_URL}/en/b/bmw#collection`)
    expect(collection?.name).toBe('BMW listings — Vehicles')
    expect(collection?.url).toBe(`${SITE_URL}/en/b/bmw`)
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
        { '@type': 'ListItem', position: 1, url: `${SITE_URL}/en/ad/601`, name: 'BMW 320d' },
        { '@type': 'ListItem', position: 2, url: `${SITE_URL}/en/ad/602`, name: 'BMW X5' },
      ],
    })
    expect(mainEntity).not.toHaveProperty('@context')
  })

  test('dedupes visible listings promoted-first for grid and JSON-LD parity', () => {
    const promoted = {
      ...ad(601, 'BMW 320d'),
      badges: { ...ad(601, 'BMW 320d').badges, promoted: true },
    }
    const visible = brandHubVisibleItems({
      promoted: [promoted],
      organic: [ad(601, 'BMW 320d'), ad(602, 'BMW X5'), ad(603, 'BMW 118')],
      items: [ad(602, 'BMW X5'), ad(601, 'BMW 320d')],
    })
    expect(visible.map((item) => item.id)).toEqual([601, 602, 603])
  })

  test('requires the seed filter to survive schema validation', () => {
    const bmw = resolveBrandHub('bmw')
    if (!bmw) throw new Error('missing bmw fixture')
    const validSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          display: 'combobox',
          group: 'primary',
          options: [{ value: '84', label: 'BMW' }],
        },
      ],
    }
    expect(brandHubFilterApplied(bmw, { cat: 24, f31: '84' }, validSchema)).toBe(true)
    // Dropped filter, wrong category, unknown option and missing control all fail closed.
    expect(brandHubFilterApplied(bmw, { cat: 24 }, validSchema)).toBe(false)
    expect(brandHubFilterApplied(bmw, { cat: 157, f31: '84' }, validSchema)).toBe(false)
    expect(brandHubFilterApplied(bmw, { cat: 24, f31: '999' }, validSchema)).toBe(false)
    expect(
      brandHubFilterApplied(bmw, { cat: 24, f31: '84' }, { categoryId: 24, controls: [] }),
    ).toBe(false)
  })
})

describe('brand hub sitemap entries', () => {
  test('includes every brand hub with locale alternates', async () => {
    stubOfflineFetch()
    const xml = await buildSitemapXml()

    for (const pair of listBrandHubPairs()) {
      expect(xml).toContain(`${SITE_URL}${pair.mk}</loc>`)
      expect(xml).toContain(`${SITE_URL}${pair.en}</loc>`)
    }
    const bmwBlock = xml.slice(
      xml.indexOf(`${SITE_URL}/mk/b/bmw</loc>`) - 200,
      xml.indexOf(`${SITE_URL}/mk/b/bmw</loc>`) + 500,
    )
    expect(bmwBlock).toContain('hreflang="mk"')
    expect(bmwBlock).toContain('hreflang="en"')
    expect(bmwBlock).toContain(`${SITE_URL}/en/b/bmw`)

    const urlCount = xml.match(/<url>/g)?.length ?? 0
    expect(urlCount).toBeGreaterThan(BRAND_HUBS.length * 2)
    expect(urlCount).toBeLessThan(300)
  })
})
