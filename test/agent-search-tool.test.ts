import { describe, expect, test } from 'bun:test'

import type { AgentSearchResult } from '#/lib/agent/chat'
import { decodeSearchCursor } from '#/lib/agent/search-window'
import type { AdSummary, SearchParams, SearchResult, Taxonomy } from '#/lib/domain'
import { AgentToolInputError, createAgentTools } from '#/server/agent/tools.server'

interface SearchInput {
  query?: string
  categoryId?: number
  priceFrom?: number
  priceTo?: number
  page?: number
  cursor?: string
}

function ad(id: number, amount = 6000): AdSummary {
  return {
    id,
    title: `Listing ${id}`,
    price: { kind: 'fixed', amount, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-12-10T09:30:00Z',
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function result(items: AdSummary[], overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    items,
    total: items.length,
    totalPages: items.length > 0 ? 1 : 0,
    page: 1,
    pageSize: 45,
    promoted: [],
    organic: items,
    ...overrides,
  }
}

const taxonomy: Taxonomy = {
  categories: [{ id: 24, parentId: 1, title: 'Cars', rank: 1, level: 2, hasChildren: false }],
  cities: [],
}

const searchCriteria = { query: 'vw', categoryId: 24, priceFrom: 5000, priceTo: 10000 }
const windowCriteria = { q: 'vw', cat: 24, priceFrom: 5000, priceTo: 10000 }

function createHarness(resultFor: (params: SearchParams) => SearchResult) {
  const calls: SearchParams[] = []
  const tools = createAgentTools('en', {
    getTaxonomy: async () => taxonomy,
    getFilterSchema: async () => ({ categoryId: 0, controls: [] }),
    searchAds: async (params) => {
      calls.push(params)
      return resultFor(params)
    },
  })
  const execute = tools.search_ads.execute
  if (!execute) throw new Error('search_ads tool is missing execute')
  async function search(input: SearchInput): Promise<AgentSearchResult> {
    const output = await execute(input, { toolCallId: 'test', messages: [], context: {} })
    if (Symbol.asyncIterator in output) throw new Error('search_ads returned a stream')
    return output
  }
  return { search, calls }
}

async function expectCriteriaMismatch(run: () => Promise<unknown>): Promise<void> {
  const error = await run().then(
    () => null,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(AgentToolInputError)
  expect(error instanceof Error ? error.message : '').toContain(
    'does not match these search criteria',
  )
}

describe('search_ads shared search window', () => {
  test('normalizes bounds, dedupes, caps at 8 and preserves upstream totals', async () => {
    const items = [
      ...Array.from({ length: 10 }, (_, index) => ad(index + 1)),
      ad(1),
      ad(20, 4000),
      ad(21, 10001),
    ]
    const { search, calls } = createHarness(() => result(items, { total: 120, totalPages: 3 }))
    const first = await search({ ...searchCriteria, priceFrom: 10000, priceTo: 5000 })

    expect(calls[0]).toMatchObject({ priceFrom: 5000, priceTo: 10000, page: 1 })
    expect(first.total).toBe(120)
    expect(first.totalPages).toBe(3)
    expect(first.returnedCount).toBe(8)
    expect(first.items.map((item) => item.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(decodeSearchCursor(first.nextCursor ?? '', windowCriteria)).toEqual({
      ok: true,
      page: 1,
      offset: 8,
    })
  })

  test('continues for identical criteria and rejects changed criteria before fetching', async () => {
    const { search, calls } = createHarness((params) =>
      params.page === 2
        ? result([ad(111), ad(112)], { total: 30, totalPages: 3, page: 2 })
        : result(
            Array.from({ length: 10 }, (_, index) => ad(101 + index)),
            {
              total: 30,
              totalPages: 3,
              page: 1,
            },
          ),
    )
    const first = await search(searchCriteria)
    expect(first.returnedCount).toBe(8)

    const second = await search({ ...searchCriteria, page: 3, cursor: first.nextCursor })
    expect(calls[1]?.page).toBe(1)
    expect(second.page).toBe(1)
    expect(second.items.map((item) => item.id)).toEqual([109, 110])
    expect(second.returnedCount).toBe(2)
    expect(second.total).toBe(30)
    expect(decodeSearchCursor(second.nextCursor ?? '', windowCriteria)).toEqual({
      ok: true,
      page: 2,
      offset: 0,
    })

    await expectCriteriaMismatch(() =>
      search({ ...searchCriteria, query: 'golf', cursor: first.nextCursor }),
    )
    await expectCriteriaMismatch(() =>
      search({ ...searchCriteria, priceTo: 9000, cursor: first.nextCursor }),
    )
    expect(calls).toHaveLength(2)
  })
})
