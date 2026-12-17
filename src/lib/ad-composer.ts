import {
  AD_DESCRIPTION_MAX,
  AD_TITLE_MAX,
  adFormControlOptions,
  normalizeAdPriceInput,
  type AdFormControl,
  type AdFormSchema,
  type AdFormValues,
} from './ad-form'
import type { City, Locale } from './domain'

/** Rebuild only an untouched suggestion and only when an identity field changes. */
export function refreshVehicleTitle(
  title: string,
  schema: AdFormSchema,
  before: Record<string, string>,
  after: Record<string, string>,
) {
  const make = schema.controls.find((c) => c.key === 'f31')
  const model = schema.controls.find((c) => c.key === 'f32')
  const year = schema.controls.find((c) =>
    /година на производство|^година$|^(production )?year$/i.test(c.label),
  )
  const engine = schema.controls.find((c) =>
    /зафатнина|кубика|волумен на мотор|engine size|displacement|^мотор$|^engine$/i.test(c.label),
  )
  if (![make, model, year, engine].some((c) => c && before[c.key] !== after[c.key])) return title
  function label(c: AdFormControl | undefined) {
    if (!c || !after[c.key]) return ''
    if (c.kind === 'number') return after[c.key] ?? ''
    return (
      adFormControlOptions(c, { properties: after }).find((o) => o.value === after[c.key])?.label ??
      ''
    )
  }
  const brand = label(make)
  if (!brand) return title
  const motor = label(engine)
  const production = label(year)
  const next =
    [brand, label(model), /^\d{3,5}$/.test(motor) ? `${motor} cm³` : motor]
      .filter(Boolean)
      .join(' ') + (/^\d{4}$/.test(production) ? `, ${production}` : '')
  return next.length <= AD_TITLE_MAX ? next : title
}

export interface AdComposerSuggestionInput {
  values: Partial<AdFormValues>
  photoFields: readonly string[]
}

export interface AdComposerSuggestionResult {
  values: AdFormValues
  /** Top-level field names and schema property keys that were filled from the suggestion. */
  appliedKeys: string[]
  /** Applied keys backed by photo evidence (normalized to the same field keys). */
  photoKeys: string[]
}

export interface AdComposerIssue {
  key: string
  label: string
  fieldId: string
}

const TOP_LEVEL_TEXT_FIELDS = ['adYoutubeLink'] as const
const TOP_LEVEL_BOOLEAN_FIELDS = [
  'isNew',
  'isTrade',
  'isSuggestPrice',
  'showDDV',
  'cargoReady',
] as const

function hasOwn(value: object, key: string): boolean {
  return Object.hasOwn(value, key)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asPositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value
  if (typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value.trim())) return Number(value.trim())
  return null
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

/** Normalizes `f31` / `properties.f31` / `values.adTitle` photo-field keys. */
export function normalizeComposerFieldKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const key = raw
    .trim()
    .replace(/^values\./, '')
    .replace(/^properties\./, '')
  return key.length > 0 && key.length <= 64 ? key : null
}

function suggestedControlValue(control: AdFormControl, raw: unknown): string | null {
  let value: string
  if (typeof raw === 'string') value = raw.trim()
  else if (typeof raw === 'number' && Number.isFinite(raw)) value = String(raw)
  else return null
  if (!value) return null
  if (control.kind === 'number') {
    const numeric = Number(value.replace(',', '.'))
    return Number.isFinite(numeric) && numeric >= 0 ? value : null
  }
  return control.options.some((option) => option.value === value) ? value : null
}

/**
 * Merges an AI draft suggestion into the current composer values without
 * overwriting manually edited fields, and validates suggested properties
 * against the live category schema (including brand -> model dependencies).
 */
export function applyAdDraftSuggestion({
  suggestion,
  schema,
  current,
  cities,
  lockedFields,
  lockedProperties,
}: {
  suggestion: AdComposerSuggestionInput
  schema: AdFormSchema
  current: AdFormValues
  cities: readonly City[] | null
  lockedFields: ReadonlySet<string>
  lockedProperties: ReadonlySet<string>
}): AdComposerSuggestionResult {
  const next: AdFormValues = { ...current, properties: { ...current.properties } }
  const appliedKeys: string[] = []
  const locked = (key: string) => lockedFields.has(key)
  const suggestionValues = suggestion.values

  if (hasOwn(suggestionValues, 'adTitle') && !locked('adTitle')) {
    const raw = suggestionValues.adTitle
    if (typeof raw === 'string') {
      const title = raw.trim().slice(0, AD_TITLE_MAX)
      if (title && title !== next.adTitle) {
        next.adTitle = title
        appliedKeys.push('adTitle')
      }
    }
  }

  if (hasOwn(suggestionValues, 'adDescription') && !locked('adDescription')) {
    const raw = suggestionValues.adDescription
    if (typeof raw === 'string') {
      const description = raw.trim().slice(0, AD_DESCRIPTION_MAX)
      if (description && description !== next.adDescription) {
        next.adDescription = description
        appliedKeys.push('adDescription')
      }
    }
  }

  if (hasOwn(suggestionValues, 'adPrice') && !locked('adPrice')) {
    const raw = suggestionValues.adPrice as unknown
    const rawText =
      typeof raw === 'string'
        ? raw
        : typeof raw === 'number' && Number.isFinite(raw)
          ? String(raw)
          : ''
    const price = normalizeAdPriceInput(rawText)
    if (price !== null && price !== next.adPrice) {
      next.adPrice = price
      appliedKeys.push('adPrice')
    }
  }

  if (hasOwn(suggestionValues, 'adCurrency') && !locked('adCurrency')) {
    const raw = suggestionValues.adCurrency
    if ((raw === 'EUR' || raw === 'MKD') && raw !== next.adCurrency) {
      next.adCurrency = raw
      appliedKeys.push('adCurrency')
    }
  }

  if (hasOwn(suggestionValues, 'adType') && !locked('adType')) {
    const raw = suggestionValues.adType
    if ((raw === 'sell' || raw === 'buy') && raw !== next.adType) {
      next.adType = raw
      appliedKeys.push('adType')
    }
  }

  for (const key of TOP_LEVEL_BOOLEAN_FIELDS) {
    if (!hasOwn(suggestionValues, key) || locked(key)) continue
    const value = asBoolean(suggestionValues[key])
    if (value === null || value === next[key]) continue
    next[key] = value
    appliedKeys.push(key)
  }

  for (const key of TOP_LEVEL_TEXT_FIELDS) {
    if (!hasOwn(suggestionValues, key) || locked(key)) continue
    const raw = suggestionValues[key]
    if (typeof raw !== 'string') continue
    const value = raw.trim().slice(0, 500)
    if (value && value !== next[key]) {
      next[key] = value
      appliedKeys.push(key)
    }
  }

  const rawCity = hasOwn(suggestionValues, 'adCity') ? asPositiveInt(suggestionValues.adCity) : null
  let cityChanged = false
  if (
    rawCity != null &&
    !locked('adCity') &&
    rawCity !== next.adCity &&
    (!cities || cities.some((city) => city.id === rawCity && city.parentId == null && city.id > 0))
  ) {
    next.adCity = rawCity
    cityChanged = true
    const cityRecord = cities?.find((city) => city.id === rawCity) ?? null
    next.lat = cityRecord?.latitude ?? null
    next.lng = cityRecord?.longitude ?? null
    if (!locked('opstina')) {
      if (!cities) {
        next.opstina = null
      } else {
        const municipalities = cities.filter((city) => city.parentId === rawCity && city.id > 0)
        if (municipalities.length === 1) {
          const municipality = municipalities[0]!
          next.opstina = municipality.id
          next.lat = municipality.latitude ?? next.lat
          next.lng = municipality.longitude ?? next.lng
        } else if (municipalities.length === 0) {
          next.opstina = rawCity
        } else {
          next.opstina = null
        }
      }
    }
    appliedKeys.push('adCity')
  }

  if (hasOwn(suggestionValues, 'opstina') && !locked('opstina')) {
    const rawOpstina = asPositiveInt(suggestionValues.opstina)
    if (rawOpstina != null && next.adCity != null && rawOpstina !== next.opstina) {
      const cityId = next.adCity
      const matched = cities
        ? cities.find(
            (city) =>
              city.id === rawOpstina &&
              ((city.parentId === cityId && city.id > 0) ||
                (city.id === cityId &&
                  city.parentId == null &&
                  !cities.some((item) => item.parentId === cityId && item.id > 0))),
          )
        : null
      const valid = cities ? Boolean(matched) : true
      if (valid) {
        next.opstina = rawOpstina
        if (matched) {
          next.lat = matched.latitude ?? next.lat
          next.lng = matched.longitude ?? next.lng
        }
        appliedKeys.push('opstina')
      }
    } else if (
      rawOpstina != null &&
      next.adCity != null &&
      rawOpstina === next.opstina &&
      cityChanged
    ) {
      // Keep the auto-selected municipality highlighted when the city implied it.
      if (!appliedKeys.includes('opstina')) appliedKeys.push('opstina')
    }
  } else if (cityChanged && next.opstina != null && !locked('opstina')) {
    if (!appliedKeys.includes('opstina')) appliedKeys.push('opstina')
  }

  const rawProperties = suggestionValues.properties as unknown
  if (isRecord(rawProperties)) {
    const remaining = schema.controls.filter(
      (control) => hasOwn(rawProperties, control.key) && !lockedProperties.has(control.key),
    )
    let progress = true
    while (progress && remaining.length > 0) {
      progress = false
      for (let index = 0; index < remaining.length; index += 1) {
        const control = remaining[index]!
        const raw = rawProperties[control.key]
        const value = suggestedControlValue(control, raw)
        if (value === null) continue
        if (control.kind === 'select') {
          if (control.dependsOn) {
            const available = adFormControlOptions(control, next)
            if (!available.some((option) => option.value === value)) continue
          } else if (!control.options.some((option) => option.value === value)) {
            continue
          }
        }
        if (next.properties[control.key] !== value) {
          next.properties[control.key] = value
          appliedKeys.push(control.key)
        }
        remaining.splice(index, 1)
        index -= 1
        progress = true
      }
    }
  }

  const appliedSet = new Set(appliedKeys)
  const photoSet = new Set<string>()
  for (const raw of suggestion.photoFields ?? []) {
    const key = normalizeComposerFieldKey(raw)
    if (key && appliedSet.has(key)) photoSet.add(key)
  }
  return { values: next, appliedKeys, photoKeys: [...photoSet] }
}

const TOP_LEVEL_LABELS: Record<string, Record<Locale, string>> = {
  categoryId: { mk: 'Категорија', en: 'Category' },
  adTitle: { mk: 'Наслов', en: 'Title' },
  adDescription: { mk: 'Опис', en: 'Description' },
  adPrice: { mk: 'Цена', en: 'Price' },
  adYoutubeLink: { mk: 'YouTube врска', en: 'YouTube link' },
  adCity: { mk: 'Град', en: 'City' },
  opstina: { mk: 'Општина', en: 'Municipality' },
}

/**
 * Turns validation errors into ordered, actionable field chips for the
 * composer's "still needed" checklist.
 */
export function listAdComposerIssues(
  errors: Record<string, string>,
  schema: AdFormSchema | null,
  locale: Locale,
): AdComposerIssue[] {
  const issues: AdComposerIssue[] = []
  const controlLabels = new Map<string, string>()
  for (const control of schema?.controls ?? []) controlLabels.set(control.key, control.label)
  for (const key of Object.keys(errors)) {
    if (key === 'categoryId') {
      issues.push({
        key,
        label: TOP_LEVEL_LABELS.categoryId![locale],
        fieldId: 'post-category-select',
      })
      continue
    }
    if (key in TOP_LEVEL_LABELS) {
      const fieldId =
        key === 'adTitle'
          ? 'ad-title'
          : key === 'adDescription'
            ? 'ad-description'
            : key === 'adPrice'
              ? 'ad-price'
              : key === 'adYoutubeLink'
                ? 'ad-youtube'
                : key === 'adCity'
                  ? 'ad-city'
                  : key === 'opstina'
                    ? 'ad-opstina'
                    : key
      issues.push({ key, label: TOP_LEVEL_LABELS[key]![locale], fieldId })
      continue
    }
    const label = controlLabels.get(key) ?? key
    issues.push({ key, label, fieldId: `ad-prop-${key}` })
  }
  return issues
}
