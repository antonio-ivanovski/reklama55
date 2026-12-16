import { describe, expect, test } from 'bun:test'

import type { AdSummary } from '#/lib/domain'
import {
  activeFilterCount,
  buildSearchQueryString,
  parseSearchUrl,
  searchStateToParams,
} from '#/lib/search-params'
import { buildSearchQuery, sanitizeFilters, splitPromoted } from '#/server/services/search.server'

describe('parseSearchUrl', () => {
  test('keeps valid values and drops junk', () => {
    expect(
      parseSearchUrl({
        q: '  bmw  ',
        cat: '24',
        city: 1,
        priceFrom: '5000',
        priceTo: '10.000',
        sort: 'price_asc',
        evil: 'ignored',
      }),
    ).toEqual({
      q: 'bmw',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 10000,
      sort: 'price_asc',
    })

    expect(parseSearchUrl({ cat: -5, page: 'abc', sort: 'hacked', q: { nested: true } })).toEqual(
      {},
    )
    // Legacy ?page= links are ignored and canonicalized away.
    expect(parseSearchUrl({ page: '3', q: 'bmw' })).toEqual({ q: 'bmw' })
  })

  test('round-trips clean query strings', () => {
    const state = parseSearchUrl({ q: 'bmw', cat: 24, priceTo: 10000, sort: 'price_asc', page: 2 })
    expect(buildSearchQueryString(state)).toBe('?q=bmw&cat=24&priceTo=10000&sort=price_asc')
    expect(searchStateToParams(state)).toMatchObject({
      q: 'bmw',
      categoryId: 24,
      cityId: null,
      priceTo: 10000,
      sort: 'price_asc',
    })
    expect('page' in searchStateToParams(state)).toBe(false)
  })

  test('counts active filters without free text or sort', () => {
    expect(activeFilterCount(parseSearchUrl({ q: 'bmw', cat: 24, priceTo: 10000 }))).toBe(2)
  })
})

describe('search query building', () => {
  test('maps to upstream params and whitelists filters', () => {
    const query = buildSearchQuery({
      q: 'bmw',
      categoryId: 24,
      cityId: 1,
      priceFrom: 5000,
      priceTo: 10000,
      sort: 'price_asc',
      page: 2,
      filters: {
        f31: '84',
        f33_from: '2015',
        f35: '257',
        'bad key': '1',
        f36: 'DROP TABLE',
        f37_to: '-1',
      },
    })
    expect(query).toEqual({
      city: 1,
      cat: 24,
      q: 'bmw',
      page: 2,
      priceFrom: 5000,
      priceTo: 10000,
      SortByPrice: 1,
      f31: '84',
      f33_from: '2015',
      f35: '257',
      f37_to: '-1',
    })
  })

  test('sanitizeFilters keeps numeric property filters only', () => {
    expect(
      sanitizeFilters({ f31: '84', f42_from: '100', f42_to: '150', 'x;y': '1', f1: 'abc' }),
    ).toEqual({
      f31: '84',
      f42_from: '100',
      f42_to: '150',
    })
  })

  test('splitPromoted separates flagged rows', () => {
    const base = {
      id: 1,
      title: 'x',
      price: {
        kind: 'unknown' as const,
        amount: null,
        currency: 'UNKNOWN' as const,
        previousAmount: null,
      },
      imageUrl: null,
      imageCount: 0,
      images: [],
      cityId: null,
      cityName: null,
      categoryId: null,
      categoryName: null,
      publishedAt: null,
      dateLabel: null,
      specs: [],
    }
    const promotedAd: AdSummary = {
      ...base,
      id: 1,
      badges: { promoted: true, highlighted: false, company: false, isNew: false, urgent: false },
    }
    const organicAd: AdSummary = {
      ...base,
      id: 2,
      badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    }
    const result = splitPromoted([promotedAd, organicAd])
    expect(result.promoted.map((ad) => ad.id)).toEqual([1])
    expect(result.organic.map((ad) => ad.id)).toEqual([2])
  })
})
