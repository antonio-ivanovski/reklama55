import { z } from 'zod'

import type { ToolContext } from '#/lib/agent/define-tool'
import { defineTool } from '#/lib/agent/define-tool'
import {
  OUTPUT_BUDGET,
  ToolError,
  measureOutput,
  toolError,
  truncateText,
} from '#/lib/agent/format'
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
import { parseNumericAmount } from '#/lib/money'
import { buildSearchQueryString, type SearchUrlState } from '#/lib/search-params'
import { MKD_PER_EUR, applySmartQuery, cleanSearchState, parseSmartQuery } from '#/lib/smart-search'
import { toPlainLine } from '#/lib/text'

import {
  SEARCH_ITEMS_PAGE_SIZE,
  adCategoryLabel,
  clampPriceValue,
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
    .describe(
      'Free-text keywords as the user said them; leave out category, place, and budget when supplied in their own fields.',
    )
    .optional(),
  category: z
    .string()
    .describe(
      "Listing category name or id as the user said it (e.g. 'cars', 'apartments', '24'); the app resolves aliases and bilingual forms.",
    )
    .optional(),
  city: z
    .string()
    .describe(
      "City name or id as the user said it (e.g. 'Skopje', 'Скопје', '1'); the app resolves bilingual spellings.",
    )
    .optional(),
  price_min: z
    .string()
    .describe(
      "Minimum price as phrased, with currency if given (e.g. 'from 5000 evra', 'над 30000 денари'); the app parses currency.",
    )
    .optional(),
  price_max: z
    .string()
    .describe(
      "Maximum price as phrased, with currency if given (e.g. 'under 10000 evra', 'до 30000 денари'); the app parses currency.",
    )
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
    .describe(
      'Result page to show, starting at 1; each search page holds 45 listings and the tool returns up to 8 compact items.',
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
  total_count: z.number().int().describe('Total listings matching the applied search'),
  page: z.number().int().describe('Current search results page, starting at 1'),
  page_size: z.number().int().describe('Maximum compact listings returned per response'),
  total_pages: z.number().int().describe('Total result pages available for this search'),
  items: z.array(searchOutputItem),
  applied: searchApplied,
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

interface PriceParseInput {
  raw: string
  kind: 'min' | 'max'
  taxonomy: Taxonomy
}

const BARE_PRICE_RE =
  /^(?:(€|eur(?:o|s)?|evra|евра|евро|mkd|denari|денари|den|ден)\s*)?([+-]?\d[\d\s.,]*(?:\s*[kK])?)(?:\s*(€|eur(?:o|s)?|evra|евра|евро|mkd|denari|денари|den|ден))?$/iu

function currencyTokenIsMkd(token: string | undefined): boolean {
  if (!token) return false
  return ['mkd', 'den', 'denari', 'ден', 'денари'].includes(token.trim().toLowerCase())
}

/**
 * Parses a price bound from raw user phrasing (smart search handles currency and
 * cues); falls back to a plain number in euros, with optional `k` shorthand.
 */
export function parsePriceBound({ raw, kind, taxonomy }: PriceParseInput): number | null {
  const text = raw.trim()
  if (!text) return null
  const parsed = parseSmartQuery(text, taxonomy)
  const smartValue = kind === 'min' ? parsed.priceFrom : parsed.priceTo
  if (smartValue !== null && smartValue > 0) return clampPriceValue(smartValue)

  const bare = BARE_PRICE_RE.exec(text)
  if (!bare) return null
  const leadingCurrency = bare[1]
  const rawNumber = (bare[2] ?? '').trim()
  const trailingCurrency = bare[3]
  if (!rawNumber) return null
  const hasK = /[kK]$/u.test(rawNumber)
  const numberText = rawNumber.replace(/\s*[kK]$/u, '')
  const amount = parseNumericAmount(numberText)
  if (amount === null || amount <= 0) return null
  const withMultiplier = hasK ? amount * 1000 : amount
  const currency = leadingCurrency ?? trailingCurrency
  const euros = currencyTokenIsMkd(currency)
    ? Math.round(withMultiplier / MKD_PER_EUR)
    : Math.round(withMultiplier)
  return euros > 0 ? clampPriceValue(euros) : null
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

function compactSearchItem(ad: AdSummary, locale: Locale, includeSpecs: boolean): SearchOutputItem {
  const item: SearchOutputItem = {
    id: ad.id,
    title: truncateText(toPlainLine(ad.title), 60),
    price: truncateText(formatPrice(ad.price, locale), 16),
    location: truncateText(toPlainLine(ad.cityName ?? ''), 30),
    category: truncateText(toPlainLine(adCategoryLabel(ad, locale)), 24),
  }
  if (includeSpecs) {
    const specs = truncateText(
      ad.specs
        .slice(0, 3)
        .map((spec) => toPlainLine(spec))
        .filter(Boolean)
        .join(' · '),
      48,
    )
    if (specs) item.specs = specs
  }
  return item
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
      "Finds listings matching the user's request and updates the visible search results. Use when the user wants to search, browse, narrow, or broaden listings by description, listing type, location, budget, or type-specific criteria; also use to fetch more results. Results include listing ids for opening, saving, or comparing.",
    input: searchAdsInput,
    output: searchAdsOutput,
    annotations: { untrustedContentHint: true },
    execute: async (input, context) => {
      const query = (input.query ?? '').trim()
      const rawCategory = (input.category ?? '').trim()
      const rawCity = (input.city ?? '').trim()
      const rawPriceMin = (input.price_min ?? '').trim()
      const rawPriceMax = (input.price_max ?? '').trim()
      const filterInput = input.filters ?? {}
      const hasFilterInput = Object.keys(filterInput).length > 0
      const sort: SearchSort = input.sort === 'price_asc' ? 'price_asc' : 'newest'
      const requestedPage = input.page ?? 1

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

      let priceFrom: number | undefined
      if (rawPriceMin) {
        const parsed = parsePriceBound({ raw: rawPriceMin, kind: 'min', taxonomy })
        if (parsed === null) {
          throw toolError(
            `price_min '${truncateText(rawPriceMin, 60)}' could not be parsed. Try phrasing like 'from 5000 evra' or a number in euros.`,
            'PRICE_INVALID',
            false,
          )
        }
        priceFrom = parsed
      }

      let priceTo: number | undefined
      if (rawPriceMax) {
        const parsed = parsePriceBound({ raw: rawPriceMax, kind: 'max', taxonomy })
        if (parsed === null) {
          throw toolError(
            `price_max '${truncateText(rawPriceMax, 60)}' could not be parsed. Try phrasing like 'under 10000 evra' or a number in euros.`,
            'PRICE_INVALID',
            false,
          )
        }
        priceTo = parsed
      }

      const baseState: SearchUrlState = {}
      if (query) baseState.q = query
      if (resolvedCategoryId !== undefined) baseState.cat = resolvedCategoryId
      if (resolvedCityId !== undefined) baseState.city = resolvedCityId
      if (priceFrom !== undefined) baseState.priceFrom = priceFrom
      if (priceTo !== undefined) baseState.priceTo = priceTo
      if (sort === 'price_asc') baseState.sort = 'price_asc'
      if (requestedPage > 1) baseState.page = requestedPage

      const smartBase = applySmartQuery(baseState, taxonomy)
      const effectiveCategoryId = smartBase.cat
      const effectiveCategory =
        effectiveCategoryId !== undefined ? findCategory(taxonomy, effectiveCategoryId) : undefined
      const categoryName = effectiveCategory
        ? categoryOptionLabel(locale, effectiveCategory)
        : (resolvedCategoryLabel ?? 'this category')

      const hasCriterion =
        Boolean(smartBase.q) ||
        effectiveCategoryId !== undefined ||
        smartBase.city !== undefined ||
        smartBase.priceFrom !== undefined ||
        smartBase.priceTo !== undefined ||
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

      const requestState: SearchUrlState = { ...smartBase }
      for (const [key, value] of Object.entries(resolvedFilters)) {
        Reflect.set(requestState, key, value)
      }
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
      const sourceAds = data.result.items.slice(0, SEARCH_ITEMS_PAGE_SIZE)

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
        const payload: SearchAdsOutput = {
          total_count: data.result.total,
          page: effectivePage,
          page_size: pageSize,
          total_pages: data.result.totalPages,
          items: sourceAds
            .slice(0, itemCount)
            .map((ad) => compactSearchItem(ad, locale, includeSpecs)),
          applied: appliedCopy,
          url,
        }
        if (includeSuggestions && suggestions) payload.suggestions = suggestions
        return payload
      }

      let payload = buildPayload(
        sourceAds.length,
        SEARCH_ITEMS_PAGE_SIZE,
        true,
        applied.filters,
        true,
      )
      if (measureOutput(payload) > OUTPUT_BUDGET) {
        let itemCount = sourceAds.length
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
