import { describe, expect, test } from 'bun:test'

import {
  SEARCH_WINDOW_MAX_ITEMS,
  SEARCH_WINDOW_MAX_PAGE,
  buildNextSearchCursor,
  canonicalSearchCriteria,
  decodeSearchCursor,
  eligibleSearchWindowItems,
  encodeSearchCursor,
  normalizeAgentPriceBounds,
  normalizeSearchPage,
  selectSearchWindow,
  type SearchWindowCriteria,
  type SearchWindowItem,
  type SearchWindowSelectionInput,
} from '#/lib/agent/search-window'
import type { Price } from '#/lib/domain'
import type { SearchUrlState } from '#/lib/search-params'

const price = (
  currency: Price['currency'],
  amount: number | null,
  kind: Price['kind'] = 'fixed',
): Price => ({ kind, amount, currency, previousAmount: null })
const eur = (amount: number | null, kind: Price['kind'] = 'fixed') => price('EUR', amount, kind)
const item = (id: number, value: Price = eur(5000)): SearchWindowItem => ({ id, price: value })
const items = (count: number) => Array.from({ length: count }, (_, index) => item(index + 1))
const windowFor = (overrides: Partial<SearchWindowSelectionInput<SearchWindowItem>> = {}) =>
  selectSearchWindow({ items: items(12), page: 1, total: 90, totalPages: 3, ...overrides })
const encode = encodeSearchCursor
const decode = decodeSearchCursor
const buildNext = buildNextSearchCursor
const criteria: SearchWindowCriteria = {
  q: 'passat',
  cat: 24,
  city: 1,
  priceFrom: 1000,
  priceTo: 10000,
  sort: 'price_asc',
  f32: '7',
  f31: '84',
}

describe('bounds and eligibility', () => {
  test('normalizes EUR bounds and clamps pages', () => {
    expect(normalizeAgentPriceBounds(100.4, 50.6)).toEqual({ priceFrom: 51, priceTo: 100 })
    expect(normalizeAgentPriceBounds(2_000_000_000, 0)).toEqual({ priceFrom: 1_000_000_000 })
    expect(normalizeAgentPriceBounds(-5, Number.NaN)).toEqual({})
    expect(normalizeSearchPage(undefined)).toBe(1)
    expect(normalizeSearchPage(2.9)).toBe(2)
    expect(normalizeSearchPage(999)).toBe(SEARCH_WINDOW_MAX_PAGE)
  })
  test('filters mixed currencies and dedupes ids with existing price semantics', () => {
    const source = [
      item(1, eur(9_000)),
      item(2, eur(15_499)),
      item(3, eur(100)),
      item(4, price('MKD', 615_000)),
      item(5, price('MKD', 26_000)),
      item(6, eur(null, 'negotiable')),
      item(7, { kind: 'fixed', amount: 1_000_000, currency: 'USD', previousAmount: null }),
      item(1, eur(1)),
    ]
    const ids = (bounds: { priceFrom?: number; priceTo?: number }) =>
      eligibleSearchWindowItems(source, bounds).map((ad) => ad.id)
    expect(ids({ priceFrom: 500, priceTo: 10_000 })).toEqual([1, 4, 6, 7])
    expect(ids({ priceTo: 300 })).toEqual([3, 6, 7])
  })
})

describe('selection and continuation', () => {
  test('caps at 8 and keeps upstream totals distinct', () => {
    const selection = windowFor({ page: 501, total: 321, totalPages: 8, limit: 99 })
    expect(selection.items.map((ad) => ad.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(selection).toMatchObject({
      sourcePage: 500,
      limit: SEARCH_WINDOW_MAX_ITEMS,
      sourceItemCount: 12,
      eligibleCount: 12,
      sourceTotal: 321,
      sourceTotalPages: 8,
    })
    const filtered = windowFor({
      items: [item(1, eur(50_000))],
      total: 500,
      totalPages: 12,
      bounds: { priceTo: 10_000 },
    })
    expect(filtered).toMatchObject({
      items: [],
      eligibleCount: 0,
      sourceTotal: 500,
      sourceTotalPages: 12,
    })
  })
  test('round-trips cursor, binds criteria excluding page with stable key order', () => {
    const cursor = encode(criteria, 500, 9999)
    expect(cursor).toMatch(/^sw1\.500\.9999\.[0-9a-f]{16}$/)
    const stateWithPage: SearchUrlState = { ...criteria, page: 9, view: 'grid' }
    const { q, cat, city, priceFrom, priceTo, sort, f32, f31 } = criteria
    const reordered: SearchWindowCriteria = { f31, f32, sort, priceTo, priceFrom, city, cat, q }
    expect(canonicalSearchCriteria(stateWithPage)).toBe(canonicalSearchCriteria(criteria))
    expect(canonicalSearchCriteria(reordered)).toBe(canonicalSearchCriteria(criteria))
    const expected = { ok: true, page: 500, offset: 9999 } as const
    expect(decode(cursor, criteria)).toEqual(expected)
    expect(decode(cursor, stateWithPage)).toEqual(expected)
    expect(decode(cursor, reordered)).toEqual(expected)
  })
  test('rejects changed criteria, malformed, wrong-version and out-of-range cursors', () => {
    const cursor = encode(criteria, 2, 8)
    const [, , , fp = ''] = cursor.split('.')
    const changed = [
      { ...criteria, q: 'golf' },
      { ...criteria, cat: 25 },
      { ...criteria, priceTo: 9999 },
      { ...criteria, sort: 'newest' as const },
      { ...criteria, f31: '85' },
    ]
    for (const variant of changed)
      expect(decode(cursor, variant)).toEqual({ ok: false, reason: 'criteria-mismatch' })
    const malformed = ['', 'garbage', 'sw1.2.8', `sw1.02.8.${fp}`, 'sw1.2.8.xyz']
    for (const bad of malformed)
      expect(decode(bad, criteria)).toEqual({ ok: false, reason: 'malformed' })
    expect(decode(`sw2.2.8.${fp}`, criteria)).toEqual({ ok: false, reason: 'unsupported-version' })
    for (const bad of [`sw1.0.0.${fp}`, `sw1.501.0.${fp}`, `sw1.2.10000.${fp}`]) {
      expect(decode(bad, criteria)).toEqual({ ok: false, reason: 'out-of-range' })
    }
    expect(() => encode(criteria, 501, 0)).toThrow(RangeError)
    expect(() => encode(criteria, 1, 10000)).toThrow(RangeError)
  })
  test('resumes from actual serialized count after shrink beyond nominal page size', () => {
    const source = items(60)
    const first = windowFor({ items: source, offset: 48 })
    expect(first.items.map((ad) => ad.id)).toEqual([49, 50, 51, 52, 53, 54, 55, 56])
    const next = buildNext({ criteria, selection: first, returnedCount: 5 })
    expect(decode(next ?? '', criteria)).toEqual({ ok: true, page: 1, offset: 53 })
    expect(() => buildNext({ criteria, selection: first, returnedCount: 0 })).toThrow(RangeError)
    const resumed = windowFor({ items: source, offset: 53 })
    expect(resumed.items.map((ad) => ad.id)).toEqual([54, 55, 56, 57, 58, 59, 60])
  })
  test('advances only exhausted pages including empty filtered pages and stops at page 500', () => {
    const bounds = { priceTo: 10_000 }
    const emptyPage = windowFor({ items: [item(1, eur(50_000))], bounds })
    expect(emptyPage.items).toEqual([])
    const next = buildNext({ criteria, selection: emptyPage, returnedCount: 0 })
    expect(decode(next ?? '', criteria)).toEqual({ ok: true, page: 2, offset: 0 })
    const completePage = windowFor({ items: [item(1)] })
    const page2 = buildNext({ criteria, selection: completePage, returnedCount: 1 })
    expect(decode(page2 ?? '', criteria)).toEqual({ ok: true, page: 2, offset: 0 })
    const last = windowFor({ items: [item(1, eur(50_000))], page: 3, bounds })
    expect(buildNext({ criteria, selection: last, returnedCount: 0 })).toBeNull()
    const page500 = windowFor({ items: [item(1)], page: 500, total: 900, totalPages: 900 })
    expect(buildNext({ criteria, selection: page500, returnedCount: 1 })).toBeNull()
  })
})
