import { describe, expect, test } from 'bun:test'

import type { z } from 'zod'

import {
  agentApplySearchInputSchema,
  type agentSearchAdsInputSchema,
  type AgentSearchResult,
} from '#/lib/agent/chat'
import type { AdSummary, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import type { SearchUrlState } from '#/lib/search-params'
import {
  decodeSearchCursor,
  scanVisibleSearchBatch,
  type SearchSourcePage,
} from '#/lib/search-stream'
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

function pageOf(
  items: AdSummary[],
  total = items.length,
  totalPages = items.length > 0 ? 1 : 0,
): SearchSourcePage<AdSummary> {
  return { items, total, totalPages }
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

const filterSchema: FilterSchema = {
  categoryId: 24,
  controls: [
    {
      kind: 'select',
      key: 'f101',
      propertyId: 101,
      label: 'Марка',
      labelEn: 'Brand',
      multiple: false,
      options: [
        { value: '1', label: 'Volkswagen' },
        { value: '2', label: 'BMW' },
      ],
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f102',
      propertyId: 102,
      label: 'Гориво',
      labelEn: 'Fuel',
      multiple: false,
      options: [
        { value: '1', label: 'Бензин', labelEn: 'Petrol' },
        { value: '2', label: 'Дизел', labelEn: 'Diesel' },
      ],
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'select',
      key: 'f103',
      propertyId: 103,
      label: 'Модел',
      labelEn: 'Model',
      multiple: false,
      options: [
        { value: '10', label: 'Passat', parentValue: '1' },
        { value: '20', label: 'X5', parentValue: '2' },
      ],
      dependsOn: 'f101',
      display: 'chips',
      group: 'primary',
    },
    {
      kind: 'range',
      fromKey: 'f104_from',
      toKey: 'f104_to',
      propertyId: 104,
      label: 'Година',
      labelEn: 'Year',
      presets: [],
      group: 'more',
    },
  ],
}

const searchCriteria = { query: 'vw', categoryId: 24, priceFrom: 5000, priceTo: 10000 }
const windowCriteria: SearchUrlState = { q: 'vw', cat: 24, priceFrom: 5000, priceTo: 10000 }

function createHarness(
  source:
    | SearchSourcePage<AdSummary>
    | ((page: number, criteria: SearchUrlState) => SearchSourcePage<AdSummary>) = pageOf([ad(1)]),
  schema: FilterSchema = { categoryId: 0, controls: [] },
) {
  const calls: SearchUrlState[] = []
  const pageCalls: number[] = []
  const tools = createAgentTools('en', {
    getTaxonomy: async () => taxonomy,
    getFilterSchema: async () => schema,
    searchStream: async (input) => {
      calls.push(input.criteria)
      let start: { page: number; offset: number } = { page: 1, offset: 0 }
      if (typeof input.cursor === 'string') {
        const decoded = decodeSearchCursor(input.cursor, input.criteria, 'visible')
        if (!decoded.ok) throw new Error(`unexpected cursor ${decoded.reason}`)
        start = { page: decoded.page, offset: decoded.offset }
      }
      return await scanVisibleSearchBatch<AdSummary>({
        criteria: input.criteria,
        start: { page: start.page, offset: start.offset },
        limit: input.limit,
        getPage: async (page) => {
          pageCalls.push(page)
          return typeof source === 'function' ? source(page, input.criteria) : source
        },
      })
    },
  })
  const execute = tools.search_ads.execute
  if (!execute) throw new Error('search_ads tool is missing execute')
  async function search(input: SearchInput): Promise<AgentSearchResult> {
    const output = await execute(input, { toolCallId: 'test', messages: [], context: {} })
    if (Symbol.asyncIterator in output) throw new Error('search_ads returned a stream')
    return output
  }
  return { search, calls, pageCalls }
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
    const { search, calls } = createHarness(pageOf([ad(1)]))
    const first = await search({ query: 'vw', category: 'cars', city: 'Skopje' })
    expect(calls[0]).toMatchObject({ q: 'vw', cat: 24, city: 1 })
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
    expect(calls[1]).toMatchObject({ cat: 24, city: 1 })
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

  test('resolves bilingual filter labels and dependencies into canonical applied summaries', async () => {
    const { search, calls } = createHarness(pageOf([ad(1)]), filterSchema)
    const first = await search({
      categoryId: 24,
      filters: {
        Модел: 'X5',
        Марка: 'bmw',
        Гориво: 'Дизел',
        Година_min: 2016,
        Година_max: 2020,
      },
    })
    expect(calls[0]).toMatchObject({
      f101: '2',
      f102: '2',
      f103: '20',
      f104_from: '2016',
      f104_to: '2020',
    })
    expect(first.applied.filters).toEqual([
      'Brand: BMW',
      'Fuel: Diesel',
      'Model: X5',
      'Year: 2016 – 2020',
    ])
    expect(first.url).toContain('f101=2')
  })

  test('rejects invalid filters and unmet dependencies before fetching', async () => {
    const { search, calls } = createHarness(pageOf([ad(1)]), filterSchema)
    async function rejected(input: SearchInput): Promise<AgentToolInputError> {
      const error = await search(input).then(
        () => null,
        (caught: unknown) => caught,
      )
      expect(error).toBeInstanceOf(AgentToolInputError)
      if (!(error instanceof AgentToolInputError)) throw new Error('Expected AgentToolInputError')
      return error
    }

    const missingParent = await rejected({ categoryId: 24, filters: { Модел: 'X5' } })
    expect(missingParent.message).toContain("depends on 'Brand'")
    const wrongParent = await rejected({
      categoryId: 24,
      filters: { Марка: 'Volkswagen', Модел: 'X5' },
    })
    expect(wrongParent.message).toContain('does not match the chosen Brand')
    const unknown = await rejected({ categoryId: 24, filters: { Боја: 'Црвена' } })
    expect(unknown.message).toContain("Filter 'Боја' is not available for Автомобили")
    const badOption = await rejected({ categoryId: 24, filters: { Гориво: 'Steam' } })
    expect(badOption.message).toContain('Petrol (1)')
    const bounds = await rejected({
      categoryId: 24,
      filters: { Година_from: 2020, Година_to: 2016 },
    })
    expect(bounds.message).toContain('greater than')
    const emptyValue = await rejected({ categoryId: 24, filters: { f102: '' } })
    expect(emptyValue.message).toContain('needs a value')
    expect(calls).toHaveLength(0)
  })

  test('rejects conflicting and ambiguous names before cursor checks or fetching', async () => {
    const { search, calls } = createHarness(pageOf([ad(1)]))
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

  test('normalizes bounds, excludes invalid prices, caps at 8 and preserves upstream totals', async () => {
    const items = [
      ...Array.from({ length: 10 }, (_, index) => ad(index + 1)),
      ad(1),
      ad(20, 4000),
      ad(21, 10001),
      {
        ...ad(22),
        price: {
          kind: 'negotiable' as const,
          amount: null,
          currency: 'EUR' as const,
          previousAmount: null,
        },
      },
    ]
    const { search, calls } = createHarness(pageOf(items, 120, 3))
    const first = await search({ ...searchCriteria, priceFrom: 10000, priceTo: 5000 })

    expect(calls[0]).toMatchObject({ priceFrom: 5000, priceTo: 10000 })
    expect(first.total).toBe(120)
    expect(first.returnedCount).toBe(8)
    expect(first.items.map((item) => item.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(decodeSearchCursor(first.nextCursor ?? '', windowCriteria, 'visible')).toEqual({
      ok: true,
      mode: 'visible',
      page: 1,
      offset: 8,
    })
  })

  test('continues across source pages for identical criteria and rejects changed criteria before fetching', async () => {
    const pageOne = Array.from({ length: 10 }, (_, index) => ad(101 + index))
    const pageTwo = [ad(111), ad(112), ad(113), ad(114)]
    const { search, calls } = createHarness((page) =>
      page === 2 ? pageOf(pageTwo, 30, 2) : pageOf(pageOne, 30, 2),
    )
    const first = await search(searchCriteria)
    expect(first.returnedCount).toBe(8)
    expect(first.items.map((item) => item.id)).toEqual([101, 102, 103, 104, 105, 106, 107, 108])

    const second = await search({ ...searchCriteria, cursor: first.nextCursor })
    expect(calls[1]).toMatchObject({ q: 'vw', cat: 24, priceFrom: 5000, priceTo: 10000 })
    expect(second.items.map((item) => item.id)).toEqual([109, 110, 111, 112, 113, 114])
    expect(second.returnedCount).toBe(6)
    expect(second.total).toBe(30)
    expect(second.nextCursor).toBeUndefined()

    await expectCriteriaMismatch(() =>
      search({ ...searchCriteria, query: 'golf', cursor: first.nextCursor }),
    )
    await expectCriteriaMismatch(() =>
      search({ ...searchCriteria, priceTo: 9000, cursor: first.nextCursor }),
    )
    expect(calls).toHaveLength(2)
  })
})
