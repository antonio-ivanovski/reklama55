import {
  normalizeRangeFilterValue,
  parseFilterNumber,
  type FilterControl,
  type FilterOption,
  type FilterSchema,
  type RangeFilterControl,
  type SelectFilterControl,
} from '#/lib/filters'
import { foldText } from '#/lib/search-text'

import { ToolError } from './format'

export type FilterResolutionErrorCode = 'FILTER_UNKNOWN' | 'FILTER_DEPENDS_ON_PARENT'

export interface FilterResolutionError {
  error: string
  code: FilterResolutionErrorCode
  retryable: boolean
}

export type ResolveFilterValuesResult =
  | { ok: true; filters: Record<string, string> }
  | { ok: false; error: FilterResolutionError }

type RequestedFilter = { control: FilterControl; key: string; rawKey: string; rawValue: string }
type AttributeRef = { control: FilterControl; key: string }
type ParentRef = { label: string; value: string }

const RANGE_SUFFIX = /^(.+)_(min|max|from|to)$/i

function fail(message: string, code: FilterResolutionErrorCode = 'FILTER_UNKNOWN'): never {
  throw new ToolError(message, { code, retryable: false })
}

const controlLabel = (control: FilterControl) => control.labelEn ?? control.label
const controlKeys = (control: FilterControl) =>
  control.kind === 'range' ? [control.fromKey, control.toKey] : [control.key]
const optionLabel = (option: FilterOption) => option.labelEn ?? option.label

function optionSample(options: readonly FilterOption[]): string {
  const sample = options
    .slice(0, 4)
    .map((option) => `${optionLabel(option)} (${option.value})`)
    .join(', ')
  return sample ? ` Valid options: ${sample}.` : ''
}

const matchesParent = (option: FilterOption, parent: ParentRef | null) =>
  !parent || !option.parentValue || option.parentValue === parent.value

function findByKey(schema: FilterSchema, needle: string): AttributeRef | null {
  const key = needle.trim().toLowerCase().replace(/_min$/, '_from').replace(/_max$/, '_to')
  for (const control of schema.controls) {
    for (const candidate of controlKeys(control)) {
      if (candidate.toLowerCase() === key) return { control, key: candidate }
    }
  }
  return null
}

function textMatches(label: string, labelEn: string | undefined, folded: string): boolean {
  return foldText(label) === folded || (labelEn !== undefined && foldText(labelEn) === folded)
}

function labelMatches(control: FilterControl, folded: string): boolean {
  return control.kind !== 'unknown' && textMatches(control.label, control.labelEn, folded)
}

function unknownAttribute(schema: FilterSchema, rawKey: string, categoryLabel: string): never {
  const available = schema.controls.flatMap(controlKeys).slice(0, 6).join(', ')
  const message = `Filter '${rawKey}' is not available for ${categoryLabel}. Call get_filter_options to list valid filters.${available ? ` Available keys: ${available}.` : ''}`
  return fail(message)
}

function resolveAttribute(schema: FilterSchema, raw: string, category: string): AttributeRef {
  if (!raw.trim()) fail('Filter key cannot be empty; call get_filter_options.')
  const byKey = findByKey(schema, raw)
  if (byKey) return byKey
  const folded = foldText(raw)
  const byLabel = schema.controls.filter((control) => labelMatches(control, folded))
  if (byLabel.length > 1) {
    const candidates = byLabel.flatMap(controlKeys).join(', ')
    fail(`Filter '${raw}' matches multiple controls: ${candidates}. Use a control key.`)
  }
  const labelled = byLabel[0]
  if (labelled) {
    if (labelled.kind === 'range') {
      const message = `Filter '${raw}' is a range; use '${raw}_min'/'${raw}_max' or '${labelled.fromKey}'/'${labelled.toKey}'.`
      fail(message)
    }
    return { control: labelled, key: labelled.key }
  }
  const [, base, bound] = raw.trim().match(RANGE_SUFFIX) ?? []
  if (!base || !bound) return unknownAttribute(schema, raw, category)
  const baseFolded = foldText(base)
  const ranges = schema.controls.flatMap((control) =>
    control.kind === 'range' && labelMatches(control, baseFolded) ? [control] : [],
  )
  if (ranges.length > 1) {
    const candidates = ranges.map((control) => control.fromKey).join(', ')
    fail(`Filter '${raw}' matches multiple range controls: ${candidates}. Use a control key.`)
  }
  const range = ranges[0]
  if (!range) return unknownAttribute(schema, raw, category)
  return { control: range, key: /^(min|from)$/i.test(bound) ? range.fromKey : range.toKey }
}

function failWrongParent(control: SelectFilterControl, rawValue: string, parent: ParentRef): never {
  const valid = control.options.filter((option) => matchesParent(option, parent))
  const message = `Filter '${controlLabel(control)}' option '${rawValue}' does not match the chosen ${parent.label}.${optionSample(valid)} Call get_filter_options with control '${control.key}' and parent_value '${parent.value}'.`
  return fail(message)
}

function resolveSelectOption(
  control: SelectFilterControl,
  rawValue: string,
  parent: ParentRef | null,
): FilterOption {
  const byValue = control.options.find((option) => option.value === rawValue)
  if (byValue) {
    if (parent && !matchesParent(byValue, parent)) failWrongParent(control, rawValue, parent)
    return byValue
  }
  const folded = foldText(rawValue)
  const byLabel = control.options.filter((option) =>
    textMatches(option.label, option.labelEn, folded),
  )
  const matches = byLabel.filter((option) => matchesParent(option, parent))
  if (matches.length === 1 && matches[0]) return matches[0]
  if (matches.length > 1) {
    const message = `Filter '${controlLabel(control)}' value '${rawValue}' is ambiguous.${optionSample(matches)} Use an option value.`
    fail(message)
  }
  if (parent && byLabel.length > 0) failWrongParent(control, rawValue, parent)
  const valid = control.options.filter((option) => matchesParent(option, parent))
  const scope = parent ? ` for the chosen ${parent.label} (${parent.value})` : ''
  const message = `Filter '${controlLabel(control)}' has no option '${rawValue}'${scope}.${optionSample(valid)} Call get_filter_options for control '${control.key}'.`
  return fail(message)
}

export function resolveFilterValues(
  schema: FilterSchema,
  rawFilters: Record<string, string | number>,
  categoryLabel = 'this category',
): ResolveFilterValuesResult {
  try {
    const entries = Object.entries(rawFilters)
    if (entries.length === 0) return { ok: true, filters: {} }
    if (schema.controls.length === 0) {
      const message = `Filters are not available for ${categoryLabel}. Omit filters or choose a different category. Call get_filter_options to list valid filters.`
      fail(message)
    }
    const requested = new Map<string, RequestedFilter>()
    for (const [rawKey, rawValue] of entries) {
      const attribute = resolveAttribute(schema, rawKey, categoryLabel)
      if (requested.has(attribute.key)) fail(`Filter '${attribute.key}' given more than once.`)
      const value = String(rawValue).trim()
      if (!value) fail(`Filter '${attribute.key}' needs a value. Call get_filter_options.`)
      requested.set(attribute.key, { ...attribute, rawKey, rawValue: value })
    }
    const resolvedOptions = new Map<string, FilterOption>()
    const resolving = new Set<string>()

    function resolveSelect(control: SelectFilterControl, rawValue: string): FilterOption {
      const cached = resolvedOptions.get(control.key)
      if (cached) return cached
      if (resolving.has(control.key)) fail(`Circular dependency on '${control.key}'.`)
      resolving.add(control.key)
      let parent: ParentRef | null = null
      if (control.dependsOn) {
        const parentControl = schema.controls.find(
          (item) => item.kind === 'select' && item.key === control.dependsOn,
        )
        if (!parentControl || parentControl.kind !== 'select') {
          fail(`Filter '${controlLabel(control)}' depends on unavailable '${control.dependsOn}'.`)
        }
        const parentLabel = controlLabel(parentControl)
        const parentRequest = requested.get(parentControl.key)
        if (!parentRequest) {
          const message = `The '${controlLabel(control)}' filter depends on '${parentLabel}'. Set the '${parentLabel}' filter first.`
          fail(message, 'FILTER_DEPENDS_ON_PARENT')
        }
        const parentValue = resolveSelect(parentControl, parentRequest.rawValue).value
        parent = { label: parentLabel, value: parentValue }
      }
      const option = resolveSelectOption(control, rawValue, parent)
      resolvedOptions.set(control.key, option)
      resolving.delete(control.key)
      return option
    }

    const resolved = new Map<string, string>()
    const ranges = new Map<RangeFilterControl, { from?: string; to?: string }>()
    for (const { control, key, rawValue } of requested.values()) {
      if (control.kind === 'select') {
        resolved.set(control.key, resolveSelect(control, rawValue).value)
        continue
      }
      const normalized = normalizeRangeFilterValue(rawValue)
      if (normalized === null) fail(`Invalid numeric value '${rawValue}' for '${key}'.`)
      if (control.kind === 'range') {
        const group = ranges.get(control) ?? {}
        if (key === control.fromKey) group.from = normalized
        else group.to = normalized
        ranges.set(control, group)
      } else {
        resolved.set(control.key, normalized)
      }
    }
    for (const [control, { from, to }] of ranges) {
      const min = from !== undefined ? parseFilterNumber(from) : null
      const max = to !== undefined ? parseFilterNumber(to) : null
      if (min !== null && max !== null && min > max) {
        const message = `Filter '${controlLabel(control)}' has ${control.fromKey} (${from}) greater than ${control.toKey} (${to}). Swap or correct the bounds.`
        fail(message)
      }
      if (from !== undefined) resolved.set(control.fromKey, from)
      if (to !== undefined) resolved.set(control.toKey, to)
    }
    const sorted = [...resolved.entries()].toSorted(([a], [b]) => a.localeCompare(b))
    return { ok: true, filters: Object.fromEntries(sorted) }
  } catch (error) {
    if (!(error instanceof ToolError)) throw error
    const code = error.code === 'FILTER_DEPENDS_ON_PARENT' ? error.code : 'FILTER_UNKNOWN'
    return { ok: false, error: { error: error.message, code, retryable: error.retryable } }
  }
}
