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
import type { Locale, Taxonomy } from '#/lib/domain'
import {
  filterControlLabel,
  filterOptionLabel,
  quickRangePresets,
  type FilterControl,
  type FilterOption,
  type FilterSchema,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { foldText, matchesFoldedQuery } from '#/lib/search-text'

import {
  FILTER_OPTION_PAGE_SIZE,
  findCategory,
  resolveCategory,
  resolveSelectOption,
} from './shared'

const getFilterOptionsInput = z.object({
  category: z
    .string()
    .describe(
      'Listing category name or id; defaults to the category of the current search results.',
    )
    .optional(),
  control: z
    .string()
    .describe('Filter key or label from the control list; omit to list available filters first.')
    .optional(),
  parent_value: z
    .string()
    .describe(
      'Parent filter option value or label when the chosen filter depends on another, such as choosing a brand before a model.',
    )
    .optional(),
  option_query: z
    .string()
    .describe("Optional text to match against option labels when listing a filter's choices.")
    .optional(),
  page: z
    .number()
    .int()
    .min(1)
    .describe('Choices page to show when a filter is selected; defaults to 1.')
    .optional(),
})

const controlSummary = z.object({
  key: z
    .string()
    .describe('Filter key passed in search_ads filters for a select control')
    .optional(),
  from_key: z.string().describe('Range lower-bound key passed in search_ads filters').optional(),
  to_key: z.string().describe('Range upper-bound key passed in search_ads filters').optional(),
  label: z.string().describe('Filter label'),
  kind: z.enum(['select', 'range', 'unknown']).describe('Control kind'),
  options_count: z.number().int().describe('Number of choices for a select control').optional(),
  depends_on: z.string().describe('Key of the parent filter this control depends on').optional(),
  unit: z.string().describe('Unit shown for a range control').optional(),
  presets: z.array(z.string()).describe('Quick value hints for a range control').optional(),
})

const controlOption = z.object({
  value: z.string().describe('Option value passed in search_ads filters'),
  label: z.string().describe('Option label'),
  parent_value: z
    .string()
    .describe('Required parent option value for dependent choices')
    .optional(),
})

const controlDetail = z.object({
  key: z.string().describe('Filter key for a select control').optional(),
  from_key: z.string().describe('Range lower-bound key for a range control').optional(),
  to_key: z.string().describe('Range upper-bound key for a range control').optional(),
  label: z.string().describe('Filter label'),
  kind: z.enum(['select', 'range', 'unknown']).describe('Control kind'),
  unit: z.string().describe('Unit for a range control').optional(),
  presets: z.array(z.string()).describe('Quick value hints for a range control').optional(),
  depends_on: z.string().describe('Key of the parent filter this control depends on').optional(),
  options: z.array(controlOption).describe('Choices for a select control on this page').optional(),
})

const controlsListOutput = z.object({
  category: z.string().describe('Resolved category label').optional(),
  category_id: z.number().int().describe('Resolved category id'),
  controls: z
    .array(controlSummary)
    .describe('Available controls for the category, capped for length'),
  total_controls: z.number().int().describe('Total number of controls available for the category'),
  truncated: z.boolean().describe('True when the controls list omits controls').optional(),
})

const controlOptionsOutput = z.object({
  category_id: z.number().int().describe('Resolved category id'),
  control: controlDetail,
  page: z.number().int().describe('Current choices page, starting at 1'),
  page_size: z.number().int().describe('Maximum choices included per page'),
  total_count: z.number().int().describe('Total matching choices'),
  total_pages: z.number().int().describe('Total choice pages'),
})

const getFilterOptionsOutput = z.union([controlsListOutput, controlOptionsOutput])

type ControlSummary = z.infer<typeof controlSummary>
type ControlDetail = z.infer<typeof controlDetail>
type ControlOption = z.infer<typeof controlOption>
type ControlsListOutput = z.infer<typeof controlsListOutput>
type ControlOptionsOutput = z.infer<typeof controlOptionsOutput>

export interface GetFilterOptionsToolDeps {
  locale: Locale
  taxonomy: Taxonomy
  activeCategoryId: number | null
  activeFilterSchema: FilterSchema | null
  getFilterSchema: (catId: number, context: ToolContext) => Promise<FilterSchema>
}

function localizedControlLabel(control: FilterControl, locale: Locale): string {
  return filterControlLabel(control, locale).text
}

function localizedOptionLabel(option: FilterOption, locale: Locale): string {
  return filterOptionLabel(option, locale).text
}

function rangePresets(control: RangeFilterControl, locale: Locale, limit: number): string[] {
  if (limit <= 0) return []
  const quick = quickRangePresets(control, locale).map((preset) => truncateText(preset.label, 20))
  if (quick.length > 0) return quick.slice(0, limit)
  return control.presets
    .slice(0, limit)
    .map((preset) =>
      truncateText(locale === 'en' && preset.labelEn ? preset.labelEn : preset.label, 20),
    )
    .filter(Boolean)
}

function controlSummaryFrom(control: FilterControl, locale: Locale): ControlSummary {
  const label = truncateText(localizedControlLabel(control, locale), 60)
  if (control.kind === 'select') {
    const summary: ControlSummary = {
      key: control.key,
      label,
      kind: 'select',
      options_count: control.options.length,
    }
    if (control.dependsOn) summary.depends_on = control.dependsOn
    return summary
  }
  if (control.kind === 'range') {
    const presets = rangePresets(control, locale, 4)
    const summary: ControlSummary = {
      from_key: control.fromKey,
      to_key: control.toKey,
      label,
      kind: 'range',
    }
    if (control.unit) summary.unit = truncateText(control.unit, 12)
    if (presets.length > 0) summary.presets = presets
    return summary
  }
  return { key: control.key, label, kind: 'unknown' }
}

function findControlByQuery(
  schema: FilterSchema,
  raw: string,
  locale: Locale,
): FilterControl | undefined {
  const folded = foldText(raw)
  if (!folded) return undefined
  return schema.controls.find((control) => {
    const keys = control.kind === 'range' ? [control.fromKey, control.toKey] : [control.key]
    if (keys.some((key) => foldText(key) === folded)) return true
    const labels = [control.label, control.labelEn ?? '', localizedControlLabel(control, locale)]
    return labels.some((label) => label.length > 0 && foldText(label) === folded)
  })
}

export function createGetFilterOptionsTool(deps: GetFilterOptionsToolDeps) {
  const { locale } = deps
  return defineTool({
    name: 'get_filter_options',
    description:
      'Shows which refinements are available for a listing section and the choices inside one refinement. Use when the user asks what filters exist, needs help choosing a value such as a brand or model, or wants to narrow results in the current section.',
    input: getFilterOptionsInput,
    output: getFilterOptionsOutput,
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    execute: async (input, context) => {
      const rawCategory = (input.category ?? '').trim()
      let categoryId: number
      let categoryName: string
      if (rawCategory) {
        const category = resolveCategory(rawCategory, deps.taxonomy)
        if (!category) {
          throw toolError(
            `Category '${truncateText(rawCategory, 60)}' was not found. Try a category name or id from the taxonomy.`,
            'CATEGORY_NOT_FOUND',
            false,
          )
        }
        categoryId = category.id
        categoryName = categoryOptionLabel(locale, category)
      } else {
        if (deps.activeCategoryId === null) {
          throw toolError(
            'Choose a listing category first or pass a category name or id.',
            'CATEGORY_REQUIRED',
            false,
          )
        }
        categoryId = deps.activeCategoryId
        const category = findCategory(deps.taxonomy, categoryId)
        categoryName = category ? categoryOptionLabel(locale, category) : `#${categoryId}`
      }

      let schema: FilterSchema
      if (
        deps.activeFilterSchema &&
        deps.activeCategoryId === categoryId &&
        deps.activeFilterSchema.categoryId === categoryId
      ) {
        schema = deps.activeFilterSchema
      } else {
        try {
          schema = await deps.getFilterSchema(categoryId, context)
        } catch (error) {
          if (error instanceof ToolError) throw error
          throw new ToolError('Category filters are temporarily unavailable. Try again shortly.', {
            code: 'FILTERS_UNAVAILABLE',
            retryable: true,
            cause: error,
          })
        }
      }

      const rawControl = (input.control ?? '').trim()
      if (!rawControl) {
        const allSummaries = schema.controls.map((control) => controlSummaryFrom(control, locale))
        const totalControls = allSummaries.length
        const buildList = (controls: ControlSummary[]): ControlsListOutput => ({
          category: truncateText(categoryName, 60),
          category_id: categoryId,
          controls,
          total_controls: totalControls,
          truncated: controls.length < totalControls,
        })
        let included = allSummaries.slice(0, 12)
        let payload: ControlsListOutput = buildList(included)
        while (measureOutput(payload) > OUTPUT_BUDGET && included.length > 0) {
          included = included.slice(0, -1)
          payload = buildList(included)
        }
        if (measureOutput(payload) > OUTPUT_BUDGET) {
          payload = {
            category_id: categoryId,
            controls: [],
            total_controls: totalControls,
            truncated: totalControls > 0,
          }
        }
        return payload
      }

      const control = findControlByQuery(schema, rawControl, locale)
      if (!control) {
        throw toolError(
          `Filter '${truncateText(rawControl, 40)}' is not available for ${categoryName}. Call get_filter_options without a control to list filters.`,
          'FILTER_UNKNOWN',
          false,
        )
      }

      const page = input.page ?? 1
      const label = localizedControlLabel(control, locale)
      const payloadLabel = truncateText(label, 60)

      if (control.kind !== 'select') {
        let detail: ControlDetail
        if (control.kind === 'range') {
          const presets = rangePresets(control, locale, 4)
          detail = {
            from_key: control.fromKey,
            to_key: control.toKey,
            label: payloadLabel,
            kind: 'range',
          }
          if (control.unit) detail.unit = truncateText(control.unit, 12)
          if (presets.length > 0) detail.presets = presets
        } else {
          detail = { key: control.key, label: payloadLabel, kind: 'unknown' }
        }
        return {
          category_id: categoryId,
          control: detail,
          page,
          page_size: FILTER_OPTION_PAGE_SIZE,
          total_count: 0,
          total_pages: 0,
        }
      }

      const select = control
      let options = select.options
      if (select.dependsOn) {
        const parentControl = schema.controls.find(
          (item): item is SelectFilterControl =>
            item.kind === 'select' && item.key === select.dependsOn,
        )
        if (!parentControl) {
          throw toolError(
            `The '${label}' filter depends on '${select.dependsOn}', which is not available for ${categoryName}. Call get_filter_options to list valid filters.`,
            'FILTER_UNKNOWN',
            false,
          )
        }
        const parentLabel = localizedControlLabel(parentControl, locale)
        const parentRaw = (input.parent_value ?? '').trim()
        if (!parentRaw) {
          throw toolError(
            `The '${label}' filter depends on '${parentLabel}'. Fetch options for the '${parentLabel}' control first, then choose a ${parentLabel.toLowerCase()} before listing ${label.toLowerCase()}s.`,
            'FILTER_DEPENDS_ON_PARENT',
            false,
          )
        }
        const parentOption = resolveSelectOption(parentControl, parentRaw)
        if (!parentOption) {
          const samples = parentControl.options
            .slice(0, 4)
            .map((option) => `${localizedOptionLabel(option, locale)} (${option.value})`)
            .join(', ')
          throw toolError(
            `'${truncateText(parentRaw, 40)}' is not a valid ${parentLabel} option. Call get_filter_options with control '${parentControl.key}' to list ${parentLabel} choices.${samples ? ` For example: ${samples}.` : ''}`,
            'FILTER_UNKNOWN',
            false,
          )
        }
        const parentValue = parentOption.value
        options = options.filter(
          (option) => !option.parentValue || option.parentValue === parentValue,
        )
      } else if ((input.parent_value ?? '').trim()) {
        throw toolError(
          `The '${label}' filter does not depend on another filter. Omit parent_value and try again.`,
          'INVALID_INPUT',
          false,
        )
      }

      const rawOptionQuery = (input.option_query ?? '').trim()
      if (rawOptionQuery) {
        const foldedQuery = foldText(rawOptionQuery)
        if (foldedQuery) {
          options = options.filter((option) =>
            matchesFoldedQuery(foldText(`${option.label} ${option.labelEn ?? ''}`), rawOptionQuery),
          )
        }
      }

      const totalCount = options.length
      const totalPages = totalCount === 0 ? 0 : Math.ceil(totalCount / FILTER_OPTION_PAGE_SIZE)
      const maxPage = Math.max(1, totalPages)
      if (page > maxPage) {
        throw toolError(
          `Page ${page} is beyond the ${totalPages} available option page(s).`,
          'FILTER_PAGE_OUT_OF_RANGE',
          false,
        )
      }
      const start = (page - 1) * FILTER_OPTION_PAGE_SIZE
      const pageOptionsSource = options.slice(start, start + FILTER_OPTION_PAGE_SIZE)

      const buildOptionsPayload = (
        labelCap: number,
        optionLabelCap: number,
      ): ControlOptionsOutput => {
        const detail: ControlDetail = {
          key: select.key,
          label: truncateText(label, labelCap),
          kind: 'select',
        }
        if (select.dependsOn) detail.depends_on = select.dependsOn
        detail.options = pageOptionsSource.map((option) => {
          const entry: ControlOption = {
            value: option.value,
            label: truncateText(localizedOptionLabel(option, locale), optionLabelCap),
          }
          if (select.dependsOn && option.parentValue !== undefined) {
            entry.parent_value = option.parentValue
          }
          return entry
        })
        return {
          category_id: categoryId,
          control: detail,
          page,
          page_size: FILTER_OPTION_PAGE_SIZE,
          total_count: totalCount,
          total_pages: totalPages,
        }
      }

      let optionsPayload = buildOptionsPayload(60, 70)
      if (measureOutput(optionsPayload) > OUTPUT_BUDGET) {
        optionsPayload = buildOptionsPayload(50, 50)
      }
      if (measureOutput(optionsPayload) > OUTPUT_BUDGET) {
        optionsPayload = buildOptionsPayload(40, 36)
      }
      if (measureOutput(optionsPayload) > OUTPUT_BUDGET) {
        optionsPayload = buildOptionsPayload(30, 24)
      }
      if (measureOutput(optionsPayload) > OUTPUT_BUDGET) {
        throw toolError(
          'Filter choices are too large to return. Use option_query to narrow the choices.',
          'OUTPUT_BUDGET_EXCEEDED',
          false,
        )
      }
      return optionsPayload
    },
  })
}
