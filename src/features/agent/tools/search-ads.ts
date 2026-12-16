import { z } from 'zod'

import { redactAgentContactDetails } from '#/lib/agent/chat'
import type { ToolContext } from '#/lib/agent/define-tool'
import { defineTool } from '#/lib/agent/define-tool'
import {
  OUTPUT_BUDGET,
  ToolError,
  measureOutput,
  toolError,
  truncateText,
} from '#/lib/agent/format'
import { resolveFilterValues } from '#/lib/agent/resolve-filters'
import { categoryOptionLabel } from '#/lib/categories'
import type { AdSummary, Locale, SearchPageResult, SearchSort, Taxonomy } from '#/lib/domain'
import { describeActiveFilters, type FilterSchema } from '#/lib/filters'
import { formatPrice } from '#/lib/format'
import {
  buildSearchQueryString,
  cleanSearchState,
  parseSearchUrl,
  type SearchUrlState,
} from '#/lib/search-params'
import {
  SEARCH_CURSOR_ERROR_MESSAGES,
  SEARCH_STREAM_AGENT_BATCH_SIZE,
  canonicalSearchCriteria,
  decodeSearchCursor,
  normalizeAgentPriceBounds,
  type LoadMoreSearchResponse,
} from '#/lib/search-stream'
import { toPlainLine } from '#/lib/text'

import {
  adCategoryLabel,
  findCategory,
  findCity,
  resolveCategory,
  resolveCity,
  type SearchNavigate,
  type SearchPageData,
} from './shared'

const searchAdsInput = z.object({
  query: z
    .string()
    .describe('Keyword text only; put category, city, and numeric EUR budget in their own fields.')
    .optional(),
  category: z
    .string()
    .describe(
      "Category name from the taxonomy or numeric id (e.g. 'Cars', '24'); resolved against the taxonomy, no natural-language hints.",
    )
    .optional(),
  city: z
    .string()
    .describe(
      "City name from the taxonomy or numeric id (e.g. 'Skopje', 'Скопје', '1'); resolved against the taxonomy, no natural-language hints.",
    )
    .optional(),
  price_min: z
    .number()
    .min(0)
    .max(1_000_000_000)
    .describe('Minimum price in whole euros, e.g. 5000.')
    .optional(),
  price_max: z
    .number()
    .min(0)
    .max(1_000_000_000)
    .describe('Maximum price in whole euros, e.g. 10000.')
    .optional(),
  filters: z
    .record(z.string(), z.string())
    .describe(
      'Category filter choices keyed by keys from get_filter_options; values may be option labels or option values returned there.',
    )
    .optional(),
  sort: z
    .enum(['newest', 'price_asc'])
    .describe(
      'Result order; use price_asc when the user asks for cheapest or lowest price first, otherwise newest.',
    )
    .optional(),
  cursor: z
    .string()
    .describe(
      'Continuation cursor from a previous search_ads next_cursor; repeat the same search fields.',
    )
    .optional(),
})

const searchOutputItem = z.object({
  id: z.number().int().describe('Listing id passed to open_ad, toggle_saved_ad, or compare_ads'),
  title: z.string().describe('Listing title'),
  price: z.string().describe('Formatted price text'),
  location: z.string().describe('City or place text'),
  category: z.string().describe('Category label'),
  specs: z
    .string()
    .describe('Up to three key specifications joined on one compact line')
    .optional(),
})

const searchApplied = z.object({
  query: z.string().describe('Keyword text applied').optional(),
  category: z.string().describe('Resolved category label').optional(),
  city: z.string().describe('Resolved city name').optional(),
  price_from: z.number().int().describe('Applied minimum price in euros').optional(),
  price_to: z.number().int().describe('Applied maximum price in euros').optional(),
  sort: z.enum(['newest', 'price_asc']).describe('Applied result order'),
  filters: z.array(z.string()).describe('Applied category filter summaries').optional(),
})

const searchAdsOutput = z.object({
  total_count: z.number().int().describe('Unverified upstream source total for the applied search'),
  returned_count: z
    .number()
    .int()
    .describe(
      'Eligible listings actually included in this response after price filtering and sizing',
    ),
  items: z.array(searchOutputItem),
  applied: searchApplied,
  next_cursor: z
    .string()
    .describe('Opaque cursor to pass back as cursor for the next batch when results remain')
    .optional(),
  suggestions: z
    .array(z.string())
    .describe('Relaxation hints shown when no or few listings match')
    .optional(),
  url: z.string().describe('Relative URL of the visible search results page'),
})

type SearchOutputItem = z.infer<typeof searchOutputItem>
type SearchApplied = z.infer<typeof searchApplied>
type SearchAdsOutput = z.infer<typeof searchAdsOutput>

export interface SearchAdsToolDeps {
  locale: Locale
  navigate: SearchNavigate
  getTaxonomy: (context: ToolContext) => Promise<Taxonomy>
  getSearchPageData: (state: SearchUrlState, context: ToolContext) => Promise<SearchPageData>
  loadMoreSearchResults: (
    input: {
      state: SearchUrlState
      cursor: string
      limit?: number
      includeItemCursors?: boolean
    },
    context: ToolContext,
  ) => Promise<LoadMoreSearchResponse>
  getActiveSearchCriteriaKey: () => string | null
  appendSearchBatch: (criteriaKey: string, batch: SearchPageResult) => Promise<boolean>
  getFilterSchema: (catId: number, context: ToolContext) => Promise<FilterSchema>
}

function buildSuggestions(applied: SearchApplied): string[] {
  const suggestions: string[] = []
  if (applied.price_to !== undefined) suggestions.push('Increase the maximum price')
  else if (applied.price_from !== undefined) suggestions.push('Lower the minimum price')
  if (applied.city !== undefined) suggestions.push('Remove the city filter')
  if (applied.category !== undefined) suggestions.push('Try a wider category')
  if (applied.filters && applied.filters.length > 0) suggestions.push('Remove one or more filters')
  if (applied.query !== undefined) suggestions.push('Try different keywords')
  if (suggestions.length === 0) suggestions.push('Try broader search criteria')
  return suggestions.slice(0, 3)
}

function clippedSearchText(value: string | null | undefined, maxChars: number): string {
  return truncateText(redactAgentContactDetails(toPlainLine(value)), maxChars)
}

function compactSearchItem(ad: AdSummary, locale: Locale, includeSpecs: boolean): SearchOutputItem {
  const item: SearchOutputItem = {
    id: ad.id,
    title: clippedSearchText(ad.title, 60),
    price: truncateText(formatPrice(ad.price, locale), 16),
    location: clippedSearchText(ad.cityName ?? '', 30),
    category: clippedSearchText(adCategoryLabel(ad, locale), 24),
  }
  if (includeSpecs) {
    const specs = truncateText(
      redactAgentContactDetails(
        ad.specs
          .slice(0, 3)
          .map((spec) => toPlainLine(spec))
          .filter(Boolean)
          .join(' · '),
      ),
      48,
    )
    if (specs) item.specs = specs
  }
  return item
}

function visibleTimelineItems(result: SearchPageResult): AdSummary[] {
  const ads: AdSummary[] = []
  for (const entry of result.timeline) {
    if (entry.kind === 'ad') ads.push(entry.ad)
  }
  return ads
}

function cursorToolError(reason: keyof typeof SEARCH_CURSOR_ERROR_MESSAGES): ToolError {
  return toolError(SEARCH_CURSOR_ERROR_MESSAGES[reason], 'SEARCH_CURSOR_INVALID', false)
}

function asSearchUnavailable(error: unknown): ToolError {
  if (error instanceof ToolError) return error
  return new ToolError(
    'Search is temporarily unavailable. Try again shortly or broaden the request.',
    { code: 'SEARCH_UNAVAILABLE', retryable: true, cause: error },
  )
}

export function createSearchAdsTool(deps: SearchAdsToolDeps) {
  const { locale } = deps
  const tool = defineTool({
    name: 'search_ads',
    description:
      "Finds listings matching the user's request and updates the visible search results. Use when the user wants to search, browse, narrow, or broaden listings by description, listing type, location, budget, or type-specific criteria; pass next_cursor back as cursor to fetch more results. Results include listing ids for opening, saving, or comparing.",
    input: searchAdsInput,
    output: searchAdsOutput,
    annotations: { untrustedContentHint: true },
    execute: async (input, context) => {
      const query = (input.query ?? '').trim()
      const rawCategory = (input.category ?? '').trim()
      const rawCity = (input.city ?? '').trim()
      const filterInput = input.filters ?? {}
      const hasFilterInput = Object.keys(filterInput).length > 0
      const sort: SearchSort = input.sort === 'price_asc' ? 'price_asc' : 'newest'

      let taxonomy: Taxonomy
      try {
        taxonomy = await deps.getTaxonomy(context)
      } catch (error) {
        throw asSearchUnavailable(error)
      }

      let resolvedCategoryId: number | undefined
      let resolvedCategoryLabel: string | undefined
      if (rawCategory) {
        const category = resolveCategory(rawCategory, taxonomy)
        if (!category) {
          throw toolError(
            `Category '${truncateText(rawCategory, 60)}' was not found. Try a category name from the taxonomy or omit it.`,
            'CATEGORY_NOT_FOUND',
            false,
          )
        }
        resolvedCategoryId = category.id
        resolvedCategoryLabel = categoryOptionLabel(locale, category)
      }

      let resolvedCityId: number | undefined
      if (rawCity) {
        const city = resolveCity(rawCity, taxonomy)
        if (!city) {
          throw toolError(
            `City '${truncateText(rawCity, 60)}' was not found. Try a city name from the taxonomy or omit it.`,
            'CITY_NOT_FOUND',
            false,
          )
        }
        resolvedCityId = city.id
      }

      const bounds = normalizeAgentPriceBounds(input.price_min, input.price_max)
      const baseState: SearchUrlState = {}
      if (query) baseState.q = query
      if (resolvedCategoryId !== undefined) baseState.cat = resolvedCategoryId
      if (resolvedCityId !== undefined) baseState.city = resolvedCityId
      if (bounds.priceFrom !== undefined) baseState.priceFrom = bounds.priceFrom
      if (bounds.priceTo !== undefined) baseState.priceTo = bounds.priceTo
      if (sort === 'price_asc') baseState.sort = 'price_asc'

      const effectiveCategoryId = resolvedCategoryId
      const effectiveCategory =
        effectiveCategoryId !== undefined ? findCategory(taxonomy, effectiveCategoryId) : undefined
      const categoryName = effectiveCategory
        ? categoryOptionLabel(locale, effectiveCategory)
        : (resolvedCategoryLabel ?? 'this category')

      const hasCriterion =
        Boolean(baseState.q) ||
        effectiveCategoryId !== undefined ||
        baseState.city !== undefined ||
        baseState.priceFrom !== undefined ||
        baseState.priceTo !== undefined ||
        hasFilterInput
      if (!hasCriterion) {
        throw toolError(
          'Provide at least one search criterion: keywords, category, city, budget, or filter.',
          'SEARCH_QUERY_EMPTY',
          false,
        )
      }

      if (hasFilterInput && effectiveCategoryId === undefined) {
        throw toolError(
          'Filters require a listing category. Choose a category first or omit filters.',
          'CATEGORY_REQUIRED',
          false,
        )
      }

      let resolvedFilters: Record<string, string> = {}
      let resolvedFilterSchema: FilterSchema | undefined
      if (hasFilterInput && effectiveCategoryId !== undefined) {
        let schema: FilterSchema
        try {
          schema = await deps.getFilterSchema(effectiveCategoryId, context)
        } catch (error) {
          if (error instanceof ToolError) throw error
          throw new ToolError('Category filters are temporarily unavailable. Try again shortly.', {
            code: 'FILTERS_UNAVAILABLE',
            retryable: true,
            cause: error,
          })
        }
        const resolution = resolveFilterValues(schema, filterInput, categoryName)
        if (!resolution.ok) {
          throw toolError(resolution.error.error, resolution.error.code, resolution.error.retryable)
        }
        resolvedFilters = resolution.filters
        resolvedFilterSchema = schema
      }

      const criteriaInput: SearchUrlState = { ...baseState }
      for (const [key, value] of Object.entries(resolvedFilters)) {
        Reflect.set(criteriaInput, key, value)
      }
      const criteriaState = cleanSearchState(parseSearchUrl(criteriaInput))
      const criteriaKey = canonicalSearchCriteria(criteriaState)

      let effective: SearchUrlState
      let result: SearchPageResult
      let visibleAds: AdSummary[]
      let itemCursors: Array<string | null> | undefined
      let effectiveFilterSchema: FilterSchema | undefined = resolvedFilterSchema
      const cursorInput = input.cursor?.trim()

      if (cursorInput) {
        const activeKey = deps.getActiveSearchCriteriaKey()
        if (activeKey !== criteriaKey) {
          throw toolError(
            'The current search page no longer matches this cursor. Start again without cursor on the active search page.',
            'SEARCH_CURSOR_INVALID',
            false,
          )
        }
        const decoded = decodeSearchCursor(cursorInput, criteriaState, 'visible')
        if (!decoded.ok) throw cursorToolError(decoded.reason)

        let response: LoadMoreSearchResponse
        try {
          response = await deps.loadMoreSearchResults(
            {
              state: criteriaState,
              cursor: cursorInput,
              limit: SEARCH_STREAM_AGENT_BATCH_SIZE,
              includeItemCursors: true,
            },
            context,
          )
        } catch (error) {
          throw asSearchUnavailable(error)
        }
        if (!response.ok) throw cursorToolError(response.reason)
        const appended = await deps.appendSearchBatch(criteriaKey, response.result)
        if (!appended) {
          throw toolError(
            'The current search page changed before the next batch could be appended. Start again without cursor.',
            'SEARCH_CURSOR_INVALID',
            false,
          )
        }
        effective = criteriaState
        result = response.result
        visibleAds = visibleTimelineItems(result)
        itemCursors = response.itemCursors
        await Promise.resolve()
      } else {
        const cleanRequest = cleanSearchState(criteriaState)
        let data: SearchPageData
        try {
          data = await deps.getSearchPageData(cleanRequest, context)
        } catch (error) {
          throw asSearchUnavailable(error)
        }
        effective = cleanSearchState(data.state)
        result = data.result
        visibleAds = visibleTimelineItems(result)
        itemCursors = data.itemCursors
        effectiveFilterSchema = data.filterSchema ?? effectiveFilterSchema
        await deps.navigate({
          to: '/$locale/search',
          params: { locale },
          search: effective,
        })
        await Promise.resolve()
      }

      const applied: SearchApplied = {
        sort: effective.sort === 'price_asc' ? 'price_asc' : 'newest',
      }
      if (effective.q) applied.query = effective.q
      if (effective.cat) {
        const category = findCategory(taxonomy, effective.cat)
        if (category) applied.category = categoryOptionLabel(locale, category)
      }
      if (effective.city) {
        const city = findCity(taxonomy, effective.city)
        if (city) applied.city = city.name
      }
      if (effective.priceFrom !== undefined) applied.price_from = effective.priceFrom
      if (effective.priceTo !== undefined) applied.price_to = effective.priceTo

      let filterSchema: FilterSchema = effectiveFilterSchema ?? { categoryId: 0, controls: [] }
      if (effective.cat && !effectiveFilterSchema) {
        try {
          filterSchema = await deps.getFilterSchema(effective.cat, context)
        } catch (error) {
          if (error instanceof ToolError) throw error
          filterSchema = { categoryId: effective.cat, controls: [] }
        }
      }
      const filterSummaries = describeActiveFilters(effective, filterSchema, locale).map(
        (chip) => chip.label,
      )
      if (filterSummaries.length > 0) applied.filters = filterSummaries

      const suggestions = result.total === 0 ? buildSuggestions(applied) : undefined
      const url = `/${locale}/search${buildSearchQueryString(effective)}`
      const nextCursorFor = (returnedCount: number): string | null => {
        if (returnedCount >= visibleAds.length) return result.nextCursor
        const cursor = itemCursors?.[returnedCount - 1]
        return cursor ?? result.nextCursor
      }

      const buildPayload = (
        itemCount: number,
        includeSpecs: boolean,
        appliedFilters: string[] | undefined,
        includeSuggestions: boolean,
      ): SearchAdsOutput => {
        const appliedCopy: SearchApplied = { sort: applied.sort }
        if (applied.query !== undefined) appliedCopy.query = applied.query
        if (applied.category !== undefined) appliedCopy.category = applied.category
        if (applied.city !== undefined) appliedCopy.city = applied.city
        if (applied.price_from !== undefined) appliedCopy.price_from = applied.price_from
        if (applied.price_to !== undefined) appliedCopy.price_to = applied.price_to
        if (appliedFilters && appliedFilters.length > 0) appliedCopy.filters = appliedFilters
        const items = visibleAds
          .slice(0, itemCount)
          .map((ad) => compactSearchItem(ad, locale, includeSpecs))
        const returnedCount = items.length
        const nextCursor = nextCursorFor(returnedCount)
        const payload: SearchAdsOutput = {
          total_count: result.total,
          returned_count: returnedCount,
          items,
          applied: appliedCopy,
          url,
        }
        if (nextCursor !== null) payload.next_cursor = nextCursor
        if (includeSuggestions && suggestions) payload.suggestions = suggestions
        return payload
      }

      let payload = buildPayload(visibleAds.length, true, applied.filters, true)
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        let itemCount = visibleAds.length
        const includeSpecs = false
        let appliedFilters = applied.filters
        payload = buildPayload(itemCount, includeSpecs, appliedFilters, true)
        while (measureOutput(payload) > OUTPUT_BUDGET && itemCount > 1) {
          itemCount -= 1
          payload = buildPayload(itemCount, includeSpecs, appliedFilters, true)
        }
        if (measureOutput(payload) > OUTPUT_BUDGET && appliedFilters) {
          appliedFilters = appliedFilters.slice(0, 5).map((label) => truncateText(label, 32))
          payload = buildPayload(itemCount, includeSpecs, appliedFilters, true)
        }
        if (measureOutput(payload) > OUTPUT_BUDGET) {
          payload = buildPayload(itemCount, includeSpecs, appliedFilters, false)
        }
      }
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        throw toolError(
          'Search results are too large to return. Narrow the search or request fewer results.',
          'OUTPUT_BUDGET_EXCEEDED',
          false,
        )
      }

      return payload
    },
  })
  const inputSchema = tool.inputSchema
  if (!inputSchema) return tool
  return {
    ...tool,
    inputSchema: {
      ...inputSchema,
      anyOf: [
        { required: ['query'] },
        { required: ['category'] },
        { required: ['city'] },
        { required: ['price_min'] },
        { required: ['price_max'] },
        { required: ['filters'] },
      ],
    },
  }
}
