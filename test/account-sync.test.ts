import { describe, expect, test } from 'bun:test'

import {
  autoSavedSearchLabel,
  canonicalSavedSearchQuery,
  favoriteIdsToPush,
  findRemoteSavedSearchId,
  localSavedSearchQuery,
  parseSavedSearchQuery,
  reconcileSavedState,
  remoteSearchesMissingLocally,
  savedSearchesToPush,
} from '#/lib/account-sync'
import type { AdSummary } from '#/lib/domain'
import type { SavedAd, SavedSearch } from '#/lib/local-store'

function saved(id: string, search: SavedSearch['search'], label = id): SavedSearch {
  return { id, label, search, createdAt: '2026-12-16T10:00:00.000Z' }
}

function makeAd(id: number, title = `BMW ${id}`): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

describe('saved search sync helpers', () => {
  test('canonical query strips view and ignores legacy page, keeping filters', () => {
    const query = canonicalSavedSearchQuery({
      q: 'bmw',
      cat: 24,
      view: 'grid',
      f31: '77',
    })
    expect(query).toBe('q=bmw&cat=24&f31=77')
    expect(parseSavedSearchQuery(`?${query}`)).toEqual({ q: 'bmw', cat: 24, f31: '77' })
    expect(parseSavedSearchQuery('?q=bmw&cat=24&page=3')).toEqual({ q: 'bmw', cat: 24 })
    expect(localSavedSearchQuery(saved('a', { q: 'bmw', view: 'grid' }))).toBe('q=bmw')
  })

  test('pushes only local favorites missing from the account, deduped', () => {
    expect(favoriteIdsToPush([1, 2, 2, 0, -3, 3], [2, 4])).toEqual([1, 3])
    expect(favoriteIdsToPush([1, 2], [1, 2])).toEqual([])
  })

  test('pushes only canonical local searches missing remotely', () => {
    const local = [
      saved('a', { q: 'bmw', cat: 24, view: 'grid' }),
      saved('b', { cat: 24, q: 'bmw' }),
      saved('c', { cat: 158, city: 1 }),
      saved('empty', {}),
    ]
    const remote = [{ id: 10, queryString: '?cat=24&q=bmw' }]
    const plan = savedSearchesToPush(local, remote)
    expect(plan.map((item) => item.queryString)).toEqual(['cat=158&city=1'])
    expect(plan[0]?.saved.id).toBe('c')
  })

  test('pulls only remote searches missing locally and matches canonical ids', () => {
    const local = [saved('a', { q: 'bmw', cat: 24 })]
    const remote = [
      { id: 10, queryString: '?cat=24&q=bmw' },
      { id: 11, queryString: 'q=audi&cat=24' },
      { id: 12, queryString: '' },
    ]
    const missing = remoteSearchesMissingLocally(remote, local)
    expect(missing.map((item) => item.remote.id)).toEqual([11])
    expect(missing[0]?.queryString).toBe('q=audi&cat=24')
    expect(missing[0]?.search).toEqual({ q: 'audi', cat: 24 })
    expect(findRemoteSavedSearchId(local[0]!, remote)).toBe(10)
    expect(findRemoteSavedSearchId(saved('x', { q: 'none' }), remote)).toBeNull()
  })

  test('builds readable auto labels for pulled searches', () => {
    expect(autoSavedSearchLabel({ q: 'bmw' }, 'mk')).toContain('„bmw“')
    expect(autoSavedSearchLabel({ priceFrom: 500 }, 'en')).toBe('≥ €500')
    expect(autoSavedSearchLabel({ cat: 24 }, 'mk')).toBe('Категорија #24')
    expect(autoSavedSearchLabel({}, 'en')).toBe('Saved search')
  })

  test('mirrors account state while keeping local metadata for surviving items', () => {
    const kept: SavedAd = {
      ad: makeAd(1, 'Old title'),
      note: 'Check service',
      collectionIds: ['c1'],
      savedAt: '2026-01-01T00:00:00.000Z',
    }
    const result = reconcileSavedState({
      localSavedAds: { '1': kept, '2': { ...kept, ad: makeAd(2) } },
      localSavedSearches: {
        bmw: saved('bmw', { q: 'bmw', cat: 24 }, 'My BMW'),
        audi: saved('audi', { q: 'audi' }),
        empty: saved('empty', {}),
      },
      remoteFavorites: [makeAd(1, 'Fresh title'), makeAd(3)],
      remoteSearches: [
        { id: 10, queryString: '?q=bmw&cat=24' },
        { id: 11, queryString: 'cat=5' },
      ],
      locale: 'mk',
      nowIso: '2026-12-16T12:00:00.000Z',
      newSearchId: () => 'new-search',
    })

    expect(Object.keys(result.savedAds)).toEqual(['1', '3'])
    expect(result.savedAds['1']?.ad.title).toBe('Fresh title')
    expect(result.savedAds['1']?.note).toBe('Check service')
    expect(result.savedAds['1']?.collectionIds).toEqual(['c1'])
    expect(result.savedAds['1']?.savedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(result.savedAds['3']?.savedAt).toBe('2026-12-16T12:00:00.000Z')

    expect(Object.keys(result.savedSearches)).toEqual(['bmw', 'empty', 'new-search'])
    expect(result.savedSearches.bmw?.label).toBe('My BMW')
    expect(result.savedSearches['new-search']?.search).toEqual({ cat: 5 })
    expect(result.savedSearches['new-search']?.label).toContain('#5')
    expect(result.savedSearches.audi).toBeUndefined()
  })

  test('preserves explicitly pending additions while dropping remote deletions', () => {
    const result = reconcileSavedState({
      localSavedAds: {
        '1': {
          ad: makeAd(1),
          note: '',
          collectionIds: [],
          savedAt: '2026-01-01T00:00:00.000Z',
        },
        '99': {
          ad: makeAd(99),
          note: 'pending local save',
          collectionIds: [],
          savedAt: '2026-01-02T00:00:00.000Z',
        },
      },
      localSavedSearches: {
        bmw: saved('bmw', { q: 'bmw' }),
        pending: saved('pending', { q: 'audi' }),
        deleted: saved('deleted', { q: 'vw' }),
        empty: saved('empty', {}),
      },
      remoteFavorites: [makeAd(5)],
      remoteSearches: [
        { id: 10, queryString: '?q=bmw' },
        { id: 11, queryString: 'q=seat' },
      ],
      locale: 'en',
      nowIso: '2026-12-16T12:00:00.000Z',
      newSearchId: () => 'new-search',
      pendingSavedAdIds: [99],
      pendingSavedSearchIds: ['pending'],
    })

    expect(Object.keys(result.savedAds)).toEqual(['5', '99'])
    expect(result.savedAds['1']).toBeUndefined()
    expect(result.savedAds['99']?.note).toBe('pending local save')
    expect(Object.keys(result.savedSearches)).toEqual(['bmw', 'pending', 'empty', 'new-search'])
    expect(result.savedSearches.deleted).toBeUndefined()
    expect(result.savedSearches.bmw).toBeTruthy()
    expect(result.savedSearches.pending).toBeTruthy()
    expect(result.savedSearches['new-search']?.search).toEqual({ q: 'seat' })
  })
})
