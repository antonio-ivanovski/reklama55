import { describe, expect, test } from 'bun:test'

import type { Price } from '#/lib/domain'
import type { SearchUrlState } from '#/lib/search-params'
import {
  SEARCH_STREAM_MAX_SOURCE_PAGE,
  SEARCH_STREAM_MAX_SOURCE_PAGES,
  buildVisibleItemCursors,
  canonicalSearchCriteria,
  classifySearchItemPrice,
  cursorAfterVisibleItems,
  decodeSearchCursor,
  encodeSearchCursor,
  normalizeAgentPriceBounds,
  scanHiddenSearchRun,
  scanVisibleSearchBatch,
  type SearchSourcePage,
} from '#/lib/search-stream'

const price = (
  currency: Price['currency'],
  amount: number | null,
  kind: Price['kind'] = 'fixed',
): Price => ({ kind, amount, currency, previousAmount: null })
const eur = (amount: number | null, kind: Price['kind'] = 'fixed') => price('EUR', amount, kind)
const item = (id: number, value: Price = eur(5000)) => ({ id, price: value })

const criteria: SearchUrlState = {
  q: 'passat',
  cat: 24,
  city: 1,
  priceFrom: 1000,
  priceTo: 10000,
  sort: 'price_asc',
  f32: '7',
  f31: '84',
}

function page<T>(items: T[], total = items.length, totalPages = 1): SearchSourcePage<T> {
  return { items, total, totalPages }
}

function pagesFrom<T>(pages: Record<number, SearchSourcePage<T>>, fallbackTotal = 0) {
  return async (pageNumber: number): Promise<SearchSourcePage<T>> =>
    pages[pageNumber] ?? { items: [], total: fallbackTotal, totalPages: Object.keys(pages).length }
}

describe('cursor codec and criteria binding', () => {
  test('round-trips visible and hidden cursors, ignores view/filter order', () => {
    const visible = encodeSearchCursor(criteria, 500, 9999)
    expect(visible).toMatch(/^sw2\.v\.500\.9999\.[0-9a-f]{16}$/)
    const hidden = encodeSearchCursor(criteria, 2, 8, 'hidden')
    expect(hidden).toMatch(/^sw2\.h\.2\.8\.[0-9a-f]{16}$/)
    const reordered: SearchUrlState = {
      f31: '84',
      f32: '7',
      sort: 'price_asc',
      priceTo: 10000,
      priceFrom: 1000,
      city: 1,
      cat: 24,
      q: ' passat ',
    }
    expect(canonicalSearchCriteria(reordered)).toBe(canonicalSearchCriteria(criteria))
    expect(canonicalSearchCriteria({ ...criteria, view: 'grid' })).toBe(
      canonicalSearchCriteria(criteria),
    )
    expect(decodeSearchCursor(visible, reordered, 'visible')).toEqual({
      ok: true,
      mode: 'visible',
      page: 500,
      offset: 9999,
    })
    expect(decodeSearchCursor(hidden, reordered, 'hidden')).toEqual({
      ok: true,
      mode: 'hidden',
      page: 2,
      offset: 8,
    })
  })

  test('rejects changed criteria, malformed, wrong version, range, and mode mismatches', () => {
    const cursor = encodeSearchCursor(criteria, 2, 8)
    const [, , , , fp = ''] = cursor.split('.')
    for (const variant of [
      { ...criteria, q: 'golf' },
      { ...criteria, cat: 25 },
      { ...criteria, priceTo: 9999 },
      { ...criteria, sort: 'newest' as const },
      { ...criteria, f31: '85' },
    ]) {
      expect(decodeSearchCursor(cursor, variant)).toEqual({
        ok: false,
        reason: 'criteria-mismatch',
      })
    }
    for (const bad of [
      '',
      'garbage',
      'sw2.v.2.8',
      `sw2.x.2.8.${fp}`,
      `sw2.v.02.8.${fp}`,
      `sw2.v.2.8.xyz`,
    ]) {
      expect(decodeSearchCursor(bad, criteria)).toEqual({ ok: false, reason: 'malformed' })
    }
    expect(decodeSearchCursor(`sw1.v.2.8.${fp}`, criteria)).toEqual({
      ok: false,
      reason: 'unsupported-version',
    })
    for (const bad of [`sw2.v.0.0.${fp}`, `sw2.v.501.0.${fp}`, `sw2.v.2.10000.${fp}`]) {
      expect(decodeSearchCursor(bad, criteria)).toEqual({ ok: false, reason: 'out-of-range' })
    }
    expect(decodeSearchCursor(cursor, criteria, 'hidden')).toEqual({
      ok: false,
      reason: 'mode-mismatch',
    })
    expect(() => encodeSearchCursor(criteria, 501, 0)).toThrow(RangeError)
    expect(() => encodeSearchCursor(criteria, 1, 10000)).toThrow(RangeError)
  })

  test('normalizes price bounds', () => {
    expect(normalizeAgentPriceBounds(100.4, 50.6)).toEqual({ priceFrom: 51, priceTo: 100 })
    expect(normalizeAgentPriceBounds(2_000_000_000, 0)).toEqual({ priceFrom: 1_000_000_000 })
    expect(normalizeAgentPriceBounds(-5, Number.NaN)).toEqual({})
  })
})

describe('price eligibility and hidden classification', () => {
  test('no price constraint shows everything; constrained omits unusable and skips out-of-range fixed', () => {
    expect(classifySearchItemPrice(price('EUR', 100, 'negotiable'), {})).toBe('visible')
    expect(classifySearchItemPrice(price('EUR', 5000), {})).toBe('visible')
    expect(classifySearchItemPrice(price('EUR', 5000), { priceFrom: 5000, priceTo: 10000 })).toBe(
      'visible',
    )
    expect(classifySearchItemPrice(price('EUR', 5000), { priceTo: 4000 })).toBe('skipped')
    expect(
      classifySearchItemPrice(price('MKD', 615_000), { priceFrom: 5000, priceTo: 10000 }),
    ).toBe('visible')
    expect(classifySearchItemPrice(price('MKD', 300_000), { priceFrom: 5000 })).toBe('skipped')
    expect(classifySearchItemPrice(price('EUR', null, 'negotiable'), { priceTo: 10000 })).toBe(
      'hidden',
    )
    expect(classifySearchItemPrice(price('EUR', null, 'unknown'), { priceTo: 10000 })).toBe(
      'hidden',
    )
    expect(classifySearchItemPrice(price('USD', 5000), { priceFrom: 100, sort: 'price_asc' })).toBe(
      'hidden',
    )
    expect(classifySearchItemPrice(price('EUR', 5000), { sort: 'price_asc' })).toBe('visible')
    expect(classifySearchItemPrice(price('EUR', null, 'negotiable'), { sort: 'price_asc' })).toBe(
      'hidden',
    )
  })
})

describe('visible stream scanning', () => {
  test('emits hidden descriptors at source slots, skips out-of-range fixed, and resumes raw offset', async () => {
    const source = [
      item(1, eur(null, 'negotiable')),
      item(2, eur(null, 'negotiable')),
      item(3, eur(500)),
      item(4, eur(5000)),
      item(5, eur(500)),
      item(6, eur(7000)),
      item(6, eur(7000)),
      item(7, eur(3000)),
    ]
    const getPage = pagesFrom({ 1: page(source, 100, 3) })
    const first = await scanVisibleSearchBatch({
      criteria: { priceFrom: 1000, priceTo: 10000 },
      start: { page: 1, offset: 0 },
      getPage,
      limit: 2,
    })
    expect(first.timeline).toEqual([
      {
        kind: 'hidden',
        count: 2,
        cursor: expect.any(String),
      },
      { kind: 'ad', ad: expect.objectContaining({ id: 4 }) },
      { kind: 'ad', ad: expect.objectContaining({ id: 6 }) },
    ])
    expect(first.items.map((ad) => ad.id)).toEqual([4, 6])
    expect(first.total).toBe(100)
    const hiddenCursor = first.timeline[0]?.kind === 'hidden' ? first.timeline[0].cursor : ''
    expect(decodeSearchCursor(hiddenCursor, { priceFrom: 1000, priceTo: 10000 }, 'hidden')).toEqual(
      { ok: true, mode: 'hidden', page: 1, offset: 0 },
    )
    expect(decodeSearchCursor(first.nextCursor ?? '', { priceFrom: 1000, priceTo: 10000 })).toEqual(
      {
        ok: true,
        mode: 'visible',
        page: 1,
        offset: 6,
      },
    )

    const rest = await scanVisibleSearchBatch({
      criteria: { priceFrom: 1000, priceTo: 10000 },
      start: { page: 1, offset: 6 },
      getPage,
      limit: 10,
    })
    // Duplicate ids may repeat across distinct batches (append dedupes them);
    // within one batch they are collapsed.
    expect(rest.items.map((ad) => ad.id)).toEqual([6, 7])
    expect(rest.nextCursor).toBeNull()
  })

  test('scans across source pages, bounds pages per scan, and makes progress on empty batches', async () => {
    const pages = {
      1: page([item(1)], 200, 10),
      2: page([item(3, eur(500))], 200, 10),
      3: page([item(2, eur(null, 'negotiable'))], 200, 10),
      4: page([item(4)], 200, 10),
      5: page([], 200, 10),
      6: page([item(5)], 200, 10),
    }
    const getPage = pagesFrom(pages)
    const scan = await scanVisibleSearchBatch({
      criteria: { priceTo: 10000 },
      start: { page: 1, offset: 0 },
      getPage,
      limit: 10,
    })
    // Input criterion priceTo 10000 makes fixed 5000 visible; page 2 eur(500) also visible.
    expect(scan.items.map((ad) => ad.id)).toEqual([1, 3, 4])
    expect(scan.timeline.find((entry) => entry.kind === 'hidden')).toBeTruthy()
    expect(decodeSearchCursor(scan.nextCursor ?? '', { priceTo: 10000 })).toEqual({
      ok: true,
      mode: 'visible',
      page: 6,
      offset: 0,
    })

    // All-skipped pages still advance a cursor within the page budget.
    const skipped = await scanVisibleSearchBatch({
      criteria: { priceFrom: 100_000 },
      start: { page: 1, offset: 0 },
      getPage: async (pageNumber) =>
        page(
          Array.from({ length: 2 }, (_, index) => item(pageNumber * 10 + index, eur(100))),
          200,
          10,
        ),
      limit: 5,
    })
    expect(skipped.items).toEqual([])
    expect(skipped.timeline).toEqual([])
    expect(decodeSearchCursor(skipped.nextCursor ?? '', { priceFrom: 100_000 })).toEqual({
      ok: true,
      mode: 'visible',
      page: SEARCH_STREAM_MAX_SOURCE_PAGES + 1,
      offset: 0,
    })
  })

  test('caps at source page 500 and reports windowCapped instead of overflowing', async () => {
    const atCap = await scanVisibleSearchBatch({
      criteria: {},
      start: { page: SEARCH_STREAM_MAX_SOURCE_PAGE, offset: 0 },
      getPage: async () => page([item(500, eur(5000))], 2000, SEARCH_STREAM_MAX_SOURCE_PAGE + 1),
      limit: 1,
    })
    expect(atCap.items.map((ad) => ad.id)).toEqual([500])
    expect(atCap.nextCursor).toBeNull()
    expect(atCap.windowCapped).toBe(true)
  })

  test('dedupes ids within a batch and advances from partial consumed counts', async () => {
    const source = [item(1), item(2), item(1), item(3), item(4)]
    const scan = await scanVisibleSearchBatch({
      criteria: {},
      start: { page: 1, offset: 0 },
      getPage: pagesFrom({ 1: page(source, 10, 2) }),
      limit: 3,
    })
    expect(scan.items.map((ad) => ad.id)).toEqual([1, 2, 3])
    const cursors = buildVisibleItemCursors({}, scan)
    expect(cursors).toHaveLength(3)
    expect(cursors[2]).toBe(scan.nextCursor)
    expect(decodeSearchCursor(cursors[0] ?? '', {})).toEqual({
      ok: true,
      mode: 'visible',
      page: 1,
      offset: 1,
    })
    expect(decodeSearchCursor(cursors[1] ?? '', {})).toEqual({
      ok: true,
      mode: 'visible',
      page: 1,
      offset: 2,
    })
    expect(() => cursorAfterVisibleItems({}, scan, 0)).toThrow(RangeError)
    const resumed = await scanVisibleSearchBatch({
      criteria: {},
      start: { page: 1, offset: 2 },
      getPage: pagesFrom({ 1: page(source, 10, 2) }),
      limit: 10,
    })
    expect(resumed.items.map((ad) => ad.id)).toEqual([1, 3, 4])
  })
})

describe('hidden-run lazy scanning', () => {
  test('loads only its contiguous hidden run and stops at the first non-hidden item', async () => {
    const source = [
      item(1, eur(null, 'negotiable')),
      item(2, eur(null, 'negotiable')),
      item(3, eur(100)),
      item(4, eur(null, 'negotiable')),
      item(5, eur(5000)),
    ]
    const getPage = pagesFrom({ 1: page(source, 50, 2) })
    const hidden = await scanHiddenSearchRun({
      criteria: { priceFrom: 1000 },
      start: { page: 1, offset: 0 },
      getPage,
      limit: 45,
    })
    expect(hidden.items.map((ad) => ad.id)).toEqual([1, 2])
    expect(hidden.nextCursor).toBeNull()

    const second = await scanHiddenSearchRun({
      criteria: { priceFrom: 1000 },
      start: { page: 1, offset: 3 },
      getPage,
      limit: 45,
    })
    // Skipped fixed item at offset 2 breaks the run; offset 3 starts a new run
    // that stops before the visible fixed item at offset 4.
    expect(second.items.map((ad) => ad.id)).toEqual([4])
    expect(second.nextCursor).toBeNull()
  })

  test('bounds chunks at 45 and returns continuation only while the run continues', async () => {
    const pageOneHidden = Array.from({ length: 45 }, (_, index) =>
      item(index + 1, eur(null, 'negotiable')),
    )
    const pages = {
      1: page(pageOneHidden, 60, 2),
      2: page(
        [
          item(46, eur(null, 'negotiable')),
          item(47, eur(null, 'negotiable')),
          item(48, eur(null, 'negotiable')),
          item(1000, eur(5000)),
        ],
        60,
        2,
      ),
    }
    const getPage = pagesFrom(pages)
    const criteriaRun: SearchUrlState = { sort: 'price_asc' }
    const first = await scanHiddenSearchRun({
      criteria: criteriaRun,
      start: { page: 1, offset: 0 },
      getPage,
      limit: 45,
    })
    expect(first.items).toHaveLength(45)
    expect(first.nextCursor).not.toBeNull()
    expect(decodeSearchCursor(first.nextCursor ?? '', criteriaRun, 'hidden')).toEqual({
      ok: true,
      mode: 'hidden',
      page: 2,
      offset: 0,
    })
    const second = await scanHiddenSearchRun({
      criteria: criteriaRun,
      start: { page: 2, offset: 0 },
      getPage,
      limit: 45,
    })
    expect(second.items.map((ad) => ad.id)).toEqual([46, 47, 48])
    expect(second.nextCursor).toBeNull()
  })
})
