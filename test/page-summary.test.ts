import { describe, expect, test } from 'bun:test'

import { brandHubSearchState, buildBrandHubSummary, resolveBrandHub } from '#/lib/brand-hubs'
import { buildCategoryHubSummary, resolveCategoryHub } from '#/lib/category-hubs'
import type { AdSummary, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import {
  buildAdHeadCopy,
  buildCompareSummary,
  buildHomeSummary,
  buildSearchSummary,
  homeSummaryInputFrom,
  summaryAdsFrom,
  toSummaryAd,
} from '#/lib/page-summary'

const TAXONOMY: Taxonomy = {
  categories: [
    {
      id: 24,
      parentId: null,
      title: 'Автомобили',
      rank: 1,
      level: 1,
      hasChildren: false,
    },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

const FILTER_SCHEMA: FilterSchema = {
  categoryId: 24,
  controls: [
    {
      kind: 'select',
      key: 'f31',
      propertyId: 31,
      label: 'Марка',
      labelEn: 'Brand',
      multiple: false,
      display: 'combobox',
      group: 'primary',
      options: [{ value: '84', label: 'BMW', labelEn: 'BMW' }],
    },
  ],
}

function ad(overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id: 101,
    title: 'BMW 320d',
    price: { kind: 'fixed', amount: 12500, currency: 'EUR', previousAmount: null },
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
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

describe('search summary', () => {
  test('includes actual query, scope, count, price, resolved filters, sort and previews', () => {
    const promoted = ad({
      id: 201,
      title: '<b>BMW 320d</b> автомат <script>alert(1)</script>',
      cityName: 'Скопје › Центар',
      badges: { promoted: true, highlighted: false, company: false, isNew: false, urgent: false },
    })
    const ads = [
      promoted,
      ad({
        id: 202,
        title: 'BMW X5',
        price: { kind: 'fixed', amount: 45000, currency: 'EUR', previousAmount: null },
      }),
      ad({
        id: 203,
        title: 'BMW 118i',
        price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
      }),
      ad({ id: 204, title: 'BMW M3' }),
    ]
    const summary = buildSearchSummary('en', {
      state: {
        q: 'bmw',
        cat: 24,
        city: 1,
        priceFrom: 5000,
        priceTo: 20000,
        sort: 'price_asc',
        f31: '84',
      },
      taxonomy: TAXONOMY,
      filterSchema: FILTER_SCHEMA,
      total: 24,
      ads: summaryAdsFrom(ads, 3),
    })
    expect(summary.title).toBe('Listings for “bmw” — 24 results | reklama55')
    expect(summary.shareTitle).toBe('Listings for “bmw” — 24 results')
    expect(summary.description).toContain('24 results')
    expect(summary.description).toContain('Keyword: “bmw”')
    expect(summary.description).toContain('Category: Автомобили')
    expect(summary.description).toContain('Location: Скопје')
    expect(summary.description).toContain('Price: €5,000–€20,000')
    expect(summary.description).toContain('Brand: BMW')
    expect(summary.description).toContain('Sorted by price (low to high)')
    expect(summary.description).not.toContain('f31')
    expect(summary.description).not.toContain('<')
    expect(summary.imageAlt).toContain('Results for “bmw”')
    expect(summary.imageAlt).toContain('24 results')
    expect(summary.card).toMatchObject({
      kind: 'search',
      locale: 'en',
      title: 'Listings for “bmw”',
      count: { value: '24', label: 'results' },
    })
    expect(summary.card.chips).toContain('Category: Автомобили')
    expect(summary.card.chips).toContain('Location: Скопје')
    expect(summary.card.chips).toContain('Price: €5,000–€20,000')
    expect(summary.card.chips).toContain('Brand: BMW')
    expect(summary.card.chips).toContain('Sorted by price (low to high)')
    expect(summary.card.listings).toHaveLength(3)
    expect(summary.card.listings[0]).toMatchObject({
      id: 201,
      title: 'BMW 320d автомат alert(1)',
      priceText: '€12,500',
      location: 'Скопје › Центар',
      promoted: true,
    })
    expect(summary.card.listings[2]?.priceText).toBe('Negotiable')
    expect(summary.card.listings.some((item) => item.id === 204)).toBe(false)
  })

  test('states zero results honestly and uses an empty card state', () => {
    const summary = buildSearchSummary('mk', {
      state: { q: 'стан', city: 1 },
      taxonomy: TAXONOMY,
      filterSchema: null,
      total: 0,
      ads: [],
    })
    expect(summary.title).toBe('Огласи за „стан“ — 0 резултати | reklama55')
    expect(summary.description).toContain('0 резултати')
    expect(summary.description).toContain('Клучни зборови: „стан“')
    expect(summary.description).toContain('Локација: Скопје')
    expect(summary.card.count).toEqual({ value: '0', label: 'резултати' })
    expect(summary.card.listings).toEqual([])
    expect(summary.card.emptyTitle).toBe('Нема резултати за оваа комбинација.')
    expect(summary.imageAlt).toContain('Резултати за „стан“')
  })

  test('describes base search and unknown filter schemas without raw keys', () => {
    const base = buildSearchSummary('mk', {
      state: {},
      taxonomy: TAXONOMY,
      filterSchema: null,
      total: 5,
      ads: [],
    })
    expect(base.title).toBe('Огласи — 5 резултати | reklama55')
    expect(base.description).toContain('5 активни огласи')
    expect(base.description).toContain('низ Македонија')
    expect(base.description).toContain('reklama55')
    const categoryLanding = buildSearchSummary('mk', {
      state: { cat: 24 },
      taxonomy: TAXONOMY,
      filterSchema: FILTER_SCHEMA,
      total: 42,
      ads: [],
    })
    expect(categoryLanding.description).toBe(
      '42 активни огласи во категоријата Автомобили на reklama55: најнови понуди, цени и локации низ Македонија.',
    )
    const unknown = buildSearchSummary('en', {
      state: { cat: 24, f31: '84' },
      taxonomy: TAXONOMY,
      filterSchema: null,
      total: 2,
      ads: [],
    })
    expect(unknown.description).toContain('1 filter')
    expect(unknown.description).not.toContain('f31')
    expect(unknown.description).not.toContain(': 84')
  })
})

describe('hub, home, compare and ad summaries', () => {
  test('category hub includes live count, previews and localized empty copy', () => {
    const vehicles = resolveCategoryHub('vozila')
    if (!vehicles) throw new Error('missing category fixture')
    const summary = buildCategoryHubSummary('mk', vehicles, {
      total: 1,
      ads: summaryAdsFrom([ad({ title: 'VW Golf' })], 3),
    })
    expect(summary.title).toBe('Моторни возила — 1 резултат | reklama55')
    expect(summary.description).toContain('1 активен оглас')
    expect(summary.description).toContain(vehicles.mk)
    expect(summary.description).not.toContain('2 активни огласи')
    expect(summary.card).toMatchObject({
      kind: 'category',
      title: vehicles.mk,
      tone: vehicles.tone,
      count: { value: '1', label: 'резултат' },
    })
    expect(summary.card.listings).toHaveLength(1)
    expect(summary.imageAlt).toContain('Моторни возила — 1 резултат')
  })

  test('brand hub includes brand, category, count and live previews', () => {
    const bmw = resolveBrandHub('bmw')
    if (!bmw) throw new Error('missing brand fixture')
    const summary = buildBrandHubSummary('en', bmw, {
      total: 42,
      ads: summaryAdsFrom([ad({ title: 'BMW 320d' }), ad({ id: 102, title: 'Audi A4' })], 3),
    })
    expect(summary.title).toBe('BMW listings — Vehicles — 42 results | reklama55')
    expect(summary.description).toContain('42 active listings for BMW in Vehicles')
    expect(summary.description).toContain('reklama55')
    expect(summary.card.count).toEqual({ value: '42', label: 'results' })
    expect(summary.card.chips).toContain('Category: Vehicles')
    expect(summary.card.listings.map((item) => item.title)).toEqual(['BMW 320d', 'Audi A4'])
    expect(brandHubSearchState(bmw)).toEqual({ cat: 24, f31: '84' })
  })

  test('home summary includes total count and deduped live previews without invented numbers', () => {
    const featured = ad({
      id: 301,
      title: 'Featured car',
      badges: { promoted: true, highlighted: false, company: false, isNew: false, urgent: false },
    })
    const home = {
      totalAds: 1234,
      featured: [featured],
      latest: [featured, ad({ id: 302, title: 'Fresh phone' }), ad({ id: 303, title: 'Flat' })],
    }
    const summary = buildHomeSummary('en', homeSummaryInputFrom(home))
    expect(summary.description).toContain('1,234 active listings across North Macedonia')
    expect(summary.card.count).toEqual({ value: '1,234', label: 'active listings' })
    expect(summary.card.listings.map((item) => item.id)).toEqual([301, 302, 303])
    expect(summary.card.listings[0]?.promoted).toBe(true)

    const unknownCount = buildHomeSummary('mk', { totalAds: null, ads: [] })
    expect(unknownCount.card.count).toBeNull()
    expect(unknownCount.description).not.toContain('активни огласи')
    expect(unknownCount.description).not.toContain('активен оглас')
    expect(unknownCount.title).toContain('reklama55')
  })

  test('compare summary names the compared ads with prices and stays honest when empty', () => {
    const first = toSummaryAd(ad({ id: 401, title: 'BMW 320d', cityName: 'Скопје' }))
    const second = toSummaryAd(
      ad({
        id: 402,
        title: 'Audi A4',
        price: { kind: 'fixed', amount: 9800, currency: 'EUR', previousAmount: null },
      }),
    )
    const summary = buildCompareSummary('en', [first, second])
    expect(summary.shareTitle).toBe('Compare: BMW 320d · Audi A4')
    expect(summary.title).toBe('Compare: BMW 320d · Audi A4 | reklama55')
    expect(summary.description).toContain('BMW 320d — €12,500')
    expect(summary.description).toContain('Audi A4 — €9,800')
    expect(summary.card).toMatchObject({
      kind: 'compare',
      count: { value: '2', label: 'listings' },
    })
    expect(summary.card.listings.map((item) => item.title)).toEqual(['BMW 320d', 'Audi A4'])

    const empty = buildCompareSummary('mk', [])
    expect(empty.title).toBe('Спореди огласи — reklama55')
    expect(empty.card.count).toBeNull()
    expect(empty.card.listings).toEqual([])
    expect(empty.card.chips).toEqual([])
  })

  test('ad copy includes price, location and sanitized excerpt', () => {
    const copy = buildAdHeadCopy('en', {
      title: '<b>BMW 320d</b>',
      price: { kind: 'fixed', amount: 12500, currency: 'EUR', previousAmount: null },
      locationText: 'Skopje › Centar',
      cityName: 'Skopje',
      description:
        '<p>Clean <b>diesel</b> with full service history and long enough text to extract.</p>',
    })
    expect(copy.title).toBe('BMW 320d — €12,500 · Skopje › Centar | reklama55')
    expect(copy.shareTitle).toBe('BMW 320d — €12,500')
    expect(copy.description).toContain('BMW 320d — €12,500')
    expect(copy.description).toContain('Skopje › Centar')
    expect(copy.description).toContain('Clean diesel with full service history')
    expect(copy.description).not.toContain('<')
    expect(copy.imageAlt).toBe('BMW 320d — €12,500 · Skopje › Centar')
  })
})
