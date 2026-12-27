import { describe, expect, test } from 'bun:test'

import {
  BROWSE_CATEGORIES,
  BROWSE_CITIES,
  BROWSE_CITY_GUIDE_CATEGORIES,
  BROWSE_CITY_GUIDE_LANDINGS,
  BROWSE_LANDINGS,
  BROWSE_MAX_LISTINGS,
  BROWSE_MIN_INDEXABLE_LISTINGS,
  browseCategoryCityGuideLandings,
  browseCityGuideLandings,
  browseIndexAbout,
  browseIndexBreadcrumbItems,
  browseIndexDescription,
  browseIndexHeading,
  browseIndexIntro,
  browseIndexJsonLd,
  browseIndexPath,
  browseIndexTitle,
  browseLandingAbout,
  browseLandingBreadcrumbItems,
  browseLandingDescription,
  browseLandingHeading,
  browseLandingIntro,
  browseLandingJsonLd,
  browseLandingPath,
  browseLandingSlug,
  browseLandingTitle,
  browseLandingVisibleItems,
  browseSearchPath,
  browseSearchState,
  browseSitemapPairs,
  buildBrowseSummary,
  isIndexableBrowseLanding,
  resolveBrowseLanding,
  type BrowseLanding,
} from '#/lib/browse'
import type { AdSummary } from '#/lib/domain'
import { searchCardForState } from '#/lib/og-card'
import { buildPageHead } from '#/lib/page-head'
import type { SearchUrlState } from '#/lib/search-params'
import { SITE_URL } from '#/lib/seo'

function ad(id: number, title = `Ad ${id}`): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 5000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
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

function landing(slug: string): BrowseLanding {
  const found = resolveBrowseLanding(slug)
  if (!found) throw new Error(`missing browse landing fixture: ${slug}`)
  return found
}

interface ItemListShape {
  '@type': string
  numberOfItems: number
  itemListElement: Array<{ '@type': string; position: number; url: string; name: string }>
}

function isItemList(value: unknown): value is ItemListShape {
  if (typeof value !== 'object' || value === null) return false
  return (
    Reflect.get(value, '@type') === 'ItemList' &&
    typeof Reflect.get(value, 'numberOfItems') === 'number' &&
    Array.isArray(Reflect.get(value, 'itemListElement'))
  )
}

describe('browse registry', () => {
  test('uses the live-verified subcategory and city ids with unique stable slugs', () => {
    expect(BROWSE_CATEGORIES.map((category) => category.id)).toEqual([
      24, 158, 159, 559, 581, 582, 63,
    ])
    expect(Object.fromEntries(BROWSE_CATEGORIES.map((item) => [item.id, item.mk]))).toEqual({
      24: 'Автомобили',
      158: 'Куќи / Вили',
      159: 'Станови',
      559: 'Мобилни телефони',
      581: 'Десктоп компјутери',
      582: 'Лаптоп компјутери',
      63: 'Гуми',
    })
    expect(BROWSE_CITIES.map((city) => [city.id, city.slug, city.mk])).toEqual([
      [1, 'skopje', 'Скопје'],
      [2, 'bitola', 'Битола'],
      [3, 'kumanovo', 'Куманово'],
      [4, 'prilep', 'Прилеп'],
      [5, 'tetovo', 'Тетово'],
      [6, 'veles', 'Велес'],
      [7, 'stip', 'Штип'],
      [8, 'ohrid', 'Охрид'],
    ])
    expect(BROWSE_CITY_GUIDE_CATEGORIES.map((category) => category.id)).toEqual([24, 159, 559, 582])
    expect(BROWSE_CITY_GUIDE_LANDINGS).toHaveLength(32)
    expect(BROWSE_LANDINGS).toHaveLength(7 + 8 + 32)

    const slugs = BROWSE_LANDINGS.map((item) => item.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const item of BROWSE_LANDINGS) {
      expect(item.slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(resolveBrowseLanding(item.slug)).toBe(item)
      expect(browseLandingSlug(item.state)).toBe(item.slug)
    }

    const skopje = BROWSE_CITIES[0]
    const cars = BROWSE_CATEGORIES[0]
    if (!skopje || !cars) throw new Error('missing registry fixtures')
    expect(browseCityGuideLandings(skopje).map((item) => item.slug)).toEqual([
      'skopje-avtomobili',
      'skopje-stanovi',
      'skopje-mobilni-telefoni',
      'skopje-laptopi',
    ])
    expect(browseCategoryCityGuideLandings(cars)).toHaveLength(8)
  })

  test('builds locale paths and resolves curated slugs only', () => {
    expect(browseIndexPath('mk')).toBe('/mk/browse')
    expect(browseIndexPath('en')).toBe('/en/browse')
    expect(browseLandingPath('mk', 'skopje-avtomobili')).toBe('/mk/browse/skopje-avtomobili')

    expect(resolveBrowseLanding(' SKOPJE ')?.kind).toBe('city')
    expect(resolveBrowseLanding('skopje-avtomobili')?.kind).toBe('city-category')
    expect(resolveBrowseLanding('avtomobili')?.kind).toBe('category')
    expect(resolveBrowseLanding('nepostoi')).toBeNull()
    expect(resolveBrowseLanding('../skopje')).toBeNull()
    expect(resolveBrowseLanding('')).toBeNull()
    expect(resolveBrowseLanding(null)).toBeNull()
  })

  test('lists /browse and every curated landing in bilingual sitemap pairs', () => {
    const pairs = browseSitemapPairs()
    expect(pairs).toHaveLength(BROWSE_LANDINGS.length + 1)
    expect(pairs[0]).toEqual({ mk: '/mk/browse', en: '/en/browse' })
    expect(pairs[1]).toEqual({ mk: '/mk/browse/avtomobili', en: '/en/browse/avtomobili' })
    expect(pairs).toContainEqual({
      mk: '/mk/browse/skopje',
      en: '/en/browse/skopje',
    })
    expect(pairs).toContainEqual({
      mk: '/mk/browse/ohrid-stanovi',
      en: '/en/browse/ohrid-stanovi',
    })
    expect(new Set(pairs.map((pair) => pair.mk)).size).toBe(pairs.length)
    expect(new Set(pairs.map((pair) => pair.en)).size).toBe(pairs.length)
    for (const pair of pairs) {
      expect(pair.mk.startsWith('/mk/browse')).toBe(true)
      expect(pair.en).toBe(pair.mk.replace(/^\/mk/, '/en'))
      expect(pair.mk).not.toContain('/search')
    }
  })
})

describe('browseLandingSlug', () => {
  test('maps exact curated category, city and combined clean states', () => {
    expect(browseLandingSlug({ cat: 24 })).toBe('avtomobili')
    expect(browseLandingSlug({ cat: 158 })).toBe('kuki-vili')
    expect(browseLandingSlug({ cat: 159 })).toBe('stanovi')
    expect(browseLandingSlug({ cat: 559 })).toBe('mobilni-telefoni')
    expect(browseLandingSlug({ cat: 581 })).toBe('desktop-kompjuteri')
    expect(browseLandingSlug({ cat: 582 })).toBe('laptopi')
    expect(browseLandingSlug({ cat: 63 })).toBe('gumi')
    expect(browseLandingSlug({ city: 1 })).toBe('skopje')
    expect(browseLandingSlug({ city: 7 })).toBe('stip')
    expect(browseLandingSlug({ city: 8 })).toBe('ohrid')
    expect(browseLandingSlug({ cat: 24, city: 1 })).toBe('skopje-avtomobili')
    expect(browseLandingSlug({ city: 8, cat: 159 })).toBe('ohrid-stanovi')
    expect(browseLandingSlug({ cat: 582, city: 2 })).toBe('bitola-laptopi')

    // Presentation/default keys do not change the underlying clean state.
    expect(browseLandingSlug({ cat: 24, view: 'grid' })).toBe('avtomobili')
    expect(browseLandingSlug({ cat: 24, city: 1, view: 'grid' })).toBe('skopje-avtomobili')
    expect(browseLandingSlug({ cat: 24, sort: 'newest' })).toBe('avtomobili')
  })

  test('rejects non-curated, unsupported and non-clean search states', () => {
    const withLegacyPage: SearchUrlState = Object.assign({ cat: 24 } satisfies SearchUrlState, {
      page: 2,
    })
    const rejected: SearchUrlState[] = [
      {},
      { cat: 1 },
      { cat: 1256 },
      { cat: 999_999 },
      { city: 9 },
      { city: 10 },
      { city: 999_999 },
      { cat: 158, city: 1 },
      { cat: 581, city: 1 },
      { cat: 63, city: 1 },
      { cat: 24, city: 10 },
      { cat: 24, q: 'bmw' },
      { city: 1, q: 'стан' },
      { cat: 24, priceFrom: 1000 },
      { city: 1, priceTo: 500 },
      { cat: 24, f31: '84' },
      { cat: 24, city: 1, f31: '84' },
      { cat: 24, sort: 'price_asc' },
      { city: 1, sort: 'price_asc' },
      withLegacyPage,
    ]
    for (const state of rejected) {
      expect(browseLandingSlug(state)).toBeNull()
    }
  })

  test('keeps open-in-search links non-clean so redirects never self-loop', () => {
    for (const item of BROWSE_LANDINGS) {
      const state = browseSearchState(item)
      expect(state).toEqual({ ...item.state, sort: 'price_asc' })
      expect(browseLandingSlug(state)).toBeNull()
      const path = browseSearchPath('en', item)
      expect(path.startsWith('/en/search?')).toBe(true)
      expect(path).toContain('sort=price_asc')
      if (item.category) expect(path).toContain(`cat=${item.category.id}`)
      if (item.city) expect(path).toContain(`city=${item.city.id}`)
      expect(path).not.toContain('view=')
    }
  })
})

describe('browse indexability and copy', () => {
  test('gates sparse and invalid totals', () => {
    expect(BROWSE_MIN_INDEXABLE_LISTINGS).toBeGreaterThan(1)
    expect(isIndexableBrowseLanding(0)).toBe(false)
    expect(isIndexableBrowseLanding(1)).toBe(false)
    expect(isIndexableBrowseLanding(BROWSE_MIN_INDEXABLE_LISTINGS - 1)).toBe(false)
    expect(isIndexableBrowseLanding(BROWSE_MIN_INDEXABLE_LISTINGS)).toBe(true)
    expect(isIndexableBrowseLanding(25_000)).toBe(true)
    expect(isIndexableBrowseLanding(null)).toBe(false)
    expect(isIndexableBrowseLanding(undefined)).toBe(false)
    expect(isIndexableBrowseLanding(Number.NaN)).toBe(false)
    expect(isIndexableBrowseLanding(Number.POSITIVE_INFINITY)).toBe(false)
  })

  test('builds localized index headings, descriptions and about copy', () => {
    expect(browseIndexHeading('mk')).toBe('Разгледај огласи по град и категорија')
    expect(browseIndexHeading('en')).toBe('Browse listings by city and category')
    expect(browseIndexTitle('en')).toBe('Browse listings by city and category | reklama55')
    for (const locale of ['mk', 'en'] as const) {
      expect(browseIndexDescription(locale)).toContain('Reklama5')
      expect(browseIndexDescription(locale)).toContain('reklama55')
      expect(browseIndexDescription(locale).length).toBeLessThanOrEqual(300)
      expect(browseIndexIntro(locale)).toContain('Reklama5')
      expect(browseIndexAbout(locale)).toContain('Reklama5')
      expect(browseIndexAbout(locale)).toMatch(locale === 'mk' ? /независен/ : /independent/)
    }
  })

  test('builds localized landing headings, descriptions and summaries', () => {
    const cars = landing('avtomobili')
    const skopje = landing('skopje')
    const combo = landing('skopje-avtomobili')

    expect(browseLandingHeading('en', cars)).toBe('Cars across North Macedonia')
    expect(browseLandingHeading('mk', cars)).toBe('Автомобили низ Македонија')
    expect(browseLandingHeading('en', skopje)).toBe('Listings in Skopje')
    expect(browseLandingHeading('mk', skopje)).toBe('Огласи во Скопје')
    expect(browseLandingHeading('en', combo)).toBe('Cars in Skopje')
    expect(browseLandingHeading('mk', combo)).toBe('Автомобили во Скопје')

    expect(browseLandingTitle('en', combo, 42)).toBe('Cars in Skopje — 42 results | reklama55')
    expect(browseLandingTitle('mk', skopje)).toBe('Огласи во Скопје | reklama55')
    for (const locale of ['mk', 'en'] as const) {
      for (const item of [cars, skopje, combo]) {
        const description = browseLandingDescription(locale, item, 42)
        expect(description.length).toBeLessThanOrEqual(300)
        expect(description).toContain('reklama55')
        expect(description).not.toMatch(/\bcategorized\b/)
        expect(browseLandingIntro(locale, item, 42)).toContain('Reklama5')
        expect(browseLandingAbout(locale, item)).toMatch(
          locale === 'mk' ? /независен/ : /independent/,
        )
      }
    }
    expect(browseLandingDescription('en', combo, 42)).toContain('Cars in Skopje')
    expect(browseLandingDescription('en', combo, 42)).toContain('Compare brand, model')
    expect(browseLandingDescription('mk', skopje, 42)).toContain('активни огласи')
    expect(browseLandingIntro('en', skopje, 42)).toContain('Skopje')
    expect(browseLandingIntro('en', combo, 42)).toContain('Cars')
    expect(browseLandingAbout('mk', skopje)).not.toMatch(/categorized/)

    const summary = buildBrowseSummary('en', combo, {
      total: 42,
      ads: [
        {
          id: 501,
          title: 'BMW 320d',
          price: { kind: 'fixed', amount: 9000, currency: 'EUR', previousAmount: null },
          cityName: 'Skopje',
          promoted: false,
          categoryId: 24,
        },
      ],
    })
    expect(summary.title).toBe('Cars in Skopje — 42 results | reklama55')
    expect(summary.shareTitle).toBe('Cars in Skopje — 42 results')
    expect(summary.description).toContain('Cars in Skopje')
    expect(summary.imageAlt).toContain('Cars in Skopje')
    expect(summary.card.kind).toBe('search')
    expect(summary.card.eyebrow).toBe('City & category')
    expect(summary.card.tone).toBe('butter')
    expect(summary.card.count?.value).toBe('42')
    expect(summary.card.chips).toContain('Category: Cars')
    expect(summary.card.chips).toContain('Location: Skopje')
    expect(summary.card.listings).toHaveLength(1)
    expect(summary.card.listings[0]?.title).toBe('BMW 320d')

    const citySummary = buildBrowseSummary('mk', skopje)
    expect(citySummary.card.eyebrow).toBe('Град')
    expect(citySummary.card.chips).toContain('Категорија: Сите категории')
    expect(citySummary.card.chips).toContain('Локација: Скопје')
    expect(citySummary.card.count).toBeNull()
  })
})

describe('browse breadcrumbs, JSON-LD, head and listings', () => {
  test('builds consistent breadcrumb trails', () => {
    expect(browseIndexBreadcrumbItems('en')).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Browse', path: '/en/browse' },
    ])
    expect(browseLandingBreadcrumbItems('en', landing('avtomobili'))).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Browse', path: '/en/browse' },
      { name: 'Cars', path: '/en/browse/avtomobili' },
    ])
    expect(browseLandingBreadcrumbItems('mk', landing('skopje'))).toEqual([
      { name: 'Дома', path: '/mk' },
      { name: 'Разгледај', path: '/mk/browse' },
      { name: 'Скопје', path: '/mk/browse/skopje' },
    ])
    expect(browseLandingBreadcrumbItems('en', landing('skopje-avtomobili'))).toEqual([
      { name: 'Home', path: '/en' },
      { name: 'Browse', path: '/en/browse' },
      { name: 'Skopje', path: '/en/browse/skopje' },
      { name: 'Cars in Skopje', path: '/en/browse/skopje-avtomobili' },
    ])
  })

  test('emits truthful index and landing CollectionPage JSON-LD', () => {
    const indexNodes = browseIndexJsonLd('en')
    expect(indexNodes).toHaveLength(2)
    expect(indexNodes[0]?.['@type']).toBe('BreadcrumbList')
    const indexCollection = indexNodes[1]
    expect(indexCollection?.['@type']).toBe('CollectionPage')
    expect(indexCollection?.['@id']).toBe(`${SITE_URL}/en/browse#collection`)
    expect(indexCollection?.url).toBe(`${SITE_URL}/en/browse`)
    expect(indexCollection?.inLanguage).toBe('en-GB')
    expect(indexCollection?.isPartOf).toEqual({
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: 'reklama55',
      url: SITE_URL,
    })
    const indexList = indexCollection?.mainEntity
    expect(isItemList(indexList)).toBe(true)
    if (!isItemList(indexList)) throw new Error('missing browse index ItemList')
    expect(indexList['@type']).toBe('ItemList')
    expect(indexList.numberOfItems).toBe(BROWSE_LANDINGS.length)
    expect(indexList.itemListElement).toHaveLength(BROWSE_LANDINGS.length)
    expect(indexList.itemListElement[0]).toMatchObject({
      position: 1,
      url: `${SITE_URL}/en/browse/avtomobili`,
      name: 'Cars across North Macedonia',
    })
    expect(indexList).not.toHaveProperty('@context')

    const combo = landing('skopje-avtomobili')
    const nodes = browseLandingJsonLd('en', combo, [ad(601), ad(602, 'Audi A4')])
    expect(nodes).toHaveLength(2)
    expect(nodes[0]?.['@type']).toBe('BreadcrumbList')
    const collection = nodes[1]
    expect(collection?.['@type']).toBe('CollectionPage')
    expect(collection?.['@id']).toBe(`${SITE_URL}/en/browse/skopje-avtomobili#collection`)
    expect(collection?.url).toBe(`${SITE_URL}/en/browse/skopje-avtomobili`)
    expect(collection?.name).toBe('Cars in Skopje')
    expect(collection?.description).toBe(browseLandingDescription('en', combo))
    const list = collection?.mainEntity
    expect(isItemList(list)).toBe(true)
    if (!isItemList(list)) throw new Error('missing browse landing ItemList')
    expect(list['@type']).toBe('ItemList')
    expect(list.numberOfItems).toBe(2)
    expect(list.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, url: `${SITE_URL}/en/ad/601`, name: 'Ad 601' },
      { '@type': 'ListItem', position: 2, url: `${SITE_URL}/en/ad/602`, name: 'Audi A4' },
    ])
    expect(list).not.toHaveProperty('@context')

    const empty = browseLandingJsonLd('mk', landing('skopje'), [])
    expect(empty[1]).not.toHaveProperty('mainEntity')
  })

  test('integrates head metadata, OG search cards and sparse noindex gating', () => {
    const combo = landing('skopje-avtomobili')
    const summary = buildBrowseSummary('en', combo, { total: 42 })
    const head = buildPageHead({
      locale: 'en',
      title: summary.title,
      shareTitle: summary.shareTitle,
      description: summary.description,
      path: `/browse/${combo.slug}`,
      card: searchCardForState(combo.state),
      imageAlt: summary.imageAlt,
      robots: isIndexableBrowseLanding(42) ? 'index' : 'noindex-follow',
    })
    expect(head.links).toContainEqual({
      rel: 'canonical',
      href: `${SITE_URL}/en/browse/skopje-avtomobili`,
    })
    expect(head.links).toContainEqual({
      rel: 'alternate',
      hrefLang: 'mk',
      href: `${SITE_URL}/mk/browse/skopje-avtomobili`,
    })
    expect(head.links).toContainEqual({
      rel: 'alternate',
      hrefLang: 'en',
      href: `${SITE_URL}/en/browse/skopje-avtomobili`,
    })
    expect(head.meta).toContainEqual({
      name: 'robots',
      content: 'index, follow, max-image-preview:large, max-snippet:-1',
    })
    expect(searchCardForState(combo.state)).toEqual({
      kind: 'search',
      state: { cat: 24, city: 1 },
    })

    const sparse = buildPageHead({
      locale: 'en',
      title: summary.title,
      description: summary.description,
      path: `/browse/${combo.slug}`,
      card: searchCardForState(combo.state),
      robots: isIndexableBrowseLanding(2) ? 'index' : 'noindex-follow',
    })
    expect(sparse.meta).toContainEqual({ name: 'robots', content: 'noindex, follow' })
    expect(sparse.links.some((link) => link.rel === 'alternate')).toBe(false)
  })

  test('uses visible timeline listings and caps the landing grid', () => {
    const ads = Array.from({ length: BROWSE_MAX_LISTINGS + 3 }, (_, index) => ad(index + 1))
    const promoted = ads[0]
    if (!promoted) throw new Error('missing ad fixture')
    const promotedAd: AdSummary = {
      ...promoted,
      badges: { ...promoted.badges, promoted: true },
    }
    const duplicates = [
      { kind: 'ad' as const, ad: ads[0]! },
      { kind: 'ad' as const, ad: promotedAd },
      ...ads.slice(1).map((item) => ({ kind: 'ad' as const, ad: item })),
    ]
    const visible = browseLandingVisibleItems({ timeline: duplicates }, BROWSE_MAX_LISTINGS)
    expect(visible).toHaveLength(BROWSE_MAX_LISTINGS)
    expect(visible[0]?.id).toBe(1)
    expect(visible.map((item) => item.id)).toEqual(
      Array.from({ length: BROWSE_MAX_LISTINGS }, (_, index) => index + 1),
    )
  })
})
