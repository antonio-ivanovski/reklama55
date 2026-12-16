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
import {
  buildNextSearchCursor,
  decodeSearchCursor,
  normalizeAgentPriceBounds,
  selectSearchWindow,
  type SearchWindowCriteria,
} from '#/lib/agent/search-window'
import { categoryOptionLabel } from '#/lib/categories'
import type { AdSummary, Locale, SearchSort, Taxonomy } from '#/lib/domain'
import {
  describeActiveFilters,
  filterControlLabel,
  filterOptionLabel,
  normalizeRangeFilterValue,
  parseFilterNumber,
  type FilterControl,
  type FilterOption,
  type FilterSchema,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { formatPrice } from '#/lib/format'
import { buildSearchQueryString, cleanSearchState, type SearchUrlState } from '#/lib/search-params'
import { toPlainLine } from '#/lib/text'

import {
  adCategoryLabel,
  findCategory,
  findCity,
  resolveCategory,
  resolveCity,
  resolveSelectOption,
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
  page: z
    .number()
    .int()
    .min(1)
    .max(500)
    .describe(
      'Result page to show, starting at 1 (up to 500); each search page holds 45 listings and the tool returns up to 8 compact items.',
    )
    .optional(),
  cursor: z
    .string()
    .describe(
      'Continuation cursor from a previous search_ads next_cursor; repeat the same search fields and omit page.',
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
  total_count: z
    .number()
    .int()
    .describe('Total source listings matching the applied search before page bounds filtering'),
  returned_count: z
    .number()
    .int()
    .describe('Listings actually included in this response after bounds filtering and sizing'),
  page: z.number().int().describe('Current source results page, starting at 1 (capped at 500)'),
  page_size: z.number().int().describe('Maximum compact listings returned per response'),
  total_pages: z.number().int().describe('Total source result pages available for this search'),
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
  getFilterSchema: (catId: number, context: ToolContext) => Promise<FilterSchema>
}

function findFilterControl(schema: FilterSchema, key: string): FilterControl | undefined {
  return schema.controls.find((control) =>
    control.kind === 'range'
      ? control.fromKey === key || control.toKey === key
      : control.key === key,
  )
}

function resolveFilters(
  rawFilters: Record<string, string>,
  schema: FilterSchema,
  categoryName: string,
  locale: Locale,
): Record<string, string> {
  const entries = Object.entries(rawFilters)
  if (entries.length === 0) return {}
  if (schema.controls.length === 0) {
    throw toolError(
      `Filters are not available for ${categoryName}. Omit filters or choose a different category.`,
      'FILTER_UNKNOWN',
      false,
    )
  }

  interface RequestedFilter {
    control: FilterControl
    key: string
    value: string
  }
  const requested: RequestedFilter[] = []
  const seenKeys = new Set<string>()
  for (const [rawKey, rawValue] of entries) {
    const key = rawKey.trim().toLowerCase()
    if (!key) {
      throw toolError(
        'Filter key cannot be empty. Call get_filter_options to list valid filters.',
        'FILTER_UNKNOWN',
        false,
      )
    }
    if (seenKeys.has(key)) {
      throw toolError(
        `Filter '${rawKey}' was given more than once. Pass each filter key once.`,
        'FILTER_UNKNOWN',
        false,
      )
    }
    seenKeys.add(key)
    const value = rawValue.trim()
    if (!value) {
      throw toolError(
        `Filter '${key}' needs a value. Call get_filter_options to list valid choices.`,
        'FILTER_UNKNOWN',
        false,
      )
    }
    const control = findFilterControl(schema, key)
    if (!control) {
      const availableKeys = schema.controls
        .flatMap((item) => (item.kind === 'range' ? [item.fromKey, item.toKey] : [item.key]))
        .slice(0, 6)
        .join(', ')
      const hint = availableKeys ? ` Available keys: ${availableKeys}.` : ''
      throw toolError(
        `Filter '${key}' is not available for ${categoryName}. Call get_filter_options to list valid filters.${hint}`,
        'FILTER_UNKNOWN',
        false,
      )
    }
    requested.push({ control, key, value })
  }

  const resolvedFilters: Record<string, string> = {}
  const resolvedOptions = new Map<string, FilterOption>()
  const resolving = new Set<string>()

  const resolveSelectRequest = (control: SelectFilterControl, rawValue: string): FilterOption => {
    const cached = resolvedOptions.get(control.key)
    if (cached) return cached
    if (resolving.has(control.key)) {
      throw toolError(
        `The '${filterControlLabel(control, locale).text}' filter has a circular dependency. Choose a different filter.`,
        'FILTER_UNKNOWN',
        false,
      )
    }
    resolving.add(control.key)
    try {
      const controlLabel = filterControlLabel(control, locale).text
      let parentValue: string | undefined
      let parentLabel = ''
      if (control.dependsOn) {
        const parentControl = schema.controls.find(
          (item): item is SelectFilterControl =>
            item.kind === 'select' && item.key === control.dependsOn,
        )
        if (!parentControl) {
          throw toolError(
            `The '${controlLabel}' filter depends on '${control.dependsOn}', which is not available for ${categoryName}. Call get_filter_options to list valid filters.`,
            'FILTER_UNKNOWN',
            false,
          )
        }
        parentLabel = filterControlLabel(parentControl, locale).text
        const parentRequest = requested.find(
          (item) => item.control.kind === 'select' && item.control.key === parentControl.key,
        )
        if (!parentRequest) {
          throw toolError(
            `The '${controlLabel}' filter depends on '${parentLabel}'. Set the '${parentLabel}' filter first, then choose a ${controlLabel} option.`,
            'FILTER_DEPENDS_ON_PARENT',
            false,
          )
        }
        const parentItem = parentRequest.control
        parentValue =
          parentItem.kind === 'select'
            ? resolveSelectRequest(parentItem, parentRequest.value).value
            : undefined
      }

      const option = resolveSelectOption(
        control,
        rawValue,
        parentValue === undefined ? {} : { parentValue },
      )
      if (!option) {
        const validOptions =
          parentValue === undefined
            ? control.options
            : control.options.filter(
                (item) => !item.parentValue || item.parentValue === parentValue,
              )
        const sample = validOptions
          .slice(0, 4)
          .map((item) => `${filterOptionLabel(item, locale).text} (${item.value})`)
          .join(', ')
        const scope = parentValue === undefined ? '' : ` for the chosen ${parentLabel}`
        const optionsHint = sample ? ` Valid options: ${sample}.` : ''
        const parentHint =
          parentValue === undefined
            ? ''
            : ` Call get_filter_options with control '${control.key}' and parent_value '${parentValue}' to list choices.`
        throw toolError(
          `Filter '${controlLabel}' has no option '${rawValue}'${scope}.${optionsHint}${parentHint}`.trim(),
          'FILTER_UNKNOWN',
          false,
        )
      }
      if (parentValue !== undefined && option.parentValue && option.parentValue !== parentValue) {
        const validOptions = control.options.filter(
          (item) => !item.parentValue || item.parentValue === parentValue,
        )
        const sample = validOptions
          .slice(0, 4)
          .map((item) => `${filterOptionLabel(item, locale).text} (${item.value})`)
          .join(', ')
        const optionsHint = sample ? ` Valid options: ${sample}.` : ''
        throw toolError(
          `Filter '${controlLabel}' option '${rawValue}' does not match the chosen ${parentLabel}.${optionsHint} Call get_filter_options with control '${control.key}' and parent_value '${parentValue}' to list choices.`,
          'FILTER_UNKNOWN',
          false,
        )
      }
      resolvedOptions.set(control.key, option)
      return option
    } finally {
      resolving.delete(control.key)
    }
  }

  const rangeGroups = new Map<RangeFilterControl, { from?: string; to?: string }>()
  for (const item of requested) {
    const control = item.control
    if (control.kind === 'select') {
      const option = resolveSelectRequest(control, item.value)
      resolvedFilters[control.key] = option.value
    } else if (control.kind === 'range') {
      const normalized = normalizeRangeFilterValue(item.value)
      if (normalized === null) {
        const label = filterControlLabel(control, locale).text
        throw toolError(
          `Filter '${label}' has an invalid value '${item.value}'. Use a number, for example 2016 for '${control.fromKey}' or 2020 for '${control.toKey}'.`,
          'FILTER_UNKNOWN',
          false,
        )
      }
      const group = rangeGroups.get(control) ?? {}
      if (item.key === control.toKey) group.to = normalized
      else group.from = normalized
      rangeGroups.set(control, group)
    } else {
      const normalized = normalizeRangeFilterValue(item.value)
      if (normalized === null) {
        const label = filterControlLabel(control, locale).text
        throw toolError(
          `Filter '${label}' has an invalid value '${item.value}'. Use a number for '${control.key}'.`,
          'FILTER_UNKNOWN',
          false,
        )
      }
      resolvedFilters[control.key] = normalized
    }
  }

  for (const [control, group] of rangeGroups) {
    let from = group.from
    let to = group.to
    const fromNumber = from !== undefined ? parseFilterNumber(from) : null
    const toNumber = to !== undefined ? parseFilterNumber(to) : null
    if (
      from !== undefined &&
      to !== undefined &&
      fromNumber !== null &&
      toNumber !== null &&
      fromNumber > toNumber
    ) {
      from = group.to
      to = group.from
    }
    if (from !== undefined) resolvedFilters[control.fromKey] = from
    if (to !== undefined) resolvedFilters[control.toKey] = to
  }

  return resolvedFilters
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

function cursorToolError(
  reason: 'malformed' | 'unsupported-version' | 'out-of-range' | 'criteria-mismatch',
): ToolError {
  if (reason === 'criteria-mismatch') {
    return toolError(
      'This cursor belongs to different search criteria. Repeat the search with the same fields and omit cursor or use page 1.',
      'SEARCH_CURSOR_INVALID',
      false,
    )
  }
  if (reason === 'unsupported-version') {
    return toolError(
      'This search cursor version is not supported. Omit cursor and start again from page 1.',
      'SEARCH_CURSOR_INVALID',
      false,
    )
  }
  if (reason === 'out-of-range') {
    return toolError(
      'This search cursor is out of range. Omit cursor or pass next_cursor from the latest search_ads response.',
      'SEARCH_CURSOR_INVALID',
      false,
    )
  }
  return toolError(
    'The search cursor is malformed. Omit cursor or pass next_cursor from the latest search_ads response.',
    'SEARCH_CURSOR_INVALID',
    false,
  )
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
        resolvedFilters = resolveFilters(filterInput, schema, categoryName, locale)
      }

      const criteriaInput: SearchUrlState = { ...baseState }
      for (const [key, value] of Object.entries(resolvedFilters)) {
        Reflect.set(criteriaInput, key, value)
      }
      const criteriaState = cleanSearchState(criteriaInput)
      const cursorCriteria: SearchWindowCriteria = criteriaState

      let cursorPage: number | undefined
      let cursorOffset = 0
      if (input.cursor !== undefined) {
        const decoded = decodeSearchCursor(input.cursor.trim(), cursorCriteria)
        if (!decoded.ok) throw cursorToolError(decoded.reason)
        cursorPage = decoded.page
        cursorOffset = decoded.offset
      }
      const rawPage = cursorPage ?? input.page ?? 1
      const requestedPage = Math.min(Math.max(Math.trunc(rawPage), 1), 500)
      const requestState: SearchUrlState = { ...criteriaState }
      if (requestedPage > 1) requestState.page = requestedPage
      const cleanRequest = cleanSearchState(requestState)

      let data: SearchPageData
      try {
        data = await deps.getSearchPageData(cleanRequest, context)
      } catch (error) {
        throw asSearchUnavailable(error)
      }

      if (requestedPage > 1 && requestedPage > data.result.totalPages) {
        if (data.result.totalPages === 0) {
          throw toolError(
            `Page ${requestedPage} has no results for this search. Clear filters or broaden the request and use page 1.`,
            'SEARCH_PAGE_OUT_OF_RANGE',
            false,
          )
        }
        throw toolError(
          `Page ${requestedPage} is beyond the ${data.result.totalPages} available result pages. Request a page from 1 to ${data.result.totalPages}.`,
          'SEARCH_PAGE_OUT_OF_RANGE',
          false,
        )
      }

      const effective = cleanSearchState(data.state)
      const effectivePage = effective.page ?? data.result.page ?? 1
      const effectiveTaxonomy = data.taxonomy ?? taxonomy

      const applied: SearchApplied = {
        sort: effective.sort === 'price_asc' ? 'price_asc' : 'newest',
      }
      if (effective.q) applied.query = effective.q
      if (effective.cat) {
        const category = findCategory(effectiveTaxonomy, effective.cat)
        if (category) applied.category = categoryOptionLabel(locale, category)
      }
      if (effective.city) {
        const city = findCity(effectiveTaxonomy, effective.city)
        if (city) applied.city = city.name
      }
      if (effective.priceFrom !== undefined) applied.price_from = effective.priceFrom
      if (effective.priceTo !== undefined) applied.price_to = effective.priceTo
      const filterSummaries = describeActiveFilters(effective, data.filterSchema, locale).map(
        (chip) => chip.label,
      )
      if (filterSummaries.length > 0) applied.filters = filterSummaries

      const suggestions = data.result.total === 0 ? buildSuggestions(applied) : undefined
      const url = `/${locale}/search${buildSearchQueryString(effective)}`
      const selection = selectSearchWindow({
        items: data.result.items,
        page: effectivePage,
        total: data.result.total,
        totalPages: data.result.totalPages,
        bounds: { priceFrom: criteriaState.priceFrom, priceTo: criteriaState.priceTo },
        offset: cursorOffset,
      })

      const buildPayload = (
        itemCount: number,
        pageSize: number,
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
        const items = selection.items
          .slice(0, itemCount)
          .map((ad) => compactSearchItem(ad, locale, includeSpecs))
        const returnedCount = items.length
        const nextCursor = buildNextSearchCursor({
          criteria: cursorCriteria,
          selection,
          returnedCount,
        })
        const payload: SearchAdsOutput = {
          total_count: selection.sourceTotal,
          returned_count: returnedCount,
          page: selection.sourcePage,
          page_size: pageSize,
          total_pages: selection.sourceTotalPages,
          items,
          applied: appliedCopy,
          url,
        }
        if (nextCursor !== null) payload.next_cursor = nextCursor
        if (includeSuggestions && suggestions) payload.suggestions = suggestions
        return payload
      }

      let payload = buildPayload(
        selection.items.length,
        selection.limit,
        true,
        applied.filters,
        true,
      )
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        let itemCount = selection.items.length
        let pageSize = itemCount
        const includeSpecs = false
        let appliedFilters = applied.filters
        payload = buildPayload(itemCount, pageSize, includeSpecs, appliedFilters, true)
        while (measureOutput(payload) > OUTPUT_BUDGET && itemCount > 1) {
          itemCount -= 1
          pageSize = itemCount
          payload = buildPayload(itemCount, pageSize, includeSpecs, appliedFilters, true)
        }
        if (measureOutput(payload) > OUTPUT_BUDGET && appliedFilters) {
          appliedFilters = appliedFilters.slice(0, 5).map((label) => truncateText(label, 32))
          payload = buildPayload(itemCount, pageSize, includeSpecs, appliedFilters, true)
        }
        if (measureOutput(payload) > OUTPUT_BUDGET) {
          payload = buildPayload(itemCount, pageSize, includeSpecs, appliedFilters, false)
        }
      }
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        throw toolError(
          'Search results are too large to return. Narrow the search or request fewer results.',
          'OUTPUT_BUDGET_EXCEEDED',
          false,
        )
      }

      await deps.navigate({
        to: '/$locale/search',
        params: { locale },
        search: effective,
      })
      await Promise.resolve()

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
