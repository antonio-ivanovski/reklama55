import type { Locale } from './domain'
import { formatNumber } from './format'
import { parseNumericAmount } from './money'
import { primaryFilterKeys, sortFilterControlEntries, sortFilterOptions } from './ordering'
import {
  FILTER_KEY_PATTERN,
  FILTER_VALUE_PATTERN,
  extractFilters,
  type SearchUrlState,
} from './search-params'
import { lookupEnglishLabel } from './taxonomy-i18n.en'
import { toPlainLine } from './text'

export type FilterGroup = 'primary' | 'more'

export interface FilterOption {
  value: string
  label: string
  labelEn?: string
  parentValue?: string
}

export interface SelectFilterControl {
  kind: 'select'
  key: string
  propertyId: number
  label: string
  labelEn?: string
  /** Upstream ignores repeated/comma-separated values, so selects stay single-choice. */
  multiple: boolean
  options: FilterOption[]
  dependsOn?: string
  display: 'chips' | 'combobox'
  group: FilterGroup
}

export interface RangePreset {
  label: string
  labelEn?: string
  value: number
}

export interface RangeFilterControl {
  kind: 'range'
  fromKey: string
  toKey: string
  propertyId: number
  label: string
  labelEn?: string
  unit?: string
  presets: RangePreset[]
  group: FilterGroup
}

export interface UnknownFilterControl {
  kind: 'unknown'
  key: string
  propertyId: number | null
  label: string
  labelEn?: string
  group: FilterGroup
}

export type FilterControl = SelectFilterControl | RangeFilterControl | UnknownFilterControl

export interface FilterSchema {
  categoryId: number
  controls: FilterControl[]
}

/** Only independent selects can be applied directly from the results rail. */
export function bodyTypeFilter(schema: FilterSchema) {
  return schema.controls.find(
    (control): control is SelectFilterControl =>
      control.kind === 'select' &&
      !control.dependsOn &&
      control.options.length > 0 &&
      /каросериј|\bbody\b/i.test(`${control.label} ${control.labelEn ?? ''}`),
  )
}

export function filterControlKey(control: FilterControl): string {
  return control.kind === 'range' ? control.fromKey : control.key
}

const BRAND_CONTROL_LABEL_PATTERN = /марка|бренд|производител|\b(?:brand|make|manufacturer)\b/i

/** Brand/manufacturer select controls that can pair with a dependent model. */
export function isBrandFilter(control: { label: string; labelEn?: string }): boolean {
  return BRAND_CONTROL_LABEL_PATTERN.test(`${control.label} ${control.labelEn ?? ''}`)
}

export interface IdentityPair {
  brand: SelectFilterControl
  model: SelectFilterControl
}

/**
 * Brand-like controls (plus their dependent model when present) represented
 * above the common filters. Derived from schema dependencies, never hardcoded
 * per category.
 */
export function identityControlKeys(schema: FilterSchema | null): ReadonlySet<string> {
  const keys = new Set<string>()
  if (!schema) return keys
  const selects = schema.controls.filter(
    (control): control is SelectFilterControl => control.kind === 'select',
  )
  for (const brand of selects) {
    if (brand.dependsOn || brand.options.length === 0 || !isBrandFilter(brand)) continue
    keys.add(brand.key)
    const dependents = selects.filter((control) => control.dependsOn === brand.key)
    if (dependents.length === 1 && dependents[0]) keys.add(dependents[0].key)
  }
  return keys
}

/**
 * Brand + dependent model pair presented as one composed control above the
 * common filters. Derived from schema dependencies, never hardcoded per category.
 */
export function identityPairForSchema(schema: FilterSchema | null): IdentityPair | null {
  if (!schema) return null
  const selects = schema.controls.filter(
    (control): control is SelectFilterControl => control.kind === 'select',
  )
  for (const brand of selects) {
    if (brand.dependsOn || brand.options.length === 0 || !isBrandFilter(brand)) continue
    const dependents = selects.filter((control) => control.dependsOn === brand.key)
    const model = dependents[0]
    if (dependents.length === 1 && model && model.options.length > 0) return { brand, model }
  }
  return null
}

export interface RawFilterItem {
  title: string | null
  value: string | null
  parentId: number | null
  rank: number | null
}

export interface RawFilterControl {
  controlID: string | null
  title: string | null
  searchControlType: number | null
  multiple: boolean | null
  rank: number | null
  items: RawFilterItem[]
}

const PLACEHOLDER_TITLE = /^(?:о|o)дберете|^изберете/i
const OPTION_VALUE_PATTERN = /^-?\d{1,9}$/
const RANGE_KEY_PATTERN = /^f(\d{1,6})_(from|to)$/

function cleanLabel(value: string | null | undefined): string {
  return toPlainLine(value ?? '')
}

function stripBoundWord(label: string): string {
  const stripped = label
    .replace(/\s+(?:од|до|from|to)$/i, '')
    .replace(/^(?:од|до|from|to)\s+/i, '')
    .trim()
  return stripped || label
}

function normalizeUnit(raw: string): string {
  const unit = raw.trim()
  const lower = unit.toLowerCase()
  if (['m²', 'm2', 'м²', 'sqm', 'sq m', 'квадрати', 'квадратни метри'].includes(lower)) return 'm²'
  if (['km', 'км'].includes(lower)) return 'km'
  if (['kw', 'кв'].includes(lower)) return 'kW'
  if (['€', 'eur', 'euro', 'евра'].includes(lower)) return '€'
  return unit
}

function extractRangeLabel(rawTitle: string): { label: string; unit?: string } {
  const base = stripBoundWord(cleanLabel(rawTitle))
  const match = base.match(/\(([^)]+)\)\s*$/)
  if (match) {
    const unit = match[1] ?? ''
    const name = base.slice(0, match.index).trim()
    if (name) return { label: name, unit: normalizeUnit(unit) }
  }
  if (/километр|mileage/i.test(base) || /\b(?:km|км)\b/i.test(base))
    return { label: base, unit: 'km' }
  if (/\bkw\b/i.test(base)) return { label: base, unit: 'kW' }
  return { label: base }
}

function normalizeRawOptions(
  items: RawFilterItem[],
  context: { categoryId: number; key: string; label: string },
): FilterOption[] {
  const indexed = items.map((item, index) => ({ item, index }))
  indexed.sort((a, b) => {
    const rankA = a.item.rank ?? a.index
    const rankB = b.item.rank ?? b.index
    return rankA - rankB || a.index - b.index
  })
  const options: FilterOption[] = []
  const seen = new Set<string>()
  for (const { item } of indexed) {
    const value = (item.value ?? '').trim()
    if (!value || value === '0' || !OPTION_VALUE_PATTERN.test(value)) continue
    const label = cleanLabel(item.title)
    if (!label || PLACEHOLDER_TITLE.test(label)) continue
    if (seen.has(value)) continue
    seen.add(value)
    const parentRaw = item.parentId
    const parentValue = parentRaw != null && parentRaw > 0 ? String(parentRaw) : undefined
    options.push({
      value,
      label,
      ...(lookupEnglishLabel(label) ? { labelEn: lookupEnglishLabel(label) ?? undefined } : {}),
      ...(parentValue ? { parentValue } : {}),
    })
  }
  return sortFilterOptions(options, context)
}

function rangePresetsFrom(items: RawFilterItem[]): RangePreset[] {
  const byValue = new Map<number, RangePreset>()
  for (const item of items) {
    const rawValue = (item.value ?? '').trim()
    if (!rawValue || rawValue === '0') continue
    const value = parseNumericAmount(rawValue)
    if (value === null || byValue.has(value)) continue
    const label = cleanLabel(item.title)
    if (!label || PLACEHOLDER_TITLE.test(label)) continue
    const labelEn = lookupEnglishLabel(label)
    byValue.set(value, { label, ...(labelEn ? { labelEn } : {}), value })
  }
  return [...byValue.values()].toSorted((a, b) => a.value - b.value)
}

function propertyIdFromKey(key: string): number | null {
  const match = key.match(/^f(\d{1,6})/)
  return match?.[1] ? Number(match[1]) : null
}

interface PendingControl {
  control: FilterControl
  order: number
}

export function normalizeFilterSchema(
  categoryId: number,
  rawControls: RawFilterControl[],
): FilterSchema {
  if (categoryId <= 0 || rawControls.length === 0) return { categoryId, controls: [] }

  const fromControls = new Map<string, RawFilterControl>()
  const toControls = new Map<string, RawFilterControl>()

  for (const raw of rawControls) {
    const rawKey = (raw.controlID ?? '').trim().toLowerCase()
    const rangeMatch = rawKey.match(RANGE_KEY_PATTERN)
    if (rangeMatch?.[1]) {
      if (rangeMatch[2] === 'from') fromControls.set(rangeMatch[1], raw)
      else toControls.set(rangeMatch[1], raw)
    }
  }

  const pending: PendingControl[] = []
  const consumedFrom = new Set<string>()
  const consumedTo = new Set<string>()
  let order = 0

  for (const raw of rawControls) {
    const rawKey = (raw.controlID ?? '').trim().toLowerCase()
    if (!rawKey) continue
    const rangeMatch = rawKey.match(RANGE_KEY_PATTERN)
    if (rangeMatch?.[1]) {
      const propertyKey = rangeMatch[1]
      if (rangeMatch[2] === 'to' && fromControls.has(propertyKey)) continue
      if (rangeMatch[2] === 'from' && toControls.has(propertyKey)) {
        if (consumedFrom.has(propertyKey)) continue
        consumedFrom.add(propertyKey)
        consumedTo.add(propertyKey)
        const rawFrom = raw
        const rawTo = toControls.get(propertyKey)
        const labelSource = cleanLabel(rawFrom.title) || cleanLabel(rawTo?.title ?? '')
        const { label, unit } = extractRangeLabel(labelSource)
        const labelEn = lookupEnglishLabel(label)
        const presetItems =
          (rawFrom.items.length > 0 ? rawFrom.items : rawTo?.items) ?? rawFrom.items
        pending.push({
          order: order++,
          control: {
            kind: 'range',
            fromKey: `f${propertyKey}_from`,
            toKey: `f${propertyKey}_to`,
            propertyId: Number(propertyKey),
            label,
            ...(labelEn ? { labelEn } : {}),
            ...(unit ? { unit } : {}),
            presets: rangePresetsFrom(presetItems),
            group: 'more',
          },
        })
        continue
      }
    }

    if (!FILTER_KEY_PATTERN.test(rawKey)) continue
    const propertyId = propertyIdFromKey(rawKey)
    if (propertyId == null || propertyId <= 0) continue
    const label = cleanLabel(raw.title)
    if (!label) continue
    const options = normalizeRawOptions(raw.items, { categoryId, key: rawKey, label })

    if (options.length > 0) {
      const labelEn = lookupEnglishLabel(label)
      pending.push({
        order: order++,
        control: {
          kind: 'select',
          key: rawKey,
          propertyId,
          label,
          ...(labelEn ? { labelEn } : {}),
          multiple: false,
          options,
          display: options.length <= 12 ? 'chips' : 'combobox',
          group: 'more',
        },
      })
    } else if (rawKey.match(RANGE_KEY_PATTERN) || raw.searchControlType !== 1) {
      const labelEn = lookupEnglishLabel(label)
      pending.push({
        order: order++,
        control: {
          kind: 'unknown',
          key: rawKey,
          propertyId,
          label,
          ...(labelEn ? { labelEn } : {}),
          group: 'more',
        },
      })
    }
  }

  // Dependencies are derived from option parent references, not hardcoded per category.
  const selectControls = pending
    .map((entry) => entry.control)
    .filter((control): control is SelectFilterControl => control.kind === 'select')
  for (const control of selectControls) {
    const parentValues = new Set<string>()
    for (const option of control.options) {
      if (option.parentValue) parentValues.add(option.parentValue)
    }
    if (parentValues.size === 0) continue
    const matches = selectControls.filter(
      (candidate) =>
        candidate.key !== control.key &&
        candidate.options.some((option) => parentValues.has(option.value)),
    )
    if (matches.length === 1 && matches[0]) control.dependsOn = matches[0].key
  }

  const controlOrderKey = (control: FilterControl): string =>
    control.kind === 'range' ? control.fromKey : control.key
  const ordered = sortFilterControlEntries(categoryId, pending, (entry) =>
    controlOrderKey(entry.control),
  )
  const curatedPrimary = primaryFilterKeys(categoryId)
  const groups = new Map<string, FilterGroup>()
  let standalonePrimaryCount = 0

  for (const entry of ordered) {
    const control = entry.control
    if (control.kind === 'unknown') {
      control.group = 'more'
      continue
    }
    if (control.kind === 'select' && control.dependsOn) {
      const parentGroup =
        groups.get(control.dependsOn) ??
        (curatedPrimary?.has(control.dependsOn) ? 'primary' : 'more')
      control.group = parentGroup
      groups.set(control.key, parentGroup)
      continue
    }
    if (curatedPrimary) {
      const group: FilterGroup = curatedPrimary.has(controlOrderKey(control)) ? 'primary' : 'more'
      control.group = group
      groups.set(controlOrderKey(control), group)
      continue
    }
    // Fallback for uncurated schemas: first 5 standalone non-dependent controls
    // plus all ranges in the primary group; dependents follow their parent.
    const group: FilterGroup =
      control.kind === 'range' || standalonePrimaryCount < 5 ? 'primary' : 'more'
    control.group = group
    if (control.kind === 'select') {
      if (group === 'primary') standalonePrimaryCount += 1
      groups.set(control.key, group)
    }
  }

  return {
    categoryId,
    controls: ordered.map((entry, index) => {
      entry.order = index
      return entry.control
    }),
  }
}

export function filterControlLabel(
  control: { label: string; labelEn?: string },
  locale: Locale,
): { text: string; fallback: boolean } {
  if (locale === 'mk') return { text: control.label, fallback: false }
  return control.labelEn
    ? { text: control.labelEn, fallback: false }
    : { text: control.label, fallback: true }
}

export function filterOptionLabel(
  option: { label: string; labelEn?: string },
  locale: Locale,
): { text: string; fallback: boolean } {
  if (locale === 'mk') return { text: option.label, fallback: false }
  return option.labelEn
    ? { text: option.labelEn, fallback: false }
    : { text: option.label, fallback: true }
}

/** Canonical numeric form for property values; decimal dot becomes upstream-style comma. */
export function normalizeRangeFilterValue(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim()
  if (!trimmed || !FILTER_VALUE_PATTERN.test(trimmed)) return null
  const numeric = Number(trimmed.replace(',', '.'))
  if (!Number.isFinite(numeric)) return null
  if (Number.isInteger(numeric)) return String(numeric)
  return String(Number(numeric.toFixed(3))).replace('.', ',')
}

export function parseFilterNumber(raw: string | null | undefined): number | null {
  if (raw == null) return null
  const trimmed = raw.trim()
  if (!FILTER_VALUE_PATTERN.test(trimmed)) return null
  const numeric = Number(trimmed.replace(',', '.'))
  return Number.isFinite(numeric) ? numeric : null
}

/**
 * Validates URL/draft property filters against the active schema: drops unknown
 * keys, invalid options, stale dependent values and orders range endpoints.
 * Dependents only survive when their parent survives as a valid option.
 */
export function sanitizeFiltersWithSchema(
  filters: Record<string, string>,
  schema: FilterSchema | null,
): Record<string, string> {
  if (!schema || schema.controls.length === 0) return {}
  const clean: Record<string, string> = {}
  const selects: SelectFilterControl[] = []

  for (const control of schema.controls) {
    if (control.kind === 'select') {
      selects.push(control)
      continue
    }
    if (control.kind === 'range') {
      let from = normalizeRangeFilterValue(filters[control.fromKey])
      let to = normalizeRangeFilterValue(filters[control.toKey])
      const fromNumber = from !== null ? parseFilterNumber(from) : null
      const toNumber = to !== null ? parseFilterNumber(to) : null
      if (from !== null && to !== null && fromNumber !== null && toNumber !== null) {
        if (fromNumber > toNumber) {
          const swap = from
          from = to
          to = swap
        }
      }
      if (from !== null) clean[control.fromKey] = from
      if (to !== null) clean[control.toKey] = to
    } else {
      const value = normalizeRangeFilterValue(filters[control.key])
      if (value !== null) clean[control.key] = value
    }
  }

  // Resolve selects iteratively until stable so chains resolve regardless of
  // control order and invalid parents cannot keep dependent orphans alive.
  const settled = new Set<string>()
  let progress = true
  while (progress) {
    progress = false
    for (const control of selects) {
      if (settled.has(control.key)) continue
      const value = filters[control.key]
      if (!value) continue
      const option = control.options.find((item) => item.value === value)
      if (!option) {
        settled.add(control.key)
        continue
      }
      if (control.dependsOn) {
        const parentValue = clean[control.dependsOn]
        if (!parentValue) continue
        if (option.parentValue && option.parentValue !== parentValue) {
          settled.add(control.key)
          continue
        }
      }
      clean[control.key] = value
      settled.add(control.key)
      progress = true
    }
  }

  const ordered: Record<string, string> = {}
  for (const control of schema.controls) {
    if (control.kind === 'range') {
      const from = clean[control.fromKey]
      const to = clean[control.toKey]
      if (from !== undefined) ordered[control.fromKey] = from
      if (to !== undefined) ordered[control.toKey] = to
    } else {
      const value = clean[control.key]
      if (value !== undefined) ordered[control.key] = value
    }
  }
  return ordered
}

export function setDraftFilterValue(
  draft: Record<string, string>,
  schema: FilterSchema | null,
  key: string,
  value: string,
): Record<string, string> {
  const next = { ...draft }
  if (value) next[key] = value
  else delete next[key]
  const controls = schema?.controls ?? []
  let changed = true
  while (changed) {
    changed = false
    for (const control of controls) {
      if (control.kind !== 'select' || !control.dependsOn) continue
      const dependentValue = next[control.key]
      if (!dependentValue) continue
      const parentValue = next[control.dependsOn]
      if (!parentValue) {
        delete next[control.key]
        changed = true
        continue
      }
      const option = control.options.find((item) => item.value === dependentValue)
      if (!option || (option.parentValue && option.parentValue !== parentValue)) {
        delete next[control.key]
        changed = true
      }
    }
  }
  return next
}

export function controlKeyMatches(control: FilterControl, key: string): boolean {
  if (control.kind === 'range') return key === control.fromKey || key === control.toKey
  return control.key === key
}

export function removeFilterFromState(
  state: SearchUrlState,
  schema: FilterSchema | null,
  key: string,
): SearchUrlState {
  const next: SearchUrlState = { ...state }
  const deleteKey = (target: string) => {
    delete next[target as `f${string}`]
  }
  const control = schema?.controls.find((item) => controlKeyMatches(item, key))
  if (control?.kind === 'range') {
    deleteKey(control.fromKey)
    deleteKey(control.toKey)
  } else if (control?.kind === 'select') {
    deleteKey(control.key)
    const removed = new Set<string>([control.key])
    let changed = true
    while (changed) {
      changed = false
      for (const other of schema?.controls ?? []) {
        if (
          other.kind === 'select' &&
          other.dependsOn &&
          removed.has(other.dependsOn) &&
          !removed.has(other.key)
        ) {
          deleteKey(other.key)
          removed.add(other.key)
          changed = true
        }
      }
    }
  } else {
    deleteKey(key)
  }
  delete next.page
  return next
}

function isFilterKey(key: string): key is `f${string}` {
  return FILTER_KEY_PATTERN.test(key)
}

/**
 * Toggles a single select filter value in URL state: choosing the active value
 * clears it; choosing another replaces it and drops stale dependents (e.g. a
 * model tied to the previous brand). Base options survive, page resets to 1.
 */
export function toggleSelectFilterState(
  state: SearchUrlState,
  schema: FilterSchema | null,
  key: string,
  value: string,
): SearchUrlState {
  const current = extractFilters(state)
  const nextFilters =
    current[key] === value
      ? setDraftFilterValue(current, schema, key, '')
      : setDraftFilterValue(current, schema, key, value)
  const next: SearchUrlState = {}
  if (state.q) next.q = state.q
  if (state.cat) next.cat = state.cat
  if (state.city) next.city = state.city
  if (state.priceFrom) next.priceFrom = state.priceFrom
  if (state.priceTo) next.priceTo = state.priceTo
  if (state.sort) next.sort = state.sort
  if (state.view) next.view = state.view
  for (const [filterKey, filterValue] of Object.entries(nextFilters)) {
    if (filterValue && isFilterKey(filterKey)) next[filterKey] = filterValue
  }
  return next
}

export interface FilterChip {
  id: string
  /** Key passed to removeFilterFromState. */
  controlKey: string
  label: string
  fallback: boolean
}

export function describeActiveFilters(
  state: SearchUrlState,
  schema: FilterSchema | null,
  locale: Locale,
): FilterChip[] {
  const chips: FilterChip[] = []
  const filters = extractFilters(state)
  const covered = new Set<string>()
  for (const control of schema?.controls ?? []) {
    const label = filterControlLabel(control, locale)
    if (control.kind === 'select') {
      const value = filters[control.key]
      if (!value) continue
      covered.add(control.key)
      const option = control.options.find((item) => item.value === value)
      if (control.dependsOn) {
        const parentValue = filters[control.dependsOn]
        if (!parentValue) continue
        const parentControl = schema?.controls.find(
          (item) => item.kind === 'select' && item.key === control.dependsOn,
        )
        if (
          parentControl?.kind === 'select' &&
          !parentControl.options.some((item) => item.value === parentValue)
        ) {
          continue
        }
        if (option?.parentValue && option.parentValue !== parentValue) continue
      }
      const optionLabel = option
        ? filterOptionLabel(option, locale)
        : { text: value, fallback: false }
      chips.push({
        id: control.key,
        controlKey: control.key,
        label: `${label.text}: ${optionLabel.text}`,
        fallback: label.fallback || optionLabel.fallback,
      })
    } else if (control.kind === 'range') {
      const from = filters[control.fromKey]
      const to = filters[control.toKey]
      if (!from && !to) continue
      covered.add(control.fromKey)
      covered.add(control.toKey)
      const unit = control.unit ?? ''
      const fromText = from ? from.replace(/\./g, ',') : '…'
      const toText = to ? to.replace(/\./g, ',') : '…'
      const suffix = unit && unit.toLowerCase() !== label.text.toLowerCase() ? ` ${unit}` : ''
      chips.push({
        id: control.fromKey,
        controlKey: control.fromKey,
        label: `${label.text}: ${fromText} – ${toText}${suffix}`,
        fallback: label.fallback,
      })
    } else {
      const value = filters[control.key]
      if (!value) continue
      covered.add(control.key)
      chips.push({
        id: control.key,
        controlKey: control.key,
        label: `${label.text}: ${value}`,
        fallback: label.fallback,
      })
    }
  }
  for (const [key, value] of Object.entries(filters)) {
    if (covered.has(key)) continue
    chips.push({ id: key, controlKey: key, label: `${key}: ${value}`, fallback: false })
  }
  return chips
}

export interface FilterDraftValues {
  q: string
  city: string
  priceFrom: string
  priceTo: string
  filters: Record<string, string>
}

export function draftFromState(state: SearchUrlState): FilterDraftValues {
  return {
    q: state.q ?? '',
    city: state.city ? String(state.city) : '',
    priceFrom: state.priceFrom ? String(state.priceFrom) : '',
    priceTo: state.priceTo ? String(state.priceTo) : '',
    filters: extractFilters(state),
  }
}

export function parsePriceInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed || !FILTER_VALUE_PATTERN.test(trimmed) || trimmed.startsWith('-')) return null
  const parsed = parseNumericAmount(trimmed)
  if (parsed === null || parsed <= 0) return null
  return Math.min(Math.round(parsed), 1_000_000_000)
}

/**
 * Builds the next URL state from applied base options and draft form values.
 * Invalid values are dropped; range endpoints are ordered by the schema validator.
 */
export function composeFilterState(
  base: SearchUrlState,
  draft: FilterDraftValues,
  schema: FilterSchema | null,
  options: { includeCategory?: boolean; clearFilters?: boolean } = {},
): SearchUrlState {
  const next: SearchUrlState = {}
  if (base.sort === 'price_asc') next.sort = 'price_asc'
  if (base.view === 'grid') next.view = 'grid'
  if (options.includeCategory !== false && base.cat) next.cat = base.cat
  const q = draft.q.trim()
  if (q) next.q = q
  const city = Number(draft.city)
  if (Number.isInteger(city) && city > 0) next.city = city
  let priceFrom = parsePriceInput(draft.priceFrom)
  let priceTo = parsePriceInput(draft.priceTo)
  if (priceFrom !== null && priceTo !== null && priceFrom > priceTo) {
    const swap = priceFrom
    priceFrom = priceTo
    priceTo = swap
  }
  if (priceFrom !== null) next.priceFrom = priceFrom
  if (priceTo !== null) next.priceTo = priceTo
  if (!options.clearFilters) {
    const clean = sanitizeFiltersWithSchema(draft.filters, schema)
    for (const [key, value] of Object.entries(clean)) next[key as `f${string}`] = value
  }
  return next
}

export interface QuickRangePreset {
  id: string
  label: string
  bound: 'from' | 'to'
  value: number
}

function findPresetValue(presets: RangePreset[], target: number): number | null {
  let closest: number | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (const preset of presets) {
    if (preset.value <= 0) continue
    const distance = Math.abs(preset.value - target)
    if (distance < bestDistance) {
      bestDistance = distance
      closest = preset.value
    }
  }
  // Only accept a reasonably close preset (within 25% of the target).
  if (closest === null || bestDistance > target * 0.25) return null
  return closest
}

export function quickRangePresets(control: RangeFilterControl, locale: Locale): QuickRangePreset[] {
  if (control.presets.length === 0) return []
  const values = control.presets.map((preset) => preset.value).filter((value) => value > 0)
  if (values.length === 0) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  const labelLower = control.label.toLowerCase()
  const isYear = (min >= 1900 && max <= 2100 && max - min >= 30) || /година|year/.test(labelLower)
  const unit = control.unit ?? ''
  const presets: QuickRangePreset[] = []

  if (isYear) {
    for (const target of [2012, 2016, 2019, 2022]) {
      const value = findPresetValue(control.presets, target)
      if (
        value !== null &&
        !presets.some((item) => item.bound === 'from' && item.value === value)
      ) {
        presets.push({ id: `from-${value}`, label: `${value}+`, bound: 'from', value })
      }
    }
    return presets
  }
  if (unit === 'km' || /километр|mileage/.test(labelLower)) {
    for (const target of [50000, 100000, 150000, 200000]) {
      const value = findPresetValue(control.presets, target)
      if (value !== null && !presets.some((item) => item.bound === 'to' && item.value === value)) {
        const number = formatNumber(value, locale)
        presets.push({
          id: `to-${value}`,
          label: locale === 'mk' ? `до ${number} km` : `up to ${number} km`,
          bound: 'to',
          value,
        })
      }
    }
    return presets
  }
  if (unit === 'm²' || /површина|area/.test(labelLower)) {
    for (const target of [60, 100, 150, 200]) {
      const value = findPresetValue(control.presets, target)
      if (
        value !== null &&
        !presets.some((item) => item.bound === 'from' && item.value === value)
      ) {
        presets.push({
          id: `from-${value}`,
          label: locale === 'mk' ? `од ${value} m²` : `${value}+ m²`,
          bound: 'from',
          value,
        })
      }
    }
    return presets
  }
  if (/соби|rooms/.test(labelLower)) {
    for (const target of [2, 3, 4]) {
      const value = findPresetValue(control.presets, target)
      if (
        value !== null &&
        !presets.some((item) => item.bound === 'from' && item.value === value)
      ) {
        presets.push({
          id: `from-${value}`,
          label: locale === 'mk' ? `${value}+ соби` : `${value}+ rooms`,
          bound: 'from',
          value,
        })
      }
    }
    return presets
  }
  if (unit === 'kW') {
    for (const target of [75, 100, 150, 200]) {
      const value = findPresetValue(control.presets, target)
      if (
        value !== null &&
        !presets.some((item) => item.bound === 'from' && item.value === value)
      ) {
        presets.push({ id: `from-${value}`, label: `${value}+ kW`, bound: 'from', value })
      }
    }
  }
  return presets
}
