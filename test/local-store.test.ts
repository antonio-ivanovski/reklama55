import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import type { AdSummary } from '#/lib/domain'
import {
  EMPTY_LOCAL_SNAPSHOT,
  MAX_COMPARE,
  MAX_RECENT_SEARCHES,
  MAX_RECENTLY_VIEWED,
  addRecentSearch,
  addSavedAd,
  clearAllData,
  clearCompare,
  clearRecentSearches,
  clearRecentlyViewed,
  createCollection,
  deleteCollection,
  ensureLocalStoreHydrated,
  exportLocalData,
  flushLocalStoreWrites,
  getLocalSnapshot,
  getServerLocalSnapshot,
  importLocalData,
  recordViewedAd,
  removeCompare,
  removeDraft,
  removeRecentlyViewed,
  removeSavedAd,
  removeSavedSearch,
  renameCollection,
  replaceCompare,
  resetLocalStoreForTests,
  sanitizeLocalData,
  saveSearch,
  setDisplayCurrency,
  setDraft,
  setLinkedAccountId,
  setSavedAdCollections,
  setSavedAdNote,
  toggleCompare,
  toggleSavedAd,
} from '#/lib/local-store'

const STORAGE_KEY = 'reklama55:data:v1'

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: `Ad ${id}`,
    price: { kind: 'fixed', amount: 1000, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 2,
    categoryName: 'Cars',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'today',
    specs: ['2015'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

beforeEach(async () => {
  await resetLocalStoreForTests()
  window.localStorage.clear()
})

afterEach(async () => {
  await flushLocalStoreWrites()
})

describe('snapshots', () => {
  test('server snapshot is frozen, empty and unhydrated', () => {
    expect(getServerLocalSnapshot()).toBe(EMPTY_LOCAL_SNAPSHOT)
    expect(getServerLocalSnapshot().hydrated).toBe(false)
    expect(Object.isFrozen(getServerLocalSnapshot())).toBe(true)
    expect(getServerLocalSnapshot().savedAds).toEqual({})
  })

  test('snapshot hydrates from localStorage and keeps stable identity when unchanged', async () => {
    expect(getLocalSnapshot().hydrated).toBe(false)
    await ensureLocalStoreHydrated()
    const first = getLocalSnapshot()
    expect(first.hydrated).toBe(true)
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot()).toBe(first)

    // No-op mutation must not replace the snapshot.
    removeSavedAd(999)
    clearCompare()
    expect(getLocalSnapshot()).toBe(first)
  })
})

describe('saved ads', () => {
  test('toggleSavedAd adds then removes', async () => {
    await ensureLocalStoreHydrated()
    const ad = makeAd(10)
    expect(toggleSavedAd(ad)).toBe(true)
    const saved = getLocalSnapshot().savedAds['10']
    expect(saved?.ad).toEqual(ad)
    expect(saved?.note).toBe('')
    expect(saved?.collectionIds).toEqual([])
    expect(toggleSavedAd(ad)).toBe(false)
    expect(getLocalSnapshot().savedAds['10']).toBeUndefined()
  })

  test('notes, collection assignment and collection cleanup', async () => {
    await ensureLocalStoreHydrated()
    const ad = makeAd(7)
    addSavedAd(ad, '  keep an eye on this  ')
    expect(getLocalSnapshot().savedAds['7']?.note).toBe('keep an eye on this')

    setSavedAdNote(7, 'x'.repeat(1200))
    expect(getLocalSnapshot().savedAds['7']?.note.length).toBe(1000)

    const first = createCollection('  Favorites  ')
    const second = createCollection('Cars')
    expect(first.name).toBe('Favorites')

    setSavedAdCollections(7, [first.id, second.id, first.id, 'missing'])
    expect(getLocalSnapshot().savedAds['7']?.collectionIds).toEqual([first.id, second.id])

    deleteCollection(first.id)
    expect(getLocalSnapshot().collections[first.id]).toBeUndefined()
    expect(getLocalSnapshot().savedAds['7']?.collectionIds).toEqual([second.id])

    // Re-adding an existing saved ad keeps its metadata unless a note is given.
    addSavedAd(ad)
    expect(getLocalSnapshot().savedAds['7']?.collectionIds).toEqual([second.id])
    addSavedAd(ad, 'updated')
    expect(getLocalSnapshot().savedAds['7']?.note).toBe('updated')

    removeSavedAd(7)
    expect(getLocalSnapshot().savedAds['7']).toBeUndefined()
  })
})

describe('collections', () => {
  test('create, rename and delete', async () => {
    await ensureLocalStoreHydrated()
    const collection = createCollection('  Home  ')
    expect(collection.id.length).toBeGreaterThan(0)
    expect(collection.name).toBe('Home')

    renameCollection(collection.id, '  Property  ')
    expect(getLocalSnapshot().collections[collection.id]?.name).toBe('Property')

    renameCollection('missing', 'Nope')
    expect(Object.keys(getLocalSnapshot().collections)).toEqual([collection.id])

    deleteCollection(collection.id)
    expect(getLocalSnapshot().collections).toEqual({})
  })

  test('rejects empty or too-short names', async () => {
    await ensureLocalStoreHydrated()
    expect(() => createCollection('   ')).toThrow()
    expect(() => createCollection('a')).toThrow()
    const collection = createCollection('Cars')
    expect(() => renameCollection(collection.id, '')).toThrow()
  })
})

describe('saved searches and recent searches', () => {
  test('saveSearch dedupes by canonical query without page or view', async () => {
    await ensureLocalStoreHydrated()
    const first = saveSearch('BMW', { q: 'bmw', cat: 24, page: 3, view: 'grid' })
    expect(first.search).toEqual({ q: 'bmw', cat: 24 })
    expect(first.label).toBe('BMW')

    const second = saveSearch('BMW cars', { q: 'bmw', cat: 24, page: 1 })
    expect(second.id).toBe(first.id)
    expect(second.label).toBe('BMW cars')
    expect(Object.keys(getLocalSnapshot().savedSearches)).toEqual([first.id])

    const unlabeled = saveSearch('  ', { q: 'audi' })
    expect(unlabeled.label).toBe('audi')
    const fallback = saveSearch('', { cat: 5 })
    expect(fallback.label).toBe('Search')

    removeSavedSearch(first.id)
    expect(getLocalSnapshot().savedSearches[first.id]).toBeUndefined()
  })

  test('sanitizeLocalData dedupes saved searches by canonical key keeping newest', () => {
    const sanitized = sanitizeLocalData({
      savedSearches: {
        old: {
          id: 'old',
          label: 'Old',
          search: { q: 'bmw', cat: 24, page: 3, view: 'grid' },
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        tie: {
          id: 'tie',
          label: 'Tie',
          search: { q: 'audi' },
          createdAt: '2026-02-01T00:00:00.000Z',
        },
        tie2: {
          id: 'tie2',
          label: 'Tie 2',
          search: { q: 'audi', page: 2 },
          createdAt: '2026-02-01T00:00:00.000Z',
        },
        newest: {
          id: 'newest',
          label: 'Newest',
          search: { q: 'bmw', cat: 24 },
          createdAt: '2026-03-01T00:00:00.000Z',
        },
      },
    })
    expect(Object.keys(sanitized.savedSearches)).toEqual(['tie', 'newest'])
    expect(sanitized.savedSearches.newest?.label).toBe('Newest')
    expect(sanitized.savedSearches.newest?.search).toEqual({ q: 'bmw', cat: 24 })
    expect(sanitized.savedSearches.tie?.label).toBe('Tie')
    expect(sanitized.savedSearches.old).toBeUndefined()
    expect(sanitized.savedSearches.tie2).toBeUndefined()
  })

  test('pre-hydration saved search merge dedupes canonical and keeps the newest', async () => {
    await resetLocalStoreForTests()
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        savedSearches: {
          s1: {
            id: 's1',
            label: 'Stored BMW',
            search: { q: 'bmw', cat: 24 },
            createdAt: '2020-01-01T00:00:00.000Z',
          },
          s2: {
            id: 's2',
            label: 'Stored Audi',
            search: { q: 'audi' },
            createdAt: '2020-01-01T00:00:00.000Z',
          },
        },
      }),
    )
    saveSearch('Local BMW', { q: 'bmw', cat: 24, page: 4, view: 'grid' })
    await ensureLocalStoreHydrated()
    const searches = Object.values(getLocalSnapshot().savedSearches)
    expect(searches).toHaveLength(2)
    const bmw = searches.find((entry) => entry.search.q === 'bmw')
    expect(bmw?.label).toBe('Local BMW')
    expect(bmw?.search).toEqual({ q: 'bmw', cat: 24 })
    expect(searches.filter((entry) => entry.search.q === 'audi')).toHaveLength(1)
  })

  test('addRecentSearch dedupes, moves to front and caps at 10', async () => {
    await ensureLocalStoreHydrated()
    const first = addRecentSearch('one', { q: 'one', page: 2 })
    expect(first.search).toEqual({ q: 'one' })
    addRecentSearch('two', { q: 'two' })
    addRecentSearch('one again', { q: 'one', view: 'grid' })

    const recent = getLocalSnapshot().recentSearches
    expect(recent.length).toBe(2)
    expect(recent[0]?.label).toBe('one again')
    expect(recent[1]?.label).toBe('two')

    for (let i = 0; i < 15; i++) addRecentSearch(`q${i}`, { q: `term-${i}` })
    const capped = getLocalSnapshot().recentSearches
    expect(capped.length).toBe(MAX_RECENT_SEARCHES)
    expect(capped[0]?.label).toBe('q14')
  })

  test('clearRecentSearches empties recent searches without touching saved ones', async () => {
    await ensureLocalStoreHydrated()
    saveSearch('BMW', { q: 'bmw' })
    addRecentSearch('one', { q: 'one' })
    addRecentSearch('two', { q: 'two' })
    clearRecentSearches()
    expect(getLocalSnapshot().recentSearches).toEqual([])
    expect(Object.keys(getLocalSnapshot().savedSearches)).toHaveLength(1)
    const before = getLocalSnapshot()
    clearRecentSearches()
    expect(getLocalSnapshot()).toBe(before)
  })
})

describe('recently viewed', () => {
  test('records ads newest first, dedupes, caps, persists and clears', async () => {
    await ensureLocalStoreHydrated()
    recordViewedAd(makeAd(1))
    recordViewedAd(makeAd(2))
    recordViewedAd(makeAd(3))
    expect(getLocalSnapshot().recentlyViewed.map((entry) => entry.ad.id)).toEqual([3, 2, 1])
    expect(typeof getLocalSnapshot().recentlyViewed[0]?.viewedAt).toBe('number')

    recordViewedAd(makeAd(1, { title: 'Updated' }))
    const after = getLocalSnapshot().recentlyViewed
    expect(after.map((entry) => entry.ad.id)).toEqual([1, 3, 2])
    expect(after[0]?.ad.title).toBe('Updated')

    await flushLocalStoreWrites()
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toMatchObject({
      recentlyViewed: [{ ad: { id: 1 } }, { ad: { id: 3 } }, { ad: { id: 2 } }],
    })

    for (let i = 10; i < 30; i++) recordViewedAd(makeAd(i))
    const capped = getLocalSnapshot().recentlyViewed
    expect(capped.length).toBe(MAX_RECENTLY_VIEWED)
    expect(capped[0]?.ad.id).toBe(29)

    removeRecentlyViewed(29)
    expect(getLocalSnapshot().recentlyViewed.some((entry) => entry.ad.id === 29)).toBe(false)
    removeRecentlyViewed(9999)

    clearRecentlyViewed()
    expect(getLocalSnapshot().recentlyViewed).toEqual([])
    const before = getLocalSnapshot()
    clearRecentlyViewed()
    expect(getLocalSnapshot()).toBe(before)
  })

  test('sanitizes stored entries and merges pre-hydration views newest first', async () => {
    const sanitized = sanitizeLocalData({
      recentlyViewed: [
        { ad: makeAd(1), viewedAt: 100 },
        { ad: makeAd(1, { title: 'dup' }), viewedAt: 200 },
        { ad: { id: 'bad' }, viewedAt: 300 },
        { ad: makeAd(2), viewedAt: 'nope' },
        ...Array.from({ length: 20 }, (_, index) => ({
          ad: makeAd(100 + index),
          viewedAt: 50,
        })),
      ],
    })
    expect(sanitized.recentlyViewed.length).toBe(MAX_RECENTLY_VIEWED)
    expect(sanitized.recentlyViewed[0]).toEqual({ ad: makeAd(1), viewedAt: 100 })
    expect(sanitized.recentlyViewed[1]).toEqual({ ad: makeAd(2), viewedAt: 0 })

    await resetLocalStoreForTests()
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        recentlyViewed: [
          { ad: makeAd(1, { title: 'Stored 1' }), viewedAt: 1000 },
          { ad: makeAd(2), viewedAt: 500 },
        ],
      }),
    )
    recordViewedAd(makeAd(3))
    recordViewedAd(makeAd(1, { title: 'Local 1' }))
    await ensureLocalStoreHydrated()
    const merged = getLocalSnapshot().recentlyViewed
    expect(merged.map((entry) => entry.ad.id)).toEqual([1, 3, 2])
    expect(merged[0]?.ad.title).toBe('Local 1')
  })
})

describe('display currency', () => {
  test('defaults to EUR, persists, and sanitizes stored values', async () => {
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot().displayCurrency).toBe('EUR')
    const before = getLocalSnapshot()
    setDisplayCurrency('EUR')
    expect(getLocalSnapshot()).toBe(before)

    setDisplayCurrency('MKD')
    expect(getLocalSnapshot().displayCurrency).toBe('MKD')
    await flushLocalStoreWrites()
    await resetLocalStoreForTests()
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot().displayCurrency).toBe('MKD')

    expect(sanitizeLocalData({ displayCurrency: 'MKD' }).displayCurrency).toBe('MKD')
    expect(sanitizeLocalData({ displayCurrency: 'GBP' }).displayCurrency).toBe('EUR')
    expect(sanitizeLocalData({ displayCurrency: 123 }).displayCurrency).toBe('EUR')
    expect(sanitizeLocalData(null).displayCurrency).toBe('EUR')
  })

  test('pre-hydration merge keeps the stored preference unless explicitly changed', async () => {
    await resetLocalStoreForTests()
    window.localStorage.clear()
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, displayCurrency: 'MKD' }))
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot().displayCurrency).toBe('MKD')

    await resetLocalStoreForTests()
    window.localStorage.clear()
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, displayCurrency: 'MKD' }))
    setDisplayCurrency('EUR')
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot().displayCurrency).toBe('EUR')

    await resetLocalStoreForTests()
    window.localStorage.clear()
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, displayCurrency: 'EUR' }))
    setDisplayCurrency('MKD')
    await ensureLocalStoreHydrated()
    expect(getLocalSnapshot().displayCurrency).toBe('MKD')
  })

  test('export/import round-trips currency and recently viewed data', async () => {
    await ensureLocalStoreHydrated()
    setDisplayCurrency('MKD')
    recordViewedAd(makeAd(77))
    const exported = exportLocalData()
    clearAllData()
    expect(getLocalSnapshot().displayCurrency).toBe('EUR')
    expect(getLocalSnapshot().recentlyViewed).toEqual([])

    expect(importLocalData(exported)).toEqual({ ok: true })
    const snapshot = getLocalSnapshot()
    expect(snapshot.displayCurrency).toBe('MKD')
    expect(snapshot.recentlyViewed[0]?.ad.id).toBe(77)
  })
})

describe('compare', () => {
  test('caps at 4 and reports full without changing state', async () => {
    await ensureLocalStoreHydrated()
    for (let id = 1; id <= MAX_COMPARE; id++) {
      expect(toggleCompare(makeAd(id))).toEqual({ added: true, full: false })
    }
    const before = getLocalSnapshot()
    expect(toggleCompare(makeAd(99))).toEqual({ added: false, full: true })
    expect(getLocalSnapshot()).toBe(before)
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([1, 2, 3, 4])

    expect(toggleCompare(makeAd(2))).toEqual({ added: false, full: false })
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([1, 3, 4])

    removeCompare(3)
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([1, 4])

    clearCompare()
    expect(getLocalSnapshot().compare).toEqual([])
    clearCompare()
  })

  test('replaces the list atomically and rejects oversized or duplicate input', async () => {
    await ensureLocalStoreHydrated()
    toggleCompare(makeAd(1))
    await flushLocalStoreWrites()
    const before = getLocalSnapshot().compare
    expect(() => replaceCompare([makeAd(2), makeAd(2)])).toThrow('distinct')
    expect(() =>
      replaceCompare(Array.from({ length: MAX_COMPARE + 1 }, (_, i) => makeAd(i))),
    ).toThrow('at most')
    expect(getLocalSnapshot().compare).toBe(before)

    replaceCompare([makeAd(1), makeAd(2)])
    expect(getLocalSnapshot().compare.map((entry) => entry.id)).toEqual([1, 2])
    expect(getLocalSnapshot().compare[0]).toBe(before[0])
  })
})

describe('drafts', () => {
  test('sets, removes and rejects non-serializable values', async () => {
    await ensureLocalStoreHydrated()
    setDraft(' listing:new ', { title: 'Hello', nested: { ok: true } })
    const stored = getLocalSnapshot().drafts['listing:new']
    expect(stored).toEqual({ title: 'Hello', nested: { ok: true } })

    // Stored value is a JSON clone, not the same object reference.
    const original = { title: 'Other' }
    setDraft('other', original)
    original.title = 'Mutated'
    expect(getLocalSnapshot().drafts.other).toEqual({ title: 'Other' })

    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => setDraft('circular', circular)).toThrow()

    removeDraft('listing:new')
    expect(getLocalSnapshot().drafts['listing:new']).toBeUndefined()
    setDraft('other', undefined)
    expect(getLocalSnapshot().drafts.other).toBeUndefined()
  })
})

describe('persistence and hydration', () => {
  test('persists to localStorage fallback and reloads after reset', async () => {
    await ensureLocalStoreHydrated()
    const ad = makeAd(5)
    toggleSavedAd(ad)
    const collection = createCollection('Saved')
    setSavedAdCollections(5, [collection.id])
    setSavedAdNote(5, 'note')
    await flushLocalStoreWrites()

    const raw = window.localStorage.getItem(STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw ?? '{}')).toMatchObject({ version: 3 })

    await resetLocalStoreForTests()
    expect(getLocalSnapshot().hydrated).toBe(false)
    await ensureLocalStoreHydrated()

    const snapshot = getLocalSnapshot()
    expect(snapshot.hydrated).toBe(true)
    expect(snapshot.savedAds['5']?.ad.id).toBe(5)
    expect(snapshot.savedAds['5']?.note).toBe('note')
    expect(snapshot.savedAds['5']?.collectionIds).toEqual([collection.id])
    expect(snapshot.collections[collection.id]?.name).toBe('Saved')
  })

  test('hydrates from raw localStorage data and sanitizes junk', async () => {
    await resetLocalStoreForTests()
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 99,
        savedAds: {
          good: { ad: makeAd(42), note: 'n', collectionIds: ['missing'], savedAt: 'now' },
          bad: { ad: { id: 'nope', title: 3 } },
        },
        collections: { c1: { id: 'c1', name: '  Nice  ', createdAt: 'then' } },
        junk: true,
      }),
    )
    await ensureLocalStoreHydrated()
    const snapshot = getLocalSnapshot()
    expect(snapshot.version).toBe(3)
    expect(Object.keys(snapshot.savedAds)).toEqual(['42'])
    expect(snapshot.savedAds['42']?.collectionIds).toEqual([])
    expect(snapshot.collections.c1?.name).toBe('Nice')
    expect(snapshot.hydrated).toBe(true)
  })

  test('pre-hydration saved ad merge preserves stored note, collections and savedAt', async () => {
    await resetLocalStoreForTests()
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        collections: {
          c1: { id: 'c1', name: 'Stored', createdAt: '2020-01-01T00:00:00.000Z' },
        },
        savedAds: {
          '1': {
            ad: makeAd(1, { title: 'Stored title' }),
            note: 'stored note',
            collectionIds: ['c1'],
            savedAt: '2020-01-01T00:00:00.000Z',
          },
          '2': {
            ad: makeAd(2),
            note: 'old note',
            collectionIds: ['c1'],
            savedAt: '2020-01-01T00:00:00.000Z',
          },
        },
      }),
    )
    toggleSavedAd(makeAd(1, { title: 'Local title' }))
    const localCollection = createCollection('Local')
    setSavedAdCollections(1, [localCollection.id])
    addSavedAd(makeAd(2), 'local note')
    await ensureLocalStoreHydrated()

    const snapshot = getLocalSnapshot()
    const merged = snapshot.savedAds['1']
    expect(merged?.note).toBe('stored note')
    expect(merged?.collectionIds).toEqual(['c1', localCollection.id])
    expect(merged?.savedAt).toBe('2020-01-01T00:00:00.000Z')
    expect(merged?.ad.title).toBe('Local title')
    expect(snapshot.savedAds['2']?.note).toBe('local note')
    expect(snapshot.savedAds['2']?.collectionIds).toEqual(['c1'])
  })

  test('mutation before hydration is not clobbered by stored data', async () => {
    await resetLocalStoreForTests()
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        savedAds: { '1': { ad: makeAd(1), note: '', collectionIds: [], savedAt: 'x' } },
      }),
    )
    toggleSavedAd(makeAd(2))
    await ensureLocalStoreHydrated()
    const snapshot = getLocalSnapshot()
    expect(snapshot.hydrated).toBe(true)
    expect(Object.keys(snapshot.savedAds).toSorted()).toEqual(['1', '2'])
  })
})

describe('clear, export and import', () => {
  test('clearAllData empties state and storage', async () => {
    await ensureLocalStoreHydrated()
    toggleSavedAd(makeAd(1))
    setDraft('k', 'v')
    await flushLocalStoreWrites()
    expect(window.localStorage.getItem(STORAGE_KEY)).toContain('"1"')

    clearAllData()
    await flushLocalStoreWrites()
    const snapshot = getLocalSnapshot()
    expect(snapshot.savedAds).toEqual({})
    expect(snapshot.drafts).toEqual({})
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toMatchObject({
      savedAds: {},
      drafts: {},
    })
  })

  test('export/import round-trips data', async () => {
    await ensureLocalStoreHydrated()
    toggleSavedAd(makeAd(3))
    const collection = createCollection('Trip')
    setSavedAdCollections(3, [collection.id])
    saveSearch('bmw', { q: 'bmw', cat: 24 })
    toggleCompare(makeAd(4))
    addRecentSearch('audi', { q: 'audi' })
    setDraft('draft', { title: 'Draft ad' })

    const exported = exportLocalData()
    clearAllData()
    expect(getLocalSnapshot().savedAds).toEqual({})

    const result = importLocalData(exported)
    expect(result).toEqual({ ok: true })
    const snapshot = getLocalSnapshot()
    expect(snapshot.savedAds['3']?.collectionIds).toEqual([collection.id])
    expect(snapshot.collections[collection.id]?.name).toBe('Trip')
    expect(snapshot.compare.map((entry) => entry.id)).toEqual([4])
    expect(snapshot.recentSearches[0]?.label).toBe('audi')
    expect(snapshot.drafts.draft).toEqual({ title: 'Draft ad' })
    expect(Object.values(snapshot.savedSearches)[0]?.label).toBe('bmw')
  })

  test('import rejects invalid JSON and non-object roots', async () => {
    await ensureLocalStoreHydrated()
    toggleSavedAd(makeAd(9))
    const before = getLocalSnapshot()
    expect(importLocalData('{not json').ok).toBe(false)
    expect(importLocalData('[]').ok).toBe(false)
    expect(importLocalData('"text"').ok).toBe(false)
    expect(importLocalData('null').ok).toBe(false)
    expect(getLocalSnapshot()).toBe(before)
  })

  test('import sanitizes and persists valid object with junk', async () => {
    await ensureLocalStoreHydrated()
    const result = importLocalData(
      JSON.stringify({
        version: 7,
        savedAds: { broken: { ad: { id: 'x' } } },
        compare: [1, 2, 3, 4, 5],
      }),
    )
    expect(result).toEqual({ ok: true })
    expect(getLocalSnapshot().savedAds).toEqual({})
    expect(getLocalSnapshot().compare).toEqual([])
    await flushLocalStoreWrites()
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toMatchObject({
      version: 3,
    })
  })

  test('account linkage persists locally but is omitted and cleared across export/import', async () => {
    await ensureLocalStoreHydrated()
    setLinkedAccountId(7)
    await flushLocalStoreWrites()
    expect(getLocalSnapshot().linkedAccountId).toBe(7)
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')).toMatchObject({
      linkedAccountId: 7,
    })

    const exported = exportLocalData()
    expect(JSON.parse(exported).linkedAccountId).toBeNull()
    expect(importLocalData(JSON.stringify({ linkedAccountId: 9 }))).toEqual({ ok: true })
    expect(getLocalSnapshot().linkedAccountId).toBeNull()
    expect(sanitizeLocalData({ linkedAccountId: -3 }).linkedAccountId).toBeNull()
    expect(sanitizeLocalData({ linkedAccountId: '7' }).linkedAccountId).toBeNull()
  })
})

describe('sanitizeLocalData', () => {
  test('tolerates arbitrary values and enforces caps', () => {
    expect(sanitizeLocalData(null)).toMatchObject({ version: 3, savedAds: {}, compare: [] })
    expect(sanitizeLocalData('junk')).toMatchObject({ version: 3, collections: {} })
    expect(sanitizeLocalData([1, 2, 3])).toMatchObject({ version: 3, drafts: {} })

    const savedAds: Record<string, unknown> = {}
    for (let i = 1; i <= 600; i++) {
      savedAds[String(i)] = { ad: makeAd(i), note: 'n', collectionIds: [], savedAt: 't' }
    }
    const compare = Array.from({ length: 8 }, (_, index) => ({
      id: index + 1,
      ad: makeAd(index + 1),
      addedAt: 't',
    }))
    const collections: Record<string, unknown> = {}
    for (let i = 0; i < 150; i++) {
      collections[`c${i}`] = { id: `c${i}`, name: `Name ${i}`, createdAt: 't' }
    }
    const recentSearches = Array.from({ length: 20 }, (_, index) => ({
      id: `r${index}`,
      label: `Label ${index}`,
      search: { q: `q${index}` },
      searchedAt: 't',
    }))
    const savedSearches: Record<string, unknown> = {}
    for (let i = 0; i < 250; i++) {
      savedSearches[`s${i}`] = {
        id: `s${i}`,
        label: `S${i}`,
        search: { q: `s${i}` },
        createdAt: 't',
      }
    }

    const sanitized = sanitizeLocalData({
      version: 42,
      savedAds,
      collections,
      savedSearches,
      compare,
      recentSearches,
      drafts: { good: { a: 1 }, bad: undefined },
    })

    expect(sanitized.version).toBe(3)
    expect(Object.keys(sanitized.savedAds).length).toBe(500)
    expect(Object.keys(sanitized.collections).length).toBe(100)
    expect(Object.keys(sanitized.savedSearches).length).toBe(200)
    expect(sanitized.compare.length).toBe(4)
    expect(sanitized.recentSearches.length).toBe(MAX_RECENT_SEARCHES)
    expect(sanitized.drafts).toEqual({ good: { a: 1 } })
  })

  test('normalizes saved ad shape and drops invalid entries', () => {
    const sanitized = sanitizeLocalData({
      savedAds: {
        a: {
          ad: {
            id: 1,
            title: 'Ok',
            price: { kind: 'bogus', amount: 'free', currency: 'GBP', previousAmount: 5 },
            images: [{ small: 's', big: 'b' }, { small: 1 }],
            specs: ['x', 2],
            badges: { promoted: true, company: 'yes' },
          },
          note: '  hi  ',
          collectionIds: 'not-array',
        },
        b: { ad: { id: 2, title: 'No price' } },
        c: { ad: null },
      },
      collections: {
        c1: { id: 'c1', name: 'x'.repeat(80), createdAt: 123 },
        c2: { id: 'c2', name: '   ' },
      },
    })

    const saved = sanitized.savedAds['1']
    expect(saved).toBeDefined()
    expect(saved?.note).toBe('hi')
    expect(saved?.collectionIds).toEqual([])
    expect(saved?.ad.price).toEqual({
      kind: 'unknown',
      amount: null,
      currency: 'UNKNOWN',
      previousAmount: 5,
    })
    expect(saved?.ad.images).toEqual([{ small: 's', big: 'b' }])
    expect(saved?.ad.specs).toEqual(['x'])
    expect(saved?.ad.badges).toEqual({
      promoted: true,
      highlighted: false,
      company: false,
      isNew: false,
      urgent: false,
    })
    expect(Object.keys(sanitized.savedAds)).toEqual(['1'])
    expect(sanitized.collections.c1?.name.length).toBe(60)
    expect(sanitized.collections.c2).toBeUndefined()
    expect(sanitized.collections.c1?.createdAt).not.toBe('123')
  })

  test('normalizes implausible fixed prices across saved, compare and recently viewed entries', () => {
    const sanitized = sanitizeLocalData({
      savedAds: {
        car: {
          ad: makeAd(1, {
            price: { kind: 'fixed', amount: 13, currency: 'EUR', previousAmount: 500 },
            categoryId: 24,
            categoryName: 'Автомобили',
          }),
          note: '',
          collectionIds: [],
          savedAt: 't',
        },
        parts: {
          ad: makeAd(2, {
            price: { kind: 'fixed', amount: 5, currency: 'EUR', previousAmount: null },
            categoryId: 241,
            categoryName: 'Автомобили / Делови',
          }),
          note: '',
          collectionIds: [],
          savedAt: 't',
        },
      },
      compare: [
        {
          id: 3,
          ad: makeAd(3, {
            price: { kind: 'fixed', amount: 800, currency: 'MKD', previousAmount: null },
            categoryId: 24,
            categoryName: 'Cars',
          }),
          addedAt: 't',
        },
      ],
      recentlyViewed: [
        {
          ad: makeAd(4, {
            price: { kind: 'fixed', amount: 1, currency: 'EUR', previousAmount: null },
            categoryId: null,
            categoryName: null,
          }),
          viewedAt: 1,
        },
      ],
    })

    expect(sanitized.savedAds['1']?.ad.price).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(sanitized.savedAds['2']?.ad.price).toEqual({
      kind: 'fixed',
      amount: 5,
      currency: 'EUR',
      previousAmount: null,
    })
    expect(sanitized.compare[0]?.ad.price).toEqual({
      kind: 'negotiable',
      amount: null,
      currency: 'MKD',
      previousAmount: null,
    })
    expect(sanitized.recentlyViewed[0]?.ad.price.kind).toBe('negotiable')
  })
})
