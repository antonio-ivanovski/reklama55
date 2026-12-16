import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

import { render, screen, waitFor } from '@testing-library/react'
import type { WebMCP } from 'webmcp-types'

import { SellerContactCard } from '#/components/SellerContactCard'
import { SearchAgentTools } from '#/features/agent/SearchAgentTools'
import {
  createCompareAdsTool,
  createGetCurrentAdTool,
  createGetFilterOptionsTool,
  createListSavedAdsTool,
  createOpenAdTool,
  createRevealSellerContactTool,
  createRunSavedSearchTool,
  createSearchAdsTool,
  createToggleSavedAdTool,
} from '#/features/agent/tools'
import type {
  AdLookup,
  SearchNavigate,
  SearchNavigationOptions,
  SearchPageData,
} from '#/features/agent/tools'
import type { ToolContext } from '#/lib/agent/define-tool'
import { OUTPUT_BUDGET, ToolError, measureOutput } from '#/lib/agent/format'
import type { AdDetail, AdSummary, Locale, SearchPageResult, Seller, Taxonomy } from '#/lib/domain'
import type { FilterControl, FilterSchema } from '#/lib/filters'
import type { Collection, LocalSnapshot, SavedAd, SavedSearch } from '#/lib/local-store'
import { buildSearchQueryString, cleanSearchState, type SearchUrlState } from '#/lib/search-params'
import {
  buildVisibleItemCursors,
  canonicalSearchCriteria,
  decodeSearchCursor,
  scanVisibleSearchBatch,
  type SearchSourcePage,
} from '#/lib/search-stream'

// ---------------------------------------------------------------------------
// Docs schemas (validated structurally without adding a dependency)
// ---------------------------------------------------------------------------

interface JsonSchemaNode {
  type?: string | string[]
  properties?: Record<string, JsonSchemaNode>
  required?: string[]
  items?: JsonSchemaNode
  enum?: unknown[]
  oneOf?: JsonSchemaNode[]
  anyOf?: JsonSchemaNode[]
  minItems?: number
  maxItems?: number
  description?: string
}

interface DocTool {
  name: string
  description: string
  inputSchema: JsonSchemaNode
  outputSchema?: JsonSchemaNode
  annotations?: Record<string, boolean>
}

function isDocTool(value: unknown): value is DocTool {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.description === 'string' &&
    isRecord(value.inputSchema)
  )
}

function loadDocTools(): DocTool[] {
  const raw: unknown = JSON.parse(
    readFileSync(new URL('../docs/webmcp/schema.json', import.meta.url), 'utf8'),
  )
  if (!isRecord(raw) || !Array.isArray(raw.tools)) {
    throw new Error('docs/webmcp/schema.json has an unexpected shape')
  }
  return raw.tools.filter(isDocTool)
}

const docs = { tools: loadDocTools() }

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    case 'array':
      return Array.isArray(value)
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value)
    case 'number':
      return typeof value === 'number'
    case 'string':
      return typeof value === 'string'
    case 'boolean':
      return typeof value === 'boolean'
    case 'null':
      return value === null
    default:
      return true
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function schemaErrors(value: unknown, schema: JsonSchemaNode, path = '$'): string[] {
  if (schema.oneOf) {
    const branches = schema.oneOf
    const passing = branches.filter((branch) => schemaErrors(value, branch, path).length === 0)
    return passing.length === 1
      ? []
      : [`${path}: expected exactly one oneOf branch, matched ${passing.length}`]
  }
  if (schema.anyOf) {
    const branches = schema.anyOf
    const passing = branches.filter((branch) => schemaErrors(value, branch, path).length === 0)
    return passing.length >= 1 ? [] : [`${path}: no anyOf branch matched`]
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((type) => matchesType(value, type))) {
      return [`${path}: expected type ${types.join('|')}`]
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    return [`${path}: value is not in enum`]
  }
  const errors: string[] = []
  if (isRecord(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(`${path}.${key}: missing required property`)
    }
    for (const [key, childValue] of Object.entries(value)) {
      const childSchema = schema.properties?.[key]
      if (childSchema) errors.push(...schemaErrors(childValue, childSchema, `${path}.${key}`))
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: expected at least ${schema.minItems} items`)
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: expected at most ${schema.maxItems} items`)
    }
    const itemSchema = schema.items
    if (itemSchema) {
      value.forEach((item, index) => {
        errors.push(...schemaErrors(item, itemSchema, `${path}[${index}]`))
      })
    }
  }
  return errors
}

function expectValidOutput(toolName: string, payload: unknown): void {
  expect(measureOutput(payload)).toBeLessThanOrEqual(OUTPUT_BUDGET)
  const doc = docs.tools.find((tool) => tool.name === toolName)
  if (!doc) throw new Error(`Missing docs schema for ${toolName}`)
  if (doc.outputSchema) {
    expect(schemaErrors(payload, doc.outputSchema)).toEqual([])
  }
}

const context = (): ToolContext => ({ signal: new AbortController().signal })

async function expectToolError(
  run: () => Promise<unknown>,
  code: string,
  messagePart?: string,
): Promise<ToolError> {
  let caught: unknown
  try {
    await run()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(ToolError)
  if (!(caught instanceof ToolError)) throw new Error('Expected a ToolError')
  expect(caught.code).toBe(code)
  if (messagePart !== undefined) expect(caught.message).toContain(messagePart)
  return caught
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const taxonomy: Taxonomy = {
  categories: [
    {
      id: 1,
      parentId: null,
      title: 'Моторни возила',
      rank: 1,
      level: 1,
      hasChildren: true,
    },
    { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: true },
    { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChildren: true },
    { id: 159, parentId: 157, title: 'Станови', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 2, parentId: null, name: 'Битола', latitude: null, longitude: null, hasChildren: false },
    { id: 4, parentId: null, name: 'Тетово', latitude: null, longitude: null, hasChildren: false },
  ],
}

function carsSchema(): FilterSchema {
  return {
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
          { value: '3', label: 'Audi' },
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
          { value: '3', label: 'Хибрид', labelEn: 'Hybrid' },
          { value: '4', label: 'Електричен', labelEn: 'Electric' },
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
          { value: '11', label: 'Golf', parentValue: '1' },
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
        presets: [
          { label: '2016', value: 2016 },
          { label: '2019', value: 2019 },
        ],
        group: 'more',
      },
    ],
  }
}

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: 'Volkswagen Passat 2.0 TDI',
    price: { kind: 'fixed', amount: 9200, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-12-10T09:30:00Z',
    dateLabel: null,
    specs: ['2016', '145,000 km', 'Diesel'],
    badges: {
      promoted: false,
      highlighted: false,
      company: false,
      isNew: false,
      urgent: false,
    },
    ...overrides,
  }
}

function makeSeller(overrides: Partial<Seller> = {}): Seller {
  return {
    id: 7,
    name: 'Marko Petrović',
    city: 'Скопје',
    municipality: 'Аеродром',
    address: null,
    description: null,
    slogan: null,
    phone: '+389 70 123 456',
    email: 'marko.example@example.mk',
    website: null,
    facebook: null,
    youtube: null,
    instagram: null,
    tiktok: null,
    isVerified: true,
    isPremium: false,
    isCompany: false,
    logoUrl: null,
    onViber: false,
    onWhatsapp: false,
    activeAdsCount: 0,
    latestAds: [],
    ...overrides,
  }
}

function makeAdDetail(id: number, overrides: Partial<AdDetail> = {}): AdDetail {
  const base = makeAd(id)
  return {
    ...base,
    description:
      'Well maintained Passat, serviced regularly, new timing belt and tyres. Registered until next year.',
    specs: [
      { propertyId: 1, label: 'Year', value: '2016' },
      { propertyId: 2, label: 'Mileage', value: '145,000 km' },
      { propertyId: 3, label: 'Fuel', value: 'Diesel' },
      { propertyId: 4, label: 'Transmission', value: 'Automatic' },
    ],
    images: [
      {
        small: 'https://reklama5.mk/photos/small/a.jpg',
        big: 'https://reklama5.mk/photos/big/a.jpg',
      },
    ],
    latitude: null,
    longitude: null,
    locationText: 'Skopje, Aerodrom',
    categoryText: 'Cars',
    seller: makeSeller(),
    originalUrl: `https://reklama5.mk/AdDetails?ad=${id}`,
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

function summaryFromDetail(ad: AdDetail): AdSummary {
  return {
    id: ad.id,
    title: ad.title,
    price: ad.price,
    imageUrl: ad.imageUrl,
    imageCount: ad.imageCount,
    images: ad.images.slice(0, 12),
    cityId: ad.cityId,
    cityName: ad.cityName,
    categoryId: ad.categoryId,
    categoryName: ad.categoryName,
    publishedAt: ad.publishedAt,
    dateLabel: ad.dateLabel,
    specs: ad.specs.map((spec) => `${spec.label}: ${spec.value}`),
    badges: ad.badges,
  }
}

function makeSnapshot(overrides: Partial<LocalSnapshot> = {}): LocalSnapshot {
  return {
    version: 3,
    savedAds: {},
    collections: {},
    savedSearches: {},
    compare: [],
    recentSearches: [],
    recentlyViewed: [],
    displayCurrency: 'EUR',
    drafts: {},
    linkedAccountId: null,
    pendingSavedAds: {},
    pendingSavedSearches: {},
    hydrated: true,
    ...overrides,
  }
}

function pageOf(
  items: AdSummary[],
  total = items.length,
  totalPages = items.length > 0 ? 1 : 0,
): SearchSourcePage<AdSummary> {
  return { items, total, totalPages }
}

const defaultSearchItems = [
  makeAd(482193),
  makeAd(482194, {
    title: 'Volkswagen Golf 2.0 TDI',
    price: { kind: 'fixed', amount: 9800, currency: 'EUR', previousAmount: null },
    specs: ['2015', '162,000 km', 'Diesel'],
  }),
]

type StreamPageSource =
  | Record<number, SearchSourcePage<AdSummary>>
  | ((state: SearchUrlState, page: number) => SearchSourcePage<AdSummary>)

function createSearchHarness(
  options: {
    locale?: Locale
    pages?: StreamPageSource
    firstData?: (state: SearchUrlState) => Promise<SearchPageData> | SearchPageData
    getFilterSchema?: (catId: number, ctx: ToolContext) => Promise<FilterSchema>
    appendResult?: boolean
  } = {},
) {
  const navCalls: SearchNavigationOptions[] = []
  const requestCalls: SearchUrlState[] = []
  const loadMoreCalls: Array<{ state: SearchUrlState; cursor: string }> = []
  const appendedBatches: SearchPageResult[] = []
  let activeCriteriaKey: string | null = null
  const pageSource: StreamPageSource = options.pages ?? {
    1: pageOf(defaultSearchItems, 42, 1),
  }

  async function scan(state: SearchUrlState, cursor: string | undefined, limit: number) {
    const effective = cleanSearchState(state)
    let start = { page: 1, offset: 0 }
    if (cursor) {
      const decoded = decodeSearchCursor(cursor, effective, 'visible')
      if (!decoded.ok) throw new Error(`unexpected cursor ${decoded.reason}`)
      start = { page: decoded.page, offset: decoded.offset }
    }
    return await scanVisibleSearchBatch<AdSummary>({
      criteria: effective,
      start,
      limit,
      getPage: async (page) => {
        if (typeof pageSource === 'function') return pageSource(effective, page)
        return (
          pageSource[page] ?? {
            items: [],
            total: pageSource[1]?.total ?? 0,
            totalPages: Object.keys(pageSource).length,
          }
        )
      },
    })
  }

  const tool = createSearchAdsTool({
    locale: options.locale ?? 'en',
    navigate: (call) => {
      navCalls.push(call)
    },
    getTaxonomy: async () => taxonomy,
    getSearchPageData: async (state) => {
      requestCalls.push(state)
      if (options.firstData) {
        const data = await options.firstData(state)
        activeCriteriaKey = canonicalSearchCriteria(cleanSearchState(data.state))
        return data
      }
      const effective = cleanSearchState(state)
      const scanResult = await scan(effective, undefined, 8)
      activeCriteriaKey = canonicalSearchCriteria(effective)
      return {
        result: {
          timeline: scanResult.timeline,
          nextCursor: scanResult.nextCursor,
          total: scanResult.total,
          windowCapped: scanResult.windowCapped,
        },
        taxonomy,
        state: effective,
        filterSchema:
          effective.cat === 24 ? carsSchema() : { categoryId: effective.cat ?? 0, controls: [] },
        itemCursors: buildVisibleItemCursors(effective, scanResult),
      }
    },
    loadMoreSearchResults: async (input) => {
      loadMoreCalls.push({ state: input.state, cursor: input.cursor })
      const effective = cleanSearchState(input.state)
      const scanResult = await scan(effective, input.cursor, input.limit ?? 8)
      return {
        ok: true,
        result: {
          timeline: scanResult.timeline,
          nextCursor: scanResult.nextCursor,
          total: scanResult.total,
          windowCapped: scanResult.windowCapped,
        },
        ...(input.includeItemCursors
          ? { itemCursors: buildVisibleItemCursors(effective, scanResult) }
          : {}),
      }
    },
    getActiveSearchCriteriaKey: () => activeCriteriaKey,
    appendSearchBatch: async (criteriaKey, batch) => {
      if (options.appendResult === false) return false
      if (activeCriteriaKey !== criteriaKey) return false
      appendedBatches.push(batch)
      return true
    },
    getFilterSchema: options.getFilterSchema ?? (async () => carsSchema()),
  })
  const setActiveCriteriaKey = (key: string | null) => {
    activeCriteriaKey = key
  }
  return {
    tool,
    navCalls,
    requestCalls,
    loadMoreCalls,
    appendedBatches,
    setActiveCriteriaKey,
  }
}

function createFilterHarness(
  options: {
    locale?: Locale
    activeCategoryId?: number | null
    activeFilterSchema?: FilterSchema | null
    schema?: FilterSchema
    getFilterSchema?: (catId: number, ctx: ToolContext) => Promise<FilterSchema>
  } = {},
) {
  let fetchCalls = 0
  const tool = createGetFilterOptionsTool({
    locale: options.locale ?? 'en',
    taxonomy,
    activeCategoryId: options.activeCategoryId ?? null,
    activeFilterSchema: options.activeFilterSchema ?? null,
    getFilterSchema:
      options.getFilterSchema ??
      (async () => {
        fetchCalls += 1
        return options.schema ?? carsSchema()
      }),
  })
  return { tool, fetchCalls: () => fetchCalls }
}

// ---------------------------------------------------------------------------
// search_ads
// ---------------------------------------------------------------------------

describe('search_ads', () => {
  test('resolves bilingual names and filter labels, then navigates', async () => {
    const harness = createSearchHarness()
    const result = await harness.tool.execute(
      {
        query: 'Passat',
        category: 'cars',
        city: 'Скопје',
        price_min: 5000,
        price_max: 10000,
        sort: 'price_asc',
        filters: { f102: 'Diesel', f101: 'Volkswagen', f103: 'Passat' },
      },
      context(),
    )

    expectValidOutput('search_ads', result)
    expect(harness.requestCalls[0]).toEqual({
      q: 'Passat',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 10000,
      sort: 'price_asc',
      f101: '1',
      f102: '2',
      f103: '10',
    })
    expect(harness.navCalls.length).toBe(1)
    expect(harness.navCalls[0]).toEqual({
      to: '/$locale/search',
      params: { locale: 'en' },
      search: {
        q: 'Passat',
        cat: 24,
        city: 1,
        priceFrom: 5000,
        priceTo: 10000,
        sort: 'price_asc',
        f101: '1',
        f102: '2',
        f103: '10',
      },
    })
    expect(result.total_count).toBe(42)
    expect(result.returned_count).toBe(2)
    expect(result.items.length).toBe(2)
    expect(result.items[0]).toMatchObject({
      id: 482193,
      title: 'Volkswagen Passat 2.0 TDI',
      price: '€9,200',
      location: 'Скопје',
      category: 'Автомобили',
      specs: '2016 · 145,000 km · Diesel',
    })
    expect(result.applied).toEqual({
      sort: 'price_asc',
      query: 'Passat',
      category: 'Автомобили',
      city: 'Скопје',
      price_from: 5000,
      price_to: 10000,
      filters: ['Brand: Volkswagen', 'Fuel: Diesel', 'Model: Passat'],
    })
    expect(result.url).toContain('/en/search?')
    expect(result.url).toContain('q=Passat')
    expect(result.url).toContain('cat=24')
    expect(result.url).toContain('city=1')
    expect(result.url).toContain('priceFrom=5000')
    expect(result.url).toContain('priceTo=10000')
    expect(result.url).toContain('f102=2')
    expect(result.url).toContain('sort=price_asc')
    expect('page' in result).toBe(false)
    expect('page_size' in result).toBe(false)
    expect('total_pages' in result).toBe(false)
  })

  test('resolves bilingual filter labels, aliases and dependent controls', async () => {
    const harness = createSearchHarness()
    const result = await harness.tool.execute(
      {
        category: 'cars',
        filters: {
          Модел: 'Passat',
          Марка: 'Volkswagen',
          Гориво: 'Дизел',
          Година_min: '2016',
          Година_max: '2020',
        },
      },
      context(),
    )
    expectValidOutput('search_ads', result)
    expect(harness.requestCalls[0]).toEqual({
      cat: 24,
      f101: '1',
      f102: '2',
      f103: '10',
      f104_from: '2016',
      f104_to: '2020',
    })
    expect(result.applied.filters).toEqual([
      'Brand: Volkswagen',
      'Fuel: Diesel',
      'Model: Passat',
      'Year: 2016 – 2020',
    ])
  })

  test('accepts option values and numeric range bounds', async () => {
    const harness = createSearchHarness()
    const result = await harness.tool.execute(
      {
        query: 'bmw',
        category: 'cars',
        price_max: 10000,
        filters: { f102: '2', f104_from: '2016', f104_to: '2020' },
      },
      context(),
    )
    expectValidOutput('search_ads', result)
    expect(harness.requestCalls[0]).toEqual({
      q: 'bmw',
      cat: 24,
      priceTo: 10000,
      f102: '2',
      f104_from: '2016',
      f104_to: '2020',
    })
  })

  test('returns zero-result suggestions and valid schema', async () => {
    const harness = createSearchHarness({
      pages: { 1: pageOf([], 0, 0) },
    })
    const result = await harness.tool.execute(
      { query: 'Ferrari', city: 'Tetovo', price_max: 1000 },
      context(),
    )
    expectValidOutput('search_ads', result)
    expect(result.total_count).toBe(0)
    expect(result.items).toEqual([])
    expect(result.suggestions).toContain('Increase the maximum price')
    expect(result.suggestions).toContain('Remove the city filter')
    expect(result.applied).toEqual({
      sort: 'newest',
      query: 'Ferrari',
      city: 'Тетово',
      price_to: 1000,
    })
  })

  test('follows next_cursor across source pages, appends to the active stream, and does not navigate again', async () => {
    const pageOne = Array.from({ length: 10 }, (_, index) => makeAd(600001 + index))
    const pageTwo = Array.from({ length: 4 }, (_, index) => makeAd(600101 + index))
    const harness = createSearchHarness({
      pages: (_, page) => (page === 2 ? pageOf(pageTwo, 123, 2) : pageOf(pageOne, 123, 2)),
    })

    const first = await harness.tool.execute({ query: 'Passat', category: 'cars' }, context())
    expectValidOutput('search_ads', first)
    expect(first.total_count).toBe(123)
    expect(first.returned_count).toBe(8)
    expect(first.items.map((item) => item.id)).toEqual(pageOne.slice(0, 8).map((ad) => ad.id))
    expect(first.next_cursor?.startsWith('sw2.v.1.8.')).toBe(true)
    if (!first.next_cursor) throw new Error('Expected next_cursor')

    const second = await harness.tool.execute(
      { query: 'Passat', category: 'Cars', cursor: first.next_cursor },
      context(),
    )
    expectValidOutput('search_ads', second)
    expect(harness.loadMoreCalls).toHaveLength(1)
    expect(harness.appendedBatches).toHaveLength(1)
    expect(harness.navCalls).toHaveLength(1)
    expect(second.items.map((item) => item.id)).toEqual([
      ...pageOne.slice(8).map((ad) => ad.id),
      ...pageTwo.map((ad) => ad.id),
    ])
    expect(second.returned_count).toBe(6)
    expect(second.total_count).toBe(123)
    expect(second.next_cursor).toBeUndefined()
    expect('next_cursor' in second).toBe(false)
    const appendedAds = harness.appendedBatches[0]?.timeline.flatMap((entry) =>
      entry.kind === 'ad' ? [entry.ad.id] : [],
    )
    expect(appendedAds).toHaveLength(6)
    expect(appendedAds).not.toContain(undefined)
    expect(appendedAds).toEqual([
      ...pageOne.slice(8).map((ad) => ad.id),
      ...pageTwo.map((ad) => ad.id),
    ])
  })

  test('rejects changed or malformed cursors and inactive pages before fetching or appending', async () => {
    const ads = Array.from({ length: 10 }, (_, index) => makeAd(605001 + index))
    const harness = createSearchHarness({
      pages: { 1: pageOf(ads, 10, 1) },
    })
    const base = {
      query: 'Passat',
      category: 'cars',
      price_max: 10000,
      sort: 'price_asc' as const,
    }
    const first = await harness.tool.execute(base, context())
    if (!first.next_cursor) throw new Error('Expected next_cursor')
    const requestsBefore = harness.requestCalls.length
    const navBefore = harness.navCalls.length
    const variants = [
      { ...base, query: 'Golf', cursor: first.next_cursor },
      { ...base, price_max: 9000, cursor: first.next_cursor },
      { ...base, sort: 'newest' as const, cursor: first.next_cursor },
      { ...base, category: '157', cursor: first.next_cursor },
      { ...base, filters: { f102: 'Diesel' }, cursor: first.next_cursor },
      { ...base, cursor: 'garbage' },
    ]
    for (const input of variants) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- each invalid cursor probe shares the harness and must run sequentially
      await expectToolError(() => harness.tool.execute(input, context()), 'SEARCH_CURSOR_INVALID')
    }
    expect(harness.requestCalls.length).toBe(requestsBefore)
    expect(harness.navCalls.length).toBe(navBefore)
    expect(harness.loadMoreCalls).toHaveLength(0)
    expect(harness.appendedBatches).toHaveLength(0)

    harness.setActiveCriteriaKey('other-criteria')
    const inactive = await expectToolError(
      () => harness.tool.execute({ ...base, cursor: first.next_cursor }, context()),
      'SEARCH_CURSOR_INVALID',
      'no longer matches this cursor',
    )
    expect(inactive.message).not.toContain('page 1')
    expect(harness.loadMoreCalls).toHaveLength(0)
  })

  test('applies shared price bounds and de-duplication while keeping source totals', async () => {
    const mixed = [
      makeAd(610001, {
        price: { kind: 'fixed', amount: 8000, currency: 'EUR', previousAmount: null },
      }),
      makeAd(610002, {
        price: { kind: 'fixed', amount: 15000, currency: 'EUR', previousAmount: null },
      }),
      makeAd(610003, {
        price: { kind: 'fixed', amount: 400000, currency: 'MKD', previousAmount: null },
      }),
      makeAd(610004, {
        price: { kind: 'fixed', amount: 1_000_000, currency: 'MKD', previousAmount: null },
      }),
      makeAd(610005, {
        price: { kind: 'negotiable', amount: null, currency: 'EUR', previousAmount: null },
      }),
      makeAd(610001, {
        price: { kind: 'fixed', amount: 8000, currency: 'EUR', previousAmount: null },
      }),
      makeAd(610006, {
        price: { kind: 'fixed', amount: 5000, currency: 'EUR', previousAmount: null },
      }),
    ]
    const harness = createSearchHarness({
      pages: { 1: pageOf(mixed, 45, 1) },
    })
    const result = await harness.tool.execute(
      { query: 'Passat', price_min: 4999.6, price_max: 10000 },
      context(),
    )
    expectValidOutput('search_ads', result)
    expect(harness.requestCalls[0]?.priceFrom).toBe(5000)
    expect(harness.requestCalls[0]?.priceTo).toBe(10000)
    expect(result.items.map((item) => item.id)).toEqual([610001, 610003, 610006])
    expect(result.total_count).toBe(45)
    expect(result.returned_count).toBe(3)
  })

  test('redacts contact details, links, and phones before clipping search item text', async () => {
    const longEmail = `${'a'.repeat(70)}@example.com`
    const ad = makeAd(620001, {
      title: `Contact ${longEmail}`,
      cityName: 'Skopje +389 70 123 456',
      categoryId: 9999,
      categoryName: 'Cars www.example.com',
      specs: [longEmail, '+389 70 123 456'],
    })
    const harness = createSearchHarness({
      locale: 'mk',
      pages: { 1: pageOf([ad], 1, 1) },
    })
    const result = await harness.tool.execute({ query: 'Passat' }, context())
    expectValidOutput('search_ads', result)
    expect(result.items[0]).toMatchObject({
      id: 620001,
      title: 'Contact [contact removed]',
      location: 'Skopje [contact removed]',
      category: 'Cars [link removed]',
      specs: '[contact removed] · [contact removed]',
    })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('@example.com')
    expect(serialized).not.toContain('aaaaaaaaaa')
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('70 123')
    expect(serialized).not.toContain('www.example.com')
  })

  test('shrinks compact payloads but continues from the actual returned count without skipping', async () => {
    const longAds = Array.from({ length: 8 }, (_, index) =>
      makeAd(630001 + index, {
        title: `Volkswagen Passat ${index} ${'very long title '.repeat(12)}`,
        cityName: `Skopje ${'long location '.repeat(8)}`,
        categoryName: `Category ${'long '.repeat(10)}`,
        specs: ['2016', '145,000 km', 'Diesel', 'Automatic', 'extra spec'],
      }),
    )
    const query = 'passat '.repeat(10).trim()
    const harness = createSearchHarness({
      pages: { 1: pageOf(longAds, 8, 1) },
    })
    const collected: number[] = []
    let cursor: string | undefined
    for (let step = 0; step < 10; step += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- cursor continuation depends on the previous response
      const result = await harness.tool.execute(
        {
          query,
          category: 'cars',
          filters: { f101: 'Volkswagen', f102: 'Diesel', f103: 'Passat' },
          ...(cursor ? { cursor } : {}),
        },
        context(),
      )
      expectValidOutput('search_ads', result)
      expect(measureOutput(result)).toBeLessThanOrEqual(OUTPUT_BUDGET)
      expect(result.returned_count).toBe(result.items.length)
      expect(result.items.length).toBeGreaterThan(0)
      expect(result.total_count).toBe(8)
      if (step === 0) {
        expect(result.items.length).toBeLessThan(8)
      }
      collected.push(...result.items.map((item) => item.id))
      if (!result.next_cursor) break
      cursor = result.next_cursor
    }
    expect(collected).toEqual(longAds.map((ad) => ad.id))
    expect(harness.appendedBatches.length).toBeGreaterThan(0)
  })

  test('fits oversized result sets under the output budget', async () => {
    const longAds = Array.from({ length: 8 }, (_, index) =>
      makeAd(500000 + index, {
        title: `Volkswagen Passat ${index} ${'very long title '.repeat(12)}`,
        cityName: `Skopje ${'long location '.repeat(8)}`,
        categoryName: `Category ${'long '.repeat(10)}`,
        specs: ['2016', '145,000 km', 'Diesel', 'Automatic', 'extra spec'],
      }),
    )
    const harness = createSearchHarness({
      pages: { 1: pageOf(longAds, 400, 9) },
    })
    const result = await harness.tool.execute(
      {
        query: 'passat '.repeat(10).trim(),
        category: 'cars',
        filters: { f101: 'Volkswagen', f102: 'Diesel', f103: 'Passat' },
      },
      context(),
    )
    expectValidOutput('search_ads', result)
    expect(result.items.length).toBeLessThanOrEqual(8)
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.next_cursor).toBeTruthy()
  })

  test('throws actionable errors for invalid input, constraints, and filters', async () => {
    const harness = createSearchHarness()
    await expectToolError(
      () => harness.tool.execute({}, context()),
      'SEARCH_QUERY_EMPTY',
      'Provide at least one search criterion',
    )
    await expectToolError(
      () => harness.tool.execute({ category: 'xyz' }, context()),
      'CATEGORY_NOT_FOUND',
      "Category 'xyz' was not found",
    )
    await expectToolError(
      () => harness.tool.execute({ city: 'Atlantis' }, context()),
      'CITY_NOT_FOUND',
      "City 'Atlantis' was not found",
    )
    await expectToolError(
      () => harness.tool.execute({ price_max: 'cheap' }, context()),
      'INVALID_INPUT',
      'price_max',
    )
    await expectToolError(
      () => harness.tool.execute({ filters: { f102: '2' } }, context()),
      'CATEGORY_REQUIRED',
      'Filters require a listing category',
    )
    await expectToolError(
      () => harness.tool.execute({ category: 'cars', filters: { f999: '1' } }, context()),
      'FILTER_UNKNOWN',
      "Filter 'f999' is not available",
    )
    await expectToolError(
      () => harness.tool.execute({ category: 'cars', filters: { f102: 'Steam' } }, context()),
      'FILTER_UNKNOWN',
      'Petrol (1)',
    )
    await expectToolError(
      () =>
        harness.tool.execute(
          { category: 'cars', filters: { f101: 'Volkswagen', f103: 'X5' } },
          context(),
        ),
      'FILTER_UNKNOWN',
      'does not match',
    )
    await expectToolError(
      () => harness.tool.execute({ category: 'cars', filters: { f103: 'Passat' } }, context()),
      'FILTER_DEPENDS_ON_PARENT',
      "depends on 'Brand'",
    )
    await expectToolError(
      () => harness.tool.execute({ category: 'cars', filters: { f104_from: 'abc' } }, context()),
      'FILTER_UNKNOWN',
      'Invalid numeric value',
    )
    await expectToolError(
      () =>
        harness.tool.execute(
          { category: 'cars', filters: { f104_from: '2020', f104_to: '2016' } },
          context(),
        ),
      'FILTER_UNKNOWN',
      'greater than',
    )
    expect(harness.navCalls.length).toBe(0)
    expect(harness.requestCalls.length).toBe(0)
  })

  test('maps upstream, filter-schema, and append failures to actionable errors', async () => {
    const upstreamFailure = createSearchHarness({
      firstData: () => {
        throw new Error('boom')
      },
    })
    await expectToolError(
      () => upstreamFailure.tool.execute({ query: 'Passat' }, context()),
      'SEARCH_UNAVAILABLE',
      'temporarily unavailable',
    )
    const filterFailure = createSearchHarness({
      getFilterSchema: async () => {
        throw new Error('schema down')
      },
    })
    await expectToolError(
      () => filterFailure.tool.execute({ category: 'cars', filters: { f102: '2' } }, context()),
      'FILTERS_UNAVAILABLE',
      'temporarily unavailable',
    )

    const ads = Array.from({ length: 10 }, (_, index) => makeAd(609001 + index))
    const appendFailure = createSearchHarness({
      pages: { 1: pageOf(ads, 10, 1) },
      appendResult: false,
    })
    const first = await appendFailure.tool.execute({ query: 'Passat' }, context())
    if (!first.next_cursor) throw new Error('Expected next_cursor')
    await expectToolError(
      () => appendFailure.tool.execute({ query: 'Passat', cursor: first.next_cursor }, context()),
      'SEARCH_CURSOR_INVALID',
      'changed before the next batch could be appended',
    )
  })
})

// ---------------------------------------------------------------------------
// get_filter_options
// ---------------------------------------------------------------------------

describe('get_filter_options', () => {
  test('lists controls for a category and uses the active schema without refetching', async () => {
    const harness = createFilterHarness({
      activeCategoryId: 24,
      activeFilterSchema: carsSchema(),
      getFilterSchema: async () => {
        throw new Error('should not fetch')
      },
    })
    const result = await harness.tool.execute(
      { category: 'Cars', control: undefined, parent_value: undefined, option_query: undefined },
      context(),
    )
    expectValidOutput('get_filter_options', result)
    expect(result).toMatchObject({
      category: 'Автомобили',
      category_id: 24,
      total_controls: 4,
      truncated: false,
    })
    if (!('controls' in result)) throw new Error('Expected controls branch')
    expect(result.controls).toEqual([
      { key: 'f101', label: 'Brand', kind: 'select', options_count: 3 },
      { key: 'f102', label: 'Fuel', kind: 'select', options_count: 4 },
      {
        key: 'f103',
        label: 'Model',
        kind: 'select',
        options_count: 3,
        depends_on: 'f101',
      },
      {
        from_key: 'f104_from',
        to_key: 'f104_to',
        label: 'Year',
        kind: 'range',
        presets: ['2016+', '2019+'],
      },
    ])
    expect(harness.fetchCalls()).toBe(0)

    const activeOnly = await harness.tool.execute({}, context())
    expectValidOutput('get_filter_options', activeOnly)
    expect(activeOnly).toMatchObject({ category_id: 24, total_controls: 4 })
  })

  test('lists localized select options with pagination fields', async () => {
    const harness = createFilterHarness()
    const result = await harness.tool.execute({ category: 'cars', control: 'Fuel' }, context())
    expectValidOutput('get_filter_options', result)
    expect(result).toEqual({
      category_id: 24,
      control: {
        key: 'f102',
        label: 'Fuel',
        kind: 'select',
        options: [
          { value: '1', label: 'Petrol' },
          { value: '2', label: 'Diesel' },
          { value: '3', label: 'Hybrid' },
          { value: '4', label: 'Electric' },
        ],
      },
      page: 1,
      page_size: 8,
      total_count: 4,
      total_pages: 1,
    })
  })

  test('requires a parent value for dependent controls and filters options by it', async () => {
    const harness = createFilterHarness()
    await expectToolError(
      () => harness.tool.execute({ category: 'cars', control: 'Model' }, context()),
      'FILTER_DEPENDS_ON_PARENT',
      "The 'Model' filter depends on 'Brand'",
    )
    const volkswagen = await harness.tool.execute(
      { category: 'cars', control: 'Model', parent_value: 'Volkswagen' },
      context(),
    )
    expectValidOutput('get_filter_options', volkswagen)
    if (!('control' in volkswagen)) throw new Error('Expected control branch')
    expect(volkswagen.control.options).toEqual([
      { value: '10', label: 'Passat', parent_value: '1' },
      { value: '11', label: 'Golf', parent_value: '1' },
    ])
    expect(volkswagen.total_count).toBe(2)

    const bmw = await harness.tool.execute(
      { category: 'cars', control: 'f103', parent_value: '2' },
      context(),
    )
    expectValidOutput('get_filter_options', bmw)
    if (!('control' in bmw)) throw new Error('Expected control branch')
    expect(bmw.control.options).toEqual([{ value: '20', label: 'X5', parent_value: '2' }])

    await expectToolError(
      () =>
        harness.tool.execute(
          { category: 'cars', control: 'Model', parent_value: 'Tesla' },
          context(),
        ),
      'FILTER_UNKNOWN',
      'not a valid Brand option',
    )
    await expectToolError(
      () =>
        harness.tool.execute(
          { category: 'cars', control: 'Fuel', parent_value: 'Diesel' },
          context(),
        ),
      'INVALID_INPUT',
      'does not depend',
    )
  })

  test('matches option_query and paginates options with a fixed page size', async () => {
    const harness = createFilterHarness()
    const filtered = await harness.tool.execute(
      { category: 'cars', control: 'Fuel', option_query: 'die' },
      context(),
    )
    expectValidOutput('get_filter_options', filtered)
    if (!('control' in filtered)) throw new Error('Expected control branch')
    expect(filtered.control.options).toEqual([{ value: '2', label: 'Diesel' }])
    expect(filtered.total_count).toBe(1)
    expect(filtered.total_pages).toBe(1)

    const controls: FilterControl[] = [
      {
        kind: 'select',
        key: 'f200',
        propertyId: 200,
        label: 'Model',
        labelEn: 'Model',
        multiple: false,
        options: Array.from({ length: 20 }, (_, index) => ({
          value: String(index + 1),
          label: `Option ${index + 1}`,
        })),
        display: 'combobox',
        group: 'primary',
      },
    ]
    const paged = createFilterHarness({
      activeCategoryId: 24,
      activeFilterSchema: { categoryId: 24, controls },
    })
    const page2 = await paged.tool.execute({ control: 'f200', page: 2 }, context())
    expectValidOutput('get_filter_options', page2)
    if (!('control' in page2)) throw new Error('Expected control branch')
    expect(page2.page).toBe(2)
    expect(page2.page_size).toBe(8)
    expect(page2.total_count).toBe(20)
    expect(page2.total_pages).toBe(3)
    expect(page2.control.options?.map((option) => option.value)).toEqual([
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
    ])
    await expectToolError(
      () => paged.tool.execute({ control: 'f200', page: 4 }, context()),
      'FILTER_PAGE_OUT_OF_RANGE',
      'Page 4 is beyond the 3 available option page(s).',
    )
  })

  test('handles zero option pages without reporting an out-of-range page 1', async () => {
    const emptyControls: FilterControl[] = [
      {
        kind: 'select',
        key: 'f201',
        propertyId: 201,
        label: 'Empty',
        labelEn: 'Empty',
        multiple: false,
        options: [],
        display: 'combobox',
        group: 'primary',
      },
    ]
    const empty = createFilterHarness({
      activeCategoryId: 24,
      activeFilterSchema: { categoryId: 24, controls: emptyControls },
    })
    const page1 = await empty.tool.execute({ control: 'f201', page: 1 }, context())
    expectValidOutput('get_filter_options', page1)
    if (!('control' in page1)) throw new Error('Expected control branch')
    expect(page1.control.options).toEqual([])
    expect(page1.total_count).toBe(0)
    expect(page1.total_pages).toBe(0)
    await expectToolError(
      () => empty.tool.execute({ control: 'f201', page: 2 }, context()),
      'FILTER_PAGE_OUT_OF_RANGE',
      'Page 2 is beyond the 0 available option page(s).',
    )
  })

  test('returns range control details without options and shrinks long option labels', async () => {
    const harness = createFilterHarness()
    const range = await harness.tool.execute({ category: 'cars', control: 'Year' }, context())
    expectValidOutput('get_filter_options', range)
    expect(range).toEqual({
      category_id: 24,
      control: {
        from_key: 'f104_from',
        to_key: 'f104_to',
        label: 'Year',
        kind: 'range',
        presets: ['2016+', '2019+'],
      },
      page: 1,
      page_size: 8,
      total_count: 0,
      total_pages: 0,
    })

    const longControls: FilterControl[] = [
      {
        kind: 'select',
        key: 'f300',
        propertyId: 300,
        label: 'Long options',
        multiple: false,
        options: Array.from({ length: 8 }, (_, index) => ({
          value: String(index + 1),
          label: `Very long option label ${index + 1} ${'x'.repeat(180)}`,
        })),
        display: 'combobox',
        group: 'primary',
      },
    ]
    const longHarness = createFilterHarness({
      activeCategoryId: 24,
      activeFilterSchema: { categoryId: 24, controls: longControls },
    })
    const longResult = await longHarness.tool.execute({ control: 'f300' }, context())
    expectValidOutput('get_filter_options', longResult)
    if (!('control' in longResult)) throw new Error('Expected control branch')
    expect(longResult.control.options?.length).toBe(8)
    for (const option of longResult.control.options ?? []) {
      expect(option.label.length).toBeLessThanOrEqual(70)
    }
  })

  test('reports missing category, unknown category/control, and schema failures', async () => {
    const noActive = createFilterHarness({ activeCategoryId: null })
    await expectToolError(
      () => noActive.tool.execute({}, context()),
      'CATEGORY_REQUIRED',
      'Choose a listing category first',
    )
    await expectToolError(
      () => noActive.tool.execute({ category: 'xyz' }, context()),
      'CATEGORY_NOT_FOUND',
      "Category 'xyz' was not found",
    )
    await expectToolError(
      () => noActive.tool.execute({ category: 'cars', control: 'Wheels' }, context()),
      'FILTER_UNKNOWN',
      "Filter 'Wheels' is not available",
    )
    const failing = createFilterHarness({
      activeCategoryId: 157,
      activeFilterSchema: { categoryId: 157, controls: [] },
      getFilterSchema: async () => {
        throw new Error('upstream down')
      },
    })
    const error = await expectToolError(
      () => failing.tool.execute({ category: 'cars' }, context()),
      'FILTERS_UNAVAILABLE',
      'temporarily unavailable',
    )
    expect(error.retryable).toBe(true)
  })

  test('caps the controls list and reports truncation', async () => {
    const controls: FilterControl[] = Array.from({ length: 20 }, (_, index) => ({
      kind: 'select',
      key: `f${400 + index}`,
      propertyId: 400 + index,
      label: `Control ${index + 1}`,
      multiple: false,
      options: [{ value: '1', label: 'One' }],
      display: 'chips',
      group: 'more',
    }))
    const harness = createFilterHarness({
      activeCategoryId: 24,
      activeFilterSchema: { categoryId: 24, controls },
    })
    const result = await harness.tool.execute({}, context())
    expectValidOutput('get_filter_options', result)
    if (!('controls' in result)) throw new Error('Expected controls branch')
    expect(result.total_controls).toBe(20)
    expect(result.truncated).toBe(true)
    expect(result.controls.length).toBeLessThanOrEqual(12)
    expect(result.controls[0]?.key).toBe('f400')
  })
})

// ---------------------------------------------------------------------------
// open_ad
// ---------------------------------------------------------------------------

describe('open_ad', () => {
  test('verifies the listing exists and navigates to the ad page', async () => {
    const navCalls: { to: string; params: { locale: string; adId: string } }[] = []
    let lookups = 0
    const tool = createOpenAdTool({
      locale: 'en',
      navigate: (call) => {
        navCalls.push({ to: call.to, params: call.params })
      },
      getAdPageData: async () => {
        lookups += 1
        return { ad: makeAdDetail(482193) }
      },
    })
    const result = await tool.execute({ ad_id: 482193 }, context())
    expect(result).toEqual({ status: 'opened', ad_id: 482193, url: '/en/ad/482193' })
    expect(lookups).toBe(1)
    expect(navCalls).toEqual([
      { to: '/$locale/ad/$adId', params: { locale: 'en', adId: '482193' } },
    ])
  })

  test('throws AD_NOT_FOUND for missing listings and does not navigate', async () => {
    const navCalls: unknown[] = []
    const tool = createOpenAdTool({
      locale: 'en',
      navigate: (call) => {
        navCalls.push(call)
      },
      getAdPageData: async () => ({ ad: null }),
    })
    await expectToolError(
      () => tool.execute({ ad_id: 999 }, context()),
      'AD_NOT_FOUND',
      'Listing 999 was not found',
    )
    await expectToolError(
      () => tool.execute({ ad_id: 0 }, context()),
      'AD_NOT_FOUND',
      'Listing 0 was not found',
    )
    expect(navCalls.length).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// toggle_saved_ad
// ---------------------------------------------------------------------------

describe('toggle_saved_ad', () => {
  test('toggles from a stored summary, flushes writes, and reports saved/removed', async () => {
    const ad = makeAd(101)
    const snapshot = makeSnapshot({
      savedAds: {
        '101': { ad, note: '', collectionIds: [], savedAt: '2026-12-01T10:00:00Z' },
      },
    })
    let saved = true
    let toggledId = 0
    let flushes = 0
    const tool = createToggleSavedAdTool({
      locale: 'en',
      getSnapshot: () => snapshot,
      toggleSavedAd: (target) => {
        toggledId = target.id
        saved = !saved
        return saved
      },
      flushWrites: async () => {
        flushes += 1
      },
      getAdPageData: async () => {
        throw new Error('should not fetch')
      },
      toSummary: summaryFromDetail,
    })
    const removed = await tool.execute({ ad_id: 101 }, context())
    expect(removed).toEqual({ status: 'removed', ad_id: 101, saved: false })
    const added = await tool.execute({ ad_id: 101 }, context())
    expect(added).toEqual({ status: 'saved', ad_id: 101, saved: true })
    expect(toggledId).toBe(101)
    expect(flushes).toBe(2)
  })

  test('fetches the detail when the summary is not stored', async () => {
    const toggledAds: AdSummary[] = []
    let lookups = 0
    const tool = createToggleSavedAdTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot(),
      toggleSavedAd: (ad) => {
        toggledAds.push(ad)
        return true
      },
      flushWrites: async () => {},
      getAdPageData: async (id) => {
        lookups += 1
        return { ad: makeAdDetail(id, { title: 'Fetched Passat' }) }
      },
      toSummary: summaryFromDetail,
    })
    const result = await tool.execute({ ad_id: 555 }, context())
    expect(result).toEqual({ status: 'saved', ad_id: 555, saved: true })
    expect(lookups).toBe(1)
    expect(toggledAds[0]?.id).toBe(555)
    expect(toggledAds[0]?.title).toBe('Fetched Passat')
  })

  test('throws AD_NOT_FOUND for missing ads and SAVED_STORE_UNAVAILABLE on store errors', async () => {
    const missing = createToggleSavedAdTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot(),
      toggleSavedAd: () => true,
      flushWrites: async () => {},
      getAdPageData: async () => ({ ad: null }),
      toSummary: summaryFromDetail,
    })
    await expectToolError(
      () => missing.execute({ ad_id: 999 }, context()),
      'AD_NOT_FOUND',
      'Listing 999 was not found',
    )

    const failing = createToggleSavedAdTool({
      locale: 'en',
      getSnapshot: () =>
        makeSnapshot({
          savedAds: {
            '101': {
              ad: makeAd(101),
              note: '',
              collectionIds: [],
              savedAt: '2026-12-01T10:00:00Z',
            },
          },
        }),
      toggleSavedAd: () => {
        throw new Error('storage full')
      },
      flushWrites: async () => {},
      getAdPageData: async () => ({ ad: null }),
      toSummary: summaryFromDetail,
    })
    const error = await expectToolError(
      () => failing.execute({ ad_id: 101 }, context()),
      'SAVED_STORE_UNAVAILABLE',
      'Could not update saved listings',
    )
    expect(error.retryable).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// compare_ads
// ---------------------------------------------------------------------------

function createCompareHarness(
  options: {
    snapshot?: LocalSnapshot
    lookup?: AdLookup
    toggleOverride?: (ad: AdSummary) => { added: boolean; full: boolean }
  } = {},
) {
  const navCalls: { to: string; params: { locale: string }; search: { ids: string } }[] = []
  let compareIds: number[] = []
  let clearCalls = 0
  let flushes = 0
  const tool = createCompareAdsTool({
    locale: 'en',
    navigate: (call) => {
      navCalls.push({ to: call.to, params: call.params, search: call.search })
    },
    getSnapshot: () => options.snapshot ?? makeSnapshot(),
    getAdPageData:
      options.lookup ?? (async (id) => ({ ad: id === 202 ? makeAdDetail(202) : null })),
    toSummary: summaryFromDetail,
    clearCompare: () => {
      clearCalls += 1
      compareIds = []
    },
    toggleCompare:
      options.toggleOverride ??
      ((ad) => {
        if (compareIds.includes(ad.id)) {
          compareIds = compareIds.filter((id) => id !== ad.id)
          return { added: false, full: false }
        }
        if (compareIds.length >= 4) return { added: false, full: true }
        compareIds = [...compareIds, ad.id]
        return { added: true, full: false }
      }),
    flushWrites: async () => {
      flushes += 1
    },
  })
  return {
    tool,
    navCalls,
    compareIds: () => compareIds,
    clearCalls: () => clearCalls,
    flushes: () => flushes,
  }
}

describe('compare_ads', () => {
  test('resolves stored and fetched ads, replaces the list in order, and opens compare', async () => {
    const snapshot = makeSnapshot({
      savedAds: {
        '101': {
          ad: makeAd(101),
          note: '',
          collectionIds: [],
          savedAt: '2026-12-01T10:00:00Z',
        },
      },
    })
    const harness = createCompareHarness({ snapshot })
    const result = await harness.tool.execute({ ad_ids: [101, 202] }, context())
    expect(result).toEqual({
      status: 'opened',
      ad_ids: [101, 202],
      url: '/en/compare?ids=101,202',
    })
    expect(harness.compareIds()).toEqual([101, 202])
    expect(harness.clearCalls()).toBe(1)
    expect(harness.flushes()).toBe(1)
    expect(harness.navCalls).toEqual([
      {
        to: '/$locale/compare',
        params: { locale: 'en' },
        search: { ids: '101,202' },
      },
    ])
    expect(measureOutput(result)).toBeLessThanOrEqual(OUTPUT_BUDGET)
  })

  test('dedupes ids preserving order', async () => {
    const harness = createCompareHarness({
      lookup: async (id) => ({ ad: makeAdDetail(id) }),
    })
    const result = await harness.tool.execute({ ad_ids: [202, 202, 101, 201] }, context())
    expect(result).toEqual({
      status: 'opened',
      ad_ids: [202, 101, 201],
      url: '/en/compare?ids=202,101,201',
    })
    expect(harness.compareIds()).toEqual([202, 101, 201])
  })

  test('throws documented errors for empty, oversized, and unknown id lists', async () => {
    const harness = createCompareHarness()
    await expectToolError(
      () => harness.tool.execute({ ad_ids: [] }, context()),
      'COMPARE_EMPTY',
      'Choose at least one listing to compare',
    )
    await expectToolError(
      () => harness.tool.execute({ ad_ids: [1, 2, 3, 4, 5] }, context()),
      'COMPARE_LIMIT',
      'at most 4 listings',
    )
    await expectToolError(
      () => harness.tool.execute({ ad_ids: [202, 999] }, context()),
      'COMPARE_UNKNOWN_AD',
      'Listing 999 was not found',
    )
    expect(harness.navCalls.length).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// get_current_ad
// ---------------------------------------------------------------------------

describe('get_current_ad', () => {
  test('returns the open listing with live saved/compare flags and no contact fields', async () => {
    const ad = makeAdDetail(482193)
    const snapshot = makeSnapshot({
      savedAds: {
        '482193': { ad: makeAd(482193), note: '', collectionIds: [], savedAt: 'x' },
      },
      compare: [{ id: 482193, ad: makeAd(482193), addedAt: 'x' }],
    })
    const tool = createGetCurrentAdTool({
      locale: 'mk',
      ad,
      getSnapshot: () => snapshot,
    })
    const result = await tool.execute({}, context())
    expectValidOutput('get_current_ad', result)
    expect(result).toEqual({
      id: 482193,
      title: 'Volkswagen Passat 2.0 TDI',
      url: '/mk/ad/482193',
      price: '9.200 €',
      location: 'Skopje, Aerodrom',
      category: 'Cars',
      posted_at: '2026-12-10T09:30:00Z',
      specs: [
        { label: 'Year', value: '2016' },
        { label: 'Mileage', value: '145,000 km' },
        { label: 'Fuel', value: 'Diesel' },
        { label: 'Transmission', value: 'Automatic' },
      ],
      description:
        'Well maintained Passat, serviced regularly, new timing belt and tyres. Registered until next year.',
      seller_name: 'Marko Petrović',
      contact_available: true,
      saved: true,
      in_compare: true,
    })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('marko.example@example.mk')
  })

  test('redacts contact details and links from text fields before clipping', async () => {
    const longEmail = `${'a'.repeat(70)}@example.com`
    const tool = createGetCurrentAdTool({
      locale: 'en',
      ad: makeAdDetail(482193, {
        title: `Email ${longEmail}`,
        description:
          'Call +389 70 123 456 or email marko.example@example.mk. Details at https://example.com/car',
        specs: [
          { propertyId: 1, label: 'Contact mail', value: 'marko.example@example.mk' },
          { propertyId: 2, label: 'Phone', value: '070 123 456' },
        ],
        locationText: 'Skopje 078 301 972',
        categoryText: 'Cars www.example.com',
        seller: makeSeller({ name: 'Marko marko.example@example.mk' }),
      }),
      getSnapshot: () => makeSnapshot(),
    })
    const result = await tool.execute({}, context())
    expectValidOutput('get_current_ad', result)
    expect(result.title).toBe('Email [contact removed]')
    expect(result.description).toContain('[contact removed]')
    expect(result.description).toContain('[link removed]')
    expect(result.specs).toEqual([
      { label: 'Contact mail', value: '[contact removed]' },
      { label: 'Phone', value: '[contact removed]' },
    ])
    expect(result.location).toBe('Skopje [contact removed]')
    expect(result.category).toBe('Cars [link removed]')
    expect(result.seller_name).toBe('Marko [contact removed]')
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('@example.com')
    expect(serialized).not.toContain('marko.example')
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('070 123 456')
    expect(serialized).not.toContain('078 301 972')
    expect(serialized).not.toContain('www.example.com')
  })

  test('refuses to report unhydrated local saved/compare flags', async () => {
    const tool = createGetCurrentAdTool({
      locale: 'en',
      ad: makeAdDetail(482193),
      getSnapshot: () => makeSnapshot({ hydrated: false }),
    })
    const error = await expectToolError(
      () => tool.execute({}, context()),
      'SAVED_STORE_UNAVAILABLE',
      'Try again',
    )
    expect(error.retryable).toBe(true)
  })

  test('handles missing seller, specs, and description gracefully', async () => {
    const tool = createGetCurrentAdTool({
      locale: 'en',
      ad: makeAdDetail(7, {
        description: '',
        specs: [],
        seller: null,
        locationText: null,
        categoryText: null,
        publishedAt: null,
      }),
      getSnapshot: () => makeSnapshot(),
    })
    const result = await tool.execute({}, context())
    expectValidOutput('get_current_ad', result)
    expect(result.specs).toEqual([])
    expect(result.description).toBe('')
    expect(result.seller_name).toBeNull()
    expect(result.contact_available).toBe(false)
    expect(result.posted_at).toBeNull()
    expect(result.saved).toBe(false)
    expect(result.in_compare).toBe(false)
  })

  test('trims large specs and descriptions to stay under the output budget', async () => {
    const bigAd = makeAdDetail(482193, {
      title: `Volkswagen Passat ${'long title '.repeat(15)}`,
      description: 'word '.repeat(1500),
      locationText: `Skopje ${'location '.repeat(20)}`,
      categoryText: `Cars ${'category '.repeat(10)}`,
      specs: Array.from({ length: 20 }, (_, index) => ({
        propertyId: index,
        label: `Specification number ${index} ${'label '.repeat(4)}`,
        value: `Value ${index} ${'value '.repeat(6)}`,
      })),
    })
    const tool = createGetCurrentAdTool({
      locale: 'en',
      ad: bigAd,
      getSnapshot: () => makeSnapshot(),
    })
    const result = await tool.execute({}, context())
    expectValidOutput('get_current_ad', result)
    expect(result.specs.length).toBeLessThanOrEqual(8)
    expect(result.description.length).toBeLessThanOrEqual(361)
    expect(JSON.stringify(result)).not.toContain('+389')
  })
})

// ---------------------------------------------------------------------------
// reveal_seller_contact
// ---------------------------------------------------------------------------

describe('reveal_seller_contact', () => {
  test('reveals contact in the page UI and returns only status, never phone or email', async () => {
    let reveals = 0
    const tool = createRevealSellerContactTool({
      ad: makeAdDetail(482193),
      revealContact: () => {
        reveals += 1
      },
    })
    const result = await tool.execute({}, context())
    expect(reveals).toBe(1)
    expect(result).toEqual({ status: 'revealed' })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('marko.example@example.mk')
    expect(measureOutput(result)).toBeLessThanOrEqual(OUTPUT_BUDGET)
  })

  test('reveals when only one contact type is present without returning the value', async () => {
    let reveals = 0
    const tool = createRevealSellerContactTool({
      ad: makeAdDetail(9, { seller: makeSeller({ phone: null }) }),
      revealContact: () => {
        reveals += 1
      },
    })
    const result = await tool.execute({}, context())
    expect(reveals).toBe(1)
    expect(result).toEqual({ status: 'revealed' })
    expect(JSON.stringify(result)).not.toContain('marko.example@example.mk')
  })

  test('throws CONTACT_UNAVAILABLE and skips the reveal callback when no contact exists', async () => {
    let reveals = 0
    const noSeller = createRevealSellerContactTool({
      ad: makeAdDetail(10, { seller: null }),
      revealContact: () => {
        reveals += 1
      },
    })
    await expectToolError(
      () => noSeller.execute({}, context()),
      'CONTACT_UNAVAILABLE',
      'no phone number or email to reveal',
    )
    const noFields = createRevealSellerContactTool({
      ad: makeAdDetail(11, { seller: makeSeller({ phone: null, email: null }) }),
      revealContact: () => {
        reveals += 1
      },
    })
    await expectToolError(() => noFields.execute({}, context()), 'CONTACT_UNAVAILABLE')
    expect(reveals).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// list_saved_ads
// ---------------------------------------------------------------------------

function makeSavedSnapshot() {
  const collections: Record<string, Collection> = {
    c1: { id: 'c1', name: 'Cars', createdAt: '2026-01-01T00:00:00Z' },
    c2: { id: 'c2', name: 'Favorites', createdAt: '2026-01-02T00:00:00Z' },
  }
  const savedAds: Record<string, SavedAd> = {}
  for (let index = 1; index <= 10; index += 1) {
    const id = 1000 + index
    const day = String(11 - index).padStart(2, '0')
    const ad = makeAd(id, {
      title: `Saved listing ${index}`,
      cityName: index % 2 === 0 ? 'Битола' : 'Скопје',
      price: { kind: 'fixed', amount: 1000 * index, currency: 'EUR', previousAmount: null },
    })
    savedAds[String(id)] = {
      ad,
      note: index === 1 ? 'Check service book' : index === 2 ? 'x'.repeat(400) : '',
      collectionIds: index <= 3 ? ['c1'] : index === 4 ? ['c1', 'c2'] : [],
      savedAt: `2026-12-${day}T10:00:00Z`,
    }
  }
  return makeSnapshot({ savedAds, collections })
}

describe('list_saved_ads', () => {
  test('lists saved ads sorted newest-first with notes, collections, and pagination', async () => {
    const tool = createListSavedAdsTool({ locale: 'en', getSnapshot: makeSavedSnapshot })
    const page1 = await tool.execute({ page: 1 }, context())
    expectValidOutput('list_saved_ads', page1)
    expect(page1.total_count).toBe(10)
    expect(page1.page).toBe(1)
    expect(page1.page_size).toBe(8)
    expect(page1.total_pages).toBe(2)
    expect(page1.url).toBe('/en/saved')
    expect(page1.items.map((item) => item.id)).toEqual([
      1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008,
    ])
    expect(page1.items[0]).toEqual({
      id: 1001,
      title: 'Saved listing 1',
      price: '€1,000',
      location: 'Скопје',
      note: 'Check service book',
      collections: ['Cars'],
    })
    expect(page1.items[1]?.note?.length).toBeLessThanOrEqual(80)
    expect('note' in (page1.items[2] ?? {})).toBe(false)
    expect('collections' in (page1.items[4] ?? {})).toBe(false)

    const page2 = await tool.execute({ page: 2 }, context())
    expectValidOutput('list_saved_ads', page2)
    expect(page2.items.map((item) => item.id)).toEqual([1009, 1010])
  })

  test('redacts contact details from saved listing projections before clipping', async () => {
    const longEmail = `${'a'.repeat(45)}@example.com`
    const savedAds: Record<string, SavedAd> = {
      '1': {
        ad: makeAd(1, {
          title: `Seller ${longEmail}`,
          cityName: 'Skopje +389 70 123 456',
        }),
        note: 'Call 070 123 456 or email marko.example@example.mk',
        collectionIds: ['c1'],
        savedAt: '2026-12-01T10:00:00Z',
      },
    }
    const collections: Record<string, Collection> = {
      c1: {
        id: 'c1',
        name: 'Cars www.example.com',
        createdAt: '2026-01-01T00:00:00Z',
      },
    }
    const tool = createListSavedAdsTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot({ savedAds, collections }),
    })
    const result = await tool.execute({}, context())
    expectValidOutput('list_saved_ads', result)
    const item = result.items[0]
    expect(item?.title).toBe('Seller [contact removed]')
    expect(item?.location).toBe('Skopje [contact removed]')
    expect(item?.note).toBe('Call [contact removed] or email [contact removed]')
    expect(item?.collections).toEqual(['Cars [link removed]'])
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain('@example.com')
    expect(serialized).not.toContain('marko.example')
    expect(serialized).not.toContain('+389')
    expect(serialized).not.toContain('070 123 456')
    expect(serialized).not.toContain('www.example.com')
  })

  test('filters by named collection case-insensitively and errors for missing collections', async () => {
    const tool = createListSavedAdsTool({ locale: 'en', getSnapshot: makeSavedSnapshot })
    const cars = await tool.execute({ collection: 'cars' }, context())
    expectValidOutput('list_saved_ads', cars)
    expect(cars.total_count).toBe(4)
    expect(cars.total_pages).toBe(1)
    expect(cars.items.map((item) => item.id)).toEqual([1001, 1002, 1003, 1004])
    expect(cars.items[3]?.collections).toEqual(['Cars', 'Favorites'])

    const favorites = await tool.execute({ collection: 'FAVORITES' }, context())
    expect(favorites.total_count).toBe(1)
    expect(favorites.items[0]?.id).toBe(1004)

    await expectToolError(
      () => tool.execute({ collection: 'Missing' }, context()),
      'COLLECTION_NOT_FOUND',
      "No saved collection named 'Missing'",
    )
  })

  test('handles empty snapshots, page bounds, hydration gating, and store budget', async () => {
    const empty = createListSavedAdsTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot(),
    })
    const emptyResult = await empty.execute({}, context())
    expectValidOutput('list_saved_ads', emptyResult)
    expect(emptyResult).toEqual({
      total_count: 0,
      page: 1,
      page_size: 8,
      total_pages: 0,
      items: [],
      url: '/en/saved',
    })

    const populated = createListSavedAdsTool({ locale: 'en', getSnapshot: makeSavedSnapshot })
    await expectToolError(
      () => populated.execute({ page: 9 }, context()),
      'SAVED_PAGE_OUT_OF_RANGE',
      'Page 9 is beyond the 2 available saved page(s)',
    )

    const notHydrated = createListSavedAdsTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot({ hydrated: false }),
    })
    const hydrationError = await expectToolError(
      () => notHydrated.execute({}, context()),
      'SAVED_STORE_UNAVAILABLE',
    )
    expect(hydrationError.retryable).toBe(true)

    const bigCollections: Record<string, Collection> = {}
    const bigSavedAds: Record<string, SavedAd> = {}
    for (let index = 0; index < 8; index += 1) {
      const id = 5000 + index
      const longName = `Collection ${index} ${'long name '.repeat(8)}`
      bigCollections[`big-${index}`] = {
        id: `big-${index}`,
        name: longName,
        createdAt: '2026-01-01T00:00:00Z',
      }
      bigSavedAds[String(id)] = {
        ad: makeAd(id, {
          title: `Saved ${'very long title '.repeat(10)}`,
          cityName: `Skopje ${'location '.repeat(10)}`,
        }),
        note: `Note ${'word '.repeat(250)}`,
        collectionIds: [`big-${index}`, `big-${(index + 1) % 8}`, `big-${(index + 2) % 8}`],
        savedAt: `2026-12-${String(20 - index).padStart(2, '0')}T10:00:00Z`,
      }
    }
    const big = createListSavedAdsTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot({ savedAds: bigSavedAds, collections: bigCollections }),
    })
    const bigResult = await big.execute({}, context())
    expectValidOutput('list_saved_ads', bigResult)
    expect(bigResult.items.length).toBe(8)
    expect(bigResult.page_size).toBe(8)
  })
})

// ---------------------------------------------------------------------------
// run_saved_search
// ---------------------------------------------------------------------------

function makeSavedSearchSnapshot(): LocalSnapshot {
  const savedSearches: Record<string, SavedSearch> = {
    s1: {
      id: 's1',
      label: 'BMW under 10k',
      search: { q: 'bmw', priceTo: 10000 },
      createdAt: '2026-12-01T10:00:00Z',
    },
    s2: {
      id: 's2',
      label: 'Apartments in Skopje',
      search: { cat: 159, city: 1 },
      createdAt: '2026-12-02T10:00:00Z',
    },
    s3: {
      id: 's3',
      label: 'BMW X5 diesel',
      search: { q: 'bmw x5' },
      createdAt: '2026-12-03T10:00:00Z',
    },
  }
  return makeSnapshot({ savedSearches })
}

function createSavedSearchHarness(getSnapshot: () => LocalSnapshot) {
  const navCalls: { search: SearchUrlState; params: { locale: Locale } }[] = []
  let navigated = false
  const navigate: SearchNavigate = async (call) => {
    await Promise.resolve()
    navigated = true
    navCalls.push({ search: call.search, params: call.params })
  }
  const tool = createRunSavedSearchTool({
    locale: 'en',
    getSnapshot,
    navigate,
  })
  return { tool, navCalls, wasNavigated: () => navigated }
}

describe('run_saved_search', () => {
  test('resolves exact id, exact folded label, and unambiguous partial labels', async () => {
    const harness = createSavedSearchHarness(makeSavedSearchSnapshot)
    const byId = await harness.tool.execute({ saved_search: 's1' }, context())
    expect(byId).toEqual({
      status: 'opened',
      url: `/en/search${buildSearchQueryString({ q: 'bmw', priceTo: 10000 })}`,
    })
    expect(harness.navCalls[0]).toEqual({
      search: { q: 'bmw', priceTo: 10000 },
      params: { locale: 'en' },
    })
    expect(harness.wasNavigated()).toBe(true)
    expect(measureOutput(byId)).toBeLessThanOrEqual(OUTPUT_BUDGET)

    const byLabel = await harness.tool.execute({ saved_search: '  bmw UNDER 10k ' }, context())
    expect(byLabel.url).toBe('/en/search?q=bmw&priceTo=10000')

    const byPartial = await harness.tool.execute({ saved_search: 'apartments' }, context())
    expect(byPartial.url).toBe('/en/search?cat=159&city=1')
    expect(harness.navCalls[2]?.search).toEqual({ cat: 159, city: 1 })
  })

  test('throws actionable errors for ambiguous, missing, and unhydrated state', async () => {
    const harness = createSavedSearchHarness(makeSavedSearchSnapshot)
    await expectToolError(
      () => harness.tool.execute({ saved_search: 'bmw' }, context()),
      'SAVED_SEARCH_AMBIGUOUS',
      "Multiple saved searches match 'bmw'",
    )
    const missing = await expectToolError(
      () => harness.tool.execute({ saved_search: 'tractor' }, context()),
      'SAVED_SEARCH_NOT_FOUND',
      "No saved search matches 'tractor'",
    )
    expect(missing.message).toContain('BMW under 10k')
    expect(harness.navCalls.length).toBe(0)

    const emptyHarness = createSavedSearchHarness(() => makeSnapshot())
    const emptyError = await expectToolError(
      () => emptyHarness.tool.execute({ saved_search: 'anything' }, context()),
      'SAVED_SEARCH_NOT_FOUND',
    )
    expect(emptyError.message).toContain('There are no saved searches yet')

    const unhydrated = createSavedSearchHarness(() =>
      makeSnapshot({ savedSearches: {}, hydrated: false }),
    )
    const hydrationError = await expectToolError(
      () => unhydrated.tool.execute({ saved_search: 's1' }, context()),
      'SAVED_STORE_UNAVAILABLE',
    )
    expect(hydrationError.retryable).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Tool definitions, annotations, schemas, and hook registration
// ---------------------------------------------------------------------------

function noNavigate(): void {}

function createAllTools() {
  return [
    createSearchAdsTool({
      locale: 'en',
      navigate: noNavigate,
      getTaxonomy: async () => taxonomy,
      getSearchPageData: async () => ({
        result: { timeline: [], nextCursor: null, total: 0, windowCapped: false },
        taxonomy,
        state: {},
        filterSchema: { categoryId: 0, controls: [] },
        itemCursors: [],
      }),
      loadMoreSearchResults: async () => ({
        ok: false,
        code: 'SEARCH_CURSOR_INVALID',
        reason: 'malformed',
        message: 'No active search page.',
      }),
      getActiveSearchCriteriaKey: () => null,
      appendSearchBatch: async () => false,
      getFilterSchema: async () => carsSchema(),
    }),
    createOpenAdTool({ locale: 'en', navigate: noNavigate }),
    createToggleSavedAdTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot(),
      toggleSavedAd: () => true,
      flushWrites: async () => {},
      getAdPageData: async () => ({ ad: null }),
      toSummary: summaryFromDetail,
    }),
    createCompareAdsTool({
      locale: 'en',
      navigate: noNavigate,
      getSnapshot: () => makeSnapshot(),
      getAdPageData: async () => ({ ad: null }),
      toSummary: summaryFromDetail,
      clearCompare: () => {},
      toggleCompare: () => ({ added: true, full: false }),
      flushWrites: async () => {},
    }),
    createGetFilterOptionsTool({
      locale: 'en',
      taxonomy,
      activeCategoryId: 24,
      activeFilterSchema: carsSchema(),
      getFilterSchema: async () => carsSchema(),
    }),
    createGetCurrentAdTool({
      locale: 'en',
      ad: makeAdDetail(482193),
      getSnapshot: () => makeSnapshot(),
    }),
    createRevealSellerContactTool({
      ad: makeAdDetail(482193),
      revealContact: () => {},
    }),
    createListSavedAdsTool({ locale: 'en', getSnapshot: () => makeSnapshot() }),
    createRunSavedSearchTool({
      locale: 'en',
      getSnapshot: () => makeSnapshot(),
      navigate: noNavigate,
    }),
  ]
}

describe('tool definitions and docs schema conformance', () => {
  test('defines exactly the 9 documented tools with matching descriptions, annotations, and budgets', () => {
    const tools = createAllTools()
    expect(tools.map((tool) => tool.name).toSorted()).toEqual(
      docs.tools.map((tool) => tool.name).toSorted(),
    )
    for (const doc of docs.tools) {
      const tool = tools.find((candidate) => candidate.name === doc.name)
      expect(tool).toBeDefined()
      if (!tool) continue
      expect(tool.description).toBe(doc.description)
      expect(tool.annotations).toEqual(doc.annotations)
      expect(Boolean(tool.outputSchema)).toBe(Boolean(doc.outputSchema))
      expect(tool.inputSchema?.type).toBe('object')
      expect(tool.name.length).toBeLessThanOrEqual(30)
      expect(tool.description.length).toBeLessThanOrEqual(500)
      expect(tool.annotations?.consequentialHint).toBeUndefined()

      const ourProps = isRecord(tool.inputSchema?.properties) ? tool.inputSchema.properties : {}
      const docProps = doc.inputSchema.properties ?? {}
      expect(Object.keys(ourProps).toSorted()).toEqual(Object.keys(docProps).toSorted())
      for (const [key, docProp] of Object.entries(docProps)) {
        const ourProp = ourProps[key]
        expect(isRecord(ourProp)).toBe(true)
        if (!isRecord(ourProp)) continue
        if (docProp.description !== undefined) {
          expect(ourProp.description).toBe(docProp.description)
        }
        if (typeof ourProp.description === 'string') {
          expect(ourProp.description.length).toBeLessThanOrEqual(150)
        }
      }
      const rawRequired: unknown = tool.inputSchema?.required
      const ourRequired = Array.isArray(rawRequired)
        ? rawRequired.map((value) => String(value)).toSorted()
        : []
      const docRequired = [...(doc.inputSchema.required ?? [])].toSorted()
      expect(ourRequired).toEqual(docRequired)
    }
  })

  test('only the documented tools declare annotations and read-only hints', () => {
    const tools = createAllTools()
    const expected: Record<string, Record<string, boolean> | undefined> = {
      search_ads: { untrustedContentHint: true },
      open_ad: undefined,
      toggle_saved_ad: undefined,
      compare_ads: undefined,
      get_filter_options: { readOnlyHint: true, untrustedContentHint: true },
      get_current_ad: { readOnlyHint: true, untrustedContentHint: true },
      reveal_seller_contact: undefined,
      list_saved_ads: { readOnlyHint: true, untrustedContentHint: true },
      run_saved_search: { untrustedContentHint: true },
    }
    for (const tool of tools) {
      expect(tool.annotations).toEqual(expected[tool.name])
    }
  })
})

function DefaultContactCard() {
  return (
    <SellerContactCard
      locale="mk"
      originalUrl="https://reklama5.mk/AdDetails?ad=1"
      seller={makeSeller()}
    />
  )
}

describe('SellerContactCard default contact details', () => {
  test('shows the phone link and app intents without a reveal click', () => {
    render(<DefaultContactCard />)
    const phoneLink = screen.getByRole('link', { name: /\+389 70 123 456/ })
    expect(phoneLink.getAttribute('href')).toBe('tel:+38970123456')
    expect(screen.getByRole('link', { name: 'Отвори во Viber' }).getAttribute('href')).toBe(
      'viber://chat?number=%2B38970123456',
    )
    expect(screen.queryByRole('button', { name: 'Прикажи телефон' })).toBeNull()
  })
})

interface RegisterCall {
  tool: WebMCP.ModelContextTool
  options: WebMCP.ModelContextRegisterToolOptions | undefined
}

function installFakeModelContext() {
  const calls: RegisterCall[] = []
  const fakeContext = {
    registerTool: (
      tool: WebMCP.ModelContextTool,
      options?: WebMCP.ModelContextRegisterToolOptions,
    ) => {
      calls.push({ tool, options })
      return Promise.resolve()
    },
    waitForToolsUntil: () => {},
    getTools: async () => [],
    executeTool: async () => 'ok',
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    writable: true,
    value: fakeContext,
  })
  return { calls }
}

const originalModelContext = Object.getOwnPropertyDescriptor(document, 'modelContext')

afterEach(() => {
  if (originalModelContext) {
    Object.defineProperty(document, 'modelContext', originalModelContext)
  } else {
    Reflect.deleteProperty(document, 'modelContext')
  }
})

function extractToolResultText(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.content)) return null
  const first = value.content[0]
  if (!isRecord(first) || typeof first.text !== 'string') return null
  return first.text
}

describe('useWebMCP component registration', () => {
  test('SearchAgentTools registers get_filter_options and executes through the hook', async () => {
    const fake = installFakeModelContext()
    const view = render(
      <SearchAgentTools
        locale="en"
        state={{ cat: 24 }}
        taxonomy={taxonomy}
        filterSchema={carsSchema()}
      />,
    )
    await waitFor(() => expect(fake.calls.length).toBe(1))
    const registration = fake.calls[0]
    if (!registration) throw new Error('Expected get_filter_options registration')
    expect(registration.tool.name).toBe('get_filter_options')
    expect(registration.tool.annotations).toEqual({
      readOnlyHint: true,
      untrustedContentHint: true,
    })
    expect(registration.tool.inputSchema).toBeDefined()
    expect(registration.tool.outputSchema).toBeDefined()

    const rawResult = await registration.tool.execute(
      { control: 'Fuel' },
      { signal: new AbortController().signal },
    )
    const text = extractToolResultText(rawResult)
    const payload: unknown = text === null ? rawResult : JSON.parse(text)
    expectValidOutput('get_filter_options', payload)
    if (!isRecord(payload) || !('control' in payload)) {
      throw new Error('Expected options branch payload')
    }
    expect(payload.category_id).toBe(24)
    view.unmount()
  })
})
