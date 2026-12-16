import { describe, expect, test } from 'bun:test'

import {
  autoSavedSearchLabel,
  canonicalSavedSearchQuery,
  favoriteIdsToPush,
  findRemoteSavedSearchId,
  localSavedSearchQuery,
  parseSavedSearchQuery,
  remoteSearchesMissingLocally,
  savedSearchesToPush,
} from '#/lib/account-sync'
import type { SavedSearch } from '#/lib/local-store'

function saved(id: string, search: SavedSearch['search'], label = id): SavedSearch {
  return { id, label, search, createdAt: '2026-12-16T10:00:00.000Z' }
}

describe('saved search sync helpers', () => {
  test('canonical query strips view/page and keeps filters', () => {
    const query = canonicalSavedSearchQuery({
      q: 'bmw',
      cat: 24,
      page: 3,
      view: 'grid',
      f31: '77',
    })
    expect(query).toBe('q=bmw&cat=24&f31=77')
    expect(parseSavedSearchQuery(`?${query}`)).toEqual({ q: 'bmw', cat: 24, f31: '77' })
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
})
