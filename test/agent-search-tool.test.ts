import { describe, expect, test } from 'bun:test'

import type { z } from 'zod'

import {
  agentApplySearchInputSchema,
  type agentSearchAdsInputSchema,
  type AgentSearchResult,
} from '#/lib/agent/chat'
import { decodeSearchCursor } from '#/lib/agent/search-window'
import type { AdSummary, SearchParams, SearchResult, Taxonomy } from '#/lib/domain'
import { AgentToolInputError, createAgentTools } from '#/server/agent/tools.server'

type SearchInput = z.input<typeof agentSearchAdsInputSchema>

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
  categories: [
    { id: 24, parentId: null, title: 'Автомобили', rank: 1, level: 1, hasChildren: true },
    { id: 159, parentId: null, title: 'Станови', rank: 2, level: 1, hasChildren: false },
    { id: 558, parentId: null, title: 'Мобилни телефони', rank: 3, level: 1, hasChildren: true },
    { id: 559, parentId: 558, title: 'Мобилни телефони', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 4, parentId: null, name: 'Тетово', latitude: null, longitude: null, hasChildren: false },
    { id: 267, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
    { id: 400, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
  ],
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
  test('resolves bilingual names directly and returns normalized applied ids', async () => {
    const { search, calls } = createHarness(() => result([ad(1)]))
    const first = await search({ query: 'vw', category: 'cars', city: 'Skopje' })
    expect(calls[0]).toMatchObject({ q: 'vw', categoryId: 24, cityId: 1 })
    expect(first.applied).toMatchObject({
      categoryId: 24,
      category: 'Автомобили',
      cityId: 1,
      city: 'Скопје',
    })

    const macedonian = await search({
      category: 'Автомобили',
      categoryId: 24,
      city: 'Скопје',
      cityId: 1,
    })
    expect(calls[1]).toMatchObject({ categoryId: 24, cityId: 1 })
    expect(macedonian.applied.categoryId).toBe(24)
    const disambiguated = await search({
      category: 'Мобилни телефони',
      categoryId: 559,
      city: 'Центар',
      cityId: 267,
    })
    expect(disambiguated.applied).toMatchObject({ categoryId: 559, cityId: 267 })
    expect('category' in agentApplySearchInputSchema.shape).toBe(false)
    expect('city' in agentApplySearchInputSchema.shape).toBe(false)
    expect(agentApplySearchInputSchema.safeParse({ categoryId: 24, cityId: 1 }).success).toBe(true)
  })

  test('rejects conflicting and ambiguous names before cursor checks or fetching', async () => {
    const { search, calls } = createHarness(() => result([ad(1)]))
    async function rejected(input: SearchInput): Promise<AgentToolInputError> {
      const error = await search(input).then(
        () => null,
        (caught: unknown) => caught,
      )
      expect(error).toBeInstanceOf(AgentToolInputError)
      if (!(error instanceof AgentToolInputError)) throw new Error('Expected AgentToolInputError')
      return error
    }

    const categoryConflict = await rejected({ category: 'cars', categoryId: 159 })
    expect(categoryConflict.message).toContain('conflicts with categoryId 159')
    const cityConflict = await rejected({ city: 'Skopje', cityId: 4 })
    expect(cityConflict.message).toContain('conflicts with cityId 4')
    const ambiguousCategory = await rejected({ category: 'Мобилни телефони', cursor: 'bad' })
    expect(ambiguousCategory.message).toContain('558')
    expect(ambiguousCategory.message).toContain('559')
    expect(ambiguousCategory.message).not.toContain('Cursor')
    const ambiguousCity = await rejected({ city: 'Центар', cursor: 'bad' })
    expect(ambiguousCity.message).toContain('267')
    expect(ambiguousCity.message).toContain('400')
    expect(calls).toHaveLength(0)
  })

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
