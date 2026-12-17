import type { City, Locale } from './domain'
import { toPlainLine } from './text'

export interface RawAdFormItemInput {
  id?: number | null
  title?: string | null
  value?: string | null
  parentId?: number | null
  rank?: number | null
}

export interface RawAdFormControlInput {
  id?: number | null
  controlID?: string | null
  title?: string | null
  searchControlType?: number | null
  isNumber?: boolean | null
  multiple?: boolean | null
  rank?: number | null
  items?: RawAdFormItemInput[] | null
}

export interface AdFormOption {
  value: string
  label: string
  /** Parent option value (e.g. model -> brand) when upstream marks a dependency. */
  parentValue?: string
}

export interface AdFormControl {
  kind: 'select' | 'number'
  key: string
  propertyId: number
  label: string
  multiple: boolean
  display: 'chips' | 'combobox'
  options: AdFormOption[]
  dependsOn?: string
}

export interface AdFormSchema {
  categoryId: number
  controls: AdFormControl[]
}

export type AdFormCurrency = 'MKD' | 'EUR'

export interface AdFormValues {
  adType: 'sell' | 'buy'
  isNew: boolean
  isTrade: boolean
  isSuggestPrice: boolean
  showDDV: boolean
  cargoReady: boolean
  adTitle: string
  adDescription: string
  adPrice: string
  adCurrency: AdFormCurrency
  adYoutubeLink: string
  adCity: number | null
  opstina: number | null
  lat: number | null
  lng: number | null
  properties: Record<string, string>
}

export interface AdFormImage {
  name: string
  previewUrl: string
  existing: boolean
}

export interface AdEditRecord {
  id: number
  categoryId: number
  values: AdFormValues
  images: AdFormImage[]
  headfile: string | null
}

export interface AdFormDraft {
  categoryId: number
  values: AdFormValues
  images: AdFormImage[]
  headfile: string | null
}

export interface AdFormComposerDraft {
  categoryId: number | null
  values: AdFormValues
  images: AdFormImage[]
  headfile: string | null
  note: string
}

export const AD_DRAFT_NOTE_MAX = 2000
export const AD_TITLE_MIN = 3
export const AD_TITLE_MAX = 120
export const AD_DESCRIPTION_MIN = 10
export const AD_DESCRIPTION_MAX = 4000
export const AD_PRICE_MAX = 99_999_999
export const AD_MAX_IMAGES = 12
export const AD_IMAGE_NAME_PATTERN = /^[a-z0-9-]{8,80}\.(?:jpe?g|png|webp)$/i

const CONTROL_KEY_PATTERN = /^f(\d{1,6})$/
const OPTION_VALUE_PATTERN = /^-?\d{1,9}$/
const PLACEHOLDER_TITLE = /^(?:о|o)дберете|^изберете/i

function clampText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : ''
}

function asNumberOrNull(input: unknown): number | null {
  return typeof input === 'number' && Number.isFinite(input) && input > 0 ? Math.trunc(input) : null
}

function asCoordinate(input: unknown): number | null {
  return typeof input === 'number' && Number.isFinite(input) ? input : null
}

export function createEmptyAdFormValues(_categoryId: number): AdFormValues {
  return {
    adType: 'sell',
    isNew: false,
    isTrade: false,
    isSuggestPrice: false,
    showDDV: false,
    cargoReady: false,
    adTitle: '',
    adDescription: '',
    adPrice: '',
    adCurrency: 'EUR',
    adYoutubeLink: '',
    adCity: null,
    opstina: null,
    lat: null,
    lng: null,
    properties: {},
  }
}

export function emptyAdFormSchema(categoryId = 0): AdFormSchema {
  return { categoryId, controls: [] }
}

/**
 * Converts `GetPlaceAdForm` controls into a normalized, renderable schema.
 * Placeholder rows, invalid keys, and duplicate option values are dropped;
 * dependent controls inherit their parent key from item `parentId` values.
 */
export function normalizeAdFormSchema(
  categoryId: number,
  rawControls: readonly RawAdFormControlInput[],
): AdFormSchema {
  const sorted = [...rawControls].toSorted((a, b) => (a.rank ?? 0) - (b.rank ?? 0))

  const prelim: AdFormControl[] = []
  for (const control of sorted) {
    const key = (control.controlID ?? '').trim()
    const match = CONTROL_KEY_PATTERN.exec(key)
    if (!match) continue
    const options: AdFormOption[] = []
    const seen = new Set<string>()
    for (const item of control.items ?? []) {
      const value = (item.value ?? '').trim()
      const title = toPlainLine(item.title ?? '')
      if (!value || value === '0' || !OPTION_VALUE_PATTERN.test(value)) continue
      if (!title || PLACEHOLDER_TITLE.test(title)) continue
      if (seen.has(value)) continue
      seen.add(value)
      const parentRaw = item.parentId
      const parentValue =
        typeof parentRaw === 'number' && Number.isFinite(parentRaw) && parentRaw !== 0
          ? String(parentRaw)
          : undefined
      options.push({
        value,
        label: title,
        ...(parentValue ? { parentValue } : {}),
      })
    }

    const isNumber = control.isNumber === true || control.searchControlType === 0
    const kind: AdFormControl['kind'] = isNumber && options.length === 0 ? 'number' : 'select'
    const propertyId = Number(match[1])
    const label = toPlainLine(control.title ?? '') || key

    if (kind === 'number') {
      prelim.push({
        kind,
        key,
        propertyId,
        label,
        multiple: false,
        display: 'chips',
        options: [],
      })
      continue
    }

    prelim.push({
      kind,
      key,
      propertyId,
      label,
      multiple: control.multiple === true,
      display: options.length <= 8 ? 'chips' : 'combobox',
      options,
    })
  }

  // An option value can only belong to one parent control; use that to infer
  // dependencies (e.g. f32 model options carry parentId = f31 brand option value).
  const optionValuesByKey = new Map<string, Set<string>>()
  for (const control of prelim) {
    const values = new Set<string>()
    for (const option of control.options) values.add(option.value)
    optionValuesByKey.set(control.key, values)
  }

  const controls = prelim.map((control) => {
    if (control.kind !== 'select' || control.options.length === 0) return control
    const parentValues = new Set<string>()
    for (const option of control.options) {
      if (option.parentValue) parentValues.add(option.parentValue)
    }
    if (parentValues.size === 0) return control
    const candidates: string[] = []
    for (const [key, values] of optionValuesByKey) {
      if (key === control.key) continue
      for (const parentValue of parentValues) {
        if (values.has(parentValue)) {
          candidates.push(key)
          break
        }
      }
    }
    return candidates.length === 1 ? { ...control, dependsOn: candidates[0] } : control
  })

  const keys = new Set(controls.map((control) => control.key))
  const sanitized = controls.map((control) => {
    if (!control.dependsOn || !keys.has(control.dependsOn)) return control
    return control
  })

  return { categoryId, controls: sanitized }
}

/** Options available for a control, narrowed by its selected parent value. */
export function adFormControlOptions(
  control: AdFormControl,
  values?: Pick<AdFormValues, 'properties'>,
): AdFormOption[] {
  if (!control.dependsOn) return control.options
  const parentValue = values?.properties[control.dependsOn]?.trim()
  if (!parentValue) return []
  return control.options.filter(
    (option) => !option.parentValue || option.parentValue === parentValue,
  )
}

export function adFormControlLabel(
  control: AdFormControl,
  value: string,
  _locale: Locale,
): string | null {
  if (!value) return null
  const option = control.options.find((item) => item.value === value)
  if (option) return option.label
  if (control.kind === 'number') return value
  return null
}

export function parseAdPriceInput(raw: string): number | null {
  const normalized = raw.trim().replace(/\s+/g, '').replace(',', '.')
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(normalized)) return null
  const value = Number(normalized)
  if (!Number.isFinite(value) || value <= 0 || value > AD_PRICE_MAX) return null
  return value
}

export function normalizeAdPriceInput(raw: string): string | null {
  const value = parseAdPriceInput(raw)
  if (value === null) return null
  return Number.isInteger(value) ? String(value) : String(value)
}

function isValidOptionalLink(raw: string): boolean {
  const value = raw.trim()
  if (!value) return true
  if (/\s/.test(value)) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
  } catch {
    return false
  }
}

function isRootCity(city: City): boolean {
  return city.parentId == null && city.id > 0
}

function isMunicipalityOf(city: City, parentId: number): boolean {
  return city.parentId === parentId && city.id > 0
}

/**
 * Validates the dynamic ad form. Every control returned by upstream for the
 * category is required (verified against AddUpdateAd 2026-12-16); dependent
 * controls (brand -> model) only accept options matching the chosen parent.
 */
export function validateAdForm(
  values: AdFormValues,
  schema: AdFormSchema,
  cities: readonly City[] | null,
  locale: Locale,
  options: { requireCategory?: boolean } = {},
): Record<string, string> {
  const mk = locale === 'mk'
  const errors: Record<string, string> = {}
  if (options.requireCategory !== false && !(schema.categoryId > 0)) {
    errors.categoryId = mk ? 'Избери категорија.' : 'Choose a category.'
  }
  const title = values.adTitle.trim()
  if (title.length < AD_TITLE_MIN || title.length > AD_TITLE_MAX) {
    errors.adTitle = mk
      ? `Насловот треба да има ${AD_TITLE_MIN}–${AD_TITLE_MAX} знаци.`
      : `Title must be ${AD_TITLE_MIN}–${AD_TITLE_MAX} characters.`
  }
  const description = values.adDescription.trim()
  if (description.length < AD_DESCRIPTION_MIN || description.length > AD_DESCRIPTION_MAX) {
    errors.adDescription = mk
      ? `Описот треба да има ${AD_DESCRIPTION_MIN}–${AD_DESCRIPTION_MAX} знаци.`
      : `Description must be ${AD_DESCRIPTION_MIN}–${AD_DESCRIPTION_MAX} characters.`
  }
  if (parseAdPriceInput(values.adPrice) === null) {
    errors.adPrice = mk
      ? 'Внеси валидна цена поголема од 0.'
      : 'Enter a valid price greater than 0.'
  }
  if (!isValidOptionalLink(values.adYoutubeLink)) {
    errors.adYoutubeLink = mk
      ? 'Внеси валиден http(s) линк или остави празно.'
      : 'Enter a valid http(s) link or leave empty.'
  }
  if (values.adCity == null || !(values.adCity > 0)) {
    errors.adCity = mk ? 'Избери град.' : 'Choose a city.'
  } else if (cities && cities.length > 0) {
    const city = cities.find((item) => item.id === values.adCity && isRootCity(item))
    if (!city) errors.adCity = mk ? 'Избери валиден град.' : 'Choose a valid city.'
  }
  if (values.opstina == null || !(values.opstina > 0)) {
    errors.opstina = mk ? 'Избери општина.' : 'Choose a municipality.'
  } else if (values.adCity != null && cities && cities.length > 0) {
    const cityMunicipalities = cities.filter((item) => isMunicipalityOf(item, values.adCity!))
    if (cityMunicipalities.length === 0) {
      // Cities without listed municipalities use the city id as their locality.
      if (values.opstina !== values.adCity) {
        errors.opstina = mk
          ? 'Избери го избраниот град како општина.'
          : 'Use the chosen city as the municipality.'
      }
    } else if (!cityMunicipalities.some((item) => item.id === values.opstina)) {
      errors.opstina = mk
        ? 'Општината не припаѓа на избраниот град.'
        : 'Municipality does not belong to the chosen city.'
    }
  }

  for (const control of schema.controls) {
    const raw = values.properties[control.key]?.trim() ?? ''
    if (!raw) {
      errors[control.key] = mk ? `Избери ${control.label}.` : `${control.label} is required.`
      continue
    }
    if (control.kind === 'number') {
      const numeric = Number(raw.replace(',', '.'))
      if (!Number.isFinite(numeric) || numeric < 0) {
        errors[control.key] = mk ? 'Внеси валиден број.' : 'Enter a valid number.'
      }
      continue
    }
    if (control.dependsOn) {
      const parentValue = values.properties[control.dependsOn]?.trim() ?? ''
      if (!parentValue) {
        errors[control.dependsOn] ??= mk
          ? `${control.label} зависи од претходното поле.`
          : `${control.label} depends on the previous field.`
        continue
      }
      const available = adFormControlOptions(control, values)
      if (!available.some((option) => option.value === raw)) {
        errors[control.key] = mk
          ? 'Избраната опција не одговара на претходното поле.'
          : 'Selected option does not match the parent field.'
      }
      continue
    }
    if (!control.options.some((option) => option.value === raw)) {
      errors[control.key] = mk ? 'Избери валидна опција.' : 'Choose a valid option.'
    }
  }

  return errors
}

/**
 * Maps validated form values to the exact form fields documented for
 * AddUpdateAd (see docs/upstream-api.md). Token/adId are added by the BFF.
 */
export function adFormToUpstreamFields(
  values: AdFormValues,
  schema: AdFormSchema,
  images: { newImages: string[]; removedImages: string[]; headfile: string | null },
): Record<string, string> {
  const fields: Record<string, string> = {
    categoryId: String(schema.categoryId),
    adTitle: values.adTitle.trim(),
    adDescription: values.adDescription.trim(),
    adPrice: normalizeAdPriceInput(values.adPrice) ?? values.adPrice.trim(),
    adCurrency: values.adCurrency === 'EUR' ? '1' : '0',
    adType: values.adType === 'buy' ? '1' : '0',
    isNew: values.isNew ? '1' : '0',
    isTrade: values.isTrade ? '1' : '0',
    isSuggestPrice: values.isSuggestPrice ? '1' : '0',
    adYoutubeLink: values.adYoutubeLink.trim(),
    adCity: values.adCity == null ? '' : String(values.adCity),
    opstina: values.opstina == null ? '' : String(values.opstina),
    cargoReady: values.cargoReady ? '1' : '0',
    showDDV: values.showDDV ? '1' : '0',
    lat: values.lat == null ? '0' : String(values.lat),
    lng: values.lng == null ? '0' : String(values.lng),
  }
  for (const control of schema.controls) {
    const raw = values.properties[control.key]?.trim()
    if (raw) fields[control.key] = raw
  }
  if (images.newImages.length > 0) fields.filelist = images.newImages.join(',')
  if (images.removedImages.length > 0) fields.fileremovedlist = images.removedImages.join(',')
  if (images.headfile) fields.headfile = images.headfile
  return fields
}

function sanitizeDraftImages(rawImages: unknown): AdFormImage[] {
  const images: AdFormImage[] = []
  if (!Array.isArray(rawImages)) return images
  for (const rawImage of rawImages) {
    if (images.length >= AD_MAX_IMAGES) break
    if (typeof rawImage !== 'object' || rawImage === null) continue
    const image = rawImage as Record<string, unknown>
    if (
      typeof image.name !== 'string' ||
      !AD_IMAGE_NAME_PATTERN.test(image.name) ||
      typeof image.previewUrl !== 'string' ||
      !image.previewUrl.startsWith('https://')
    ) {
      continue
    }
    images.push({
      name: image.name,
      previewUrl: image.previewUrl,
      existing: image.existing === true,
    })
  }
  return images
}

function sanitizeDraftValues(rawValues: unknown, categoryId: number): AdFormValues | null {
  if (typeof rawValues !== 'object' || rawValues === null || Array.isArray(rawValues)) return null
  const v = rawValues as Record<string, unknown>
  const rawProperties =
    typeof v.properties === 'object' && v.properties !== null && !Array.isArray(v.properties)
      ? (v.properties as Record<string, unknown>)
      : {}
  const properties: Record<string, string> = {}
  for (const [key, item] of Object.entries(rawProperties)) {
    if (!/^f\d{1,6}$/.test(key)) continue
    if (typeof item === 'string') properties[key] = item.slice(0, 80)
    else if (typeof item === 'number') properties[key] = String(item)
  }
  const base = createEmptyAdFormValues(categoryId)
  return {
    ...base,
    adType: v.adType === 'buy' ? 'buy' : 'sell',
    isNew: v.isNew === true,
    isTrade: v.isTrade === true,
    isSuggestPrice: v.isSuggestPrice === true,
    showDDV: v.showDDV === true,
    cargoReady: v.cargoReady === true,
    adTitle: clampText(v.adTitle, AD_TITLE_MAX * 2),
    adDescription: clampText(v.adDescription, AD_DESCRIPTION_MAX * 2),
    adPrice: clampText(v.adPrice, 24),
    adCurrency: v.adCurrency === 'MKD' ? 'MKD' : 'EUR',
    adYoutubeLink: clampText(v.adYoutubeLink, 500),
    adCity: asNumberOrNull(v.adCity),
    opstina: asNumberOrNull(v.opstina),
    lat: asCoordinate(v.lat),
    lng: asCoordinate(v.lng),
    properties,
  }
}

function hasAdFormDraftContent(values: AdFormValues, note: string, images: AdFormImage[]) {
  return (
    note.trim().length > 0 ||
    images.length > 0 ||
    values.adTitle.trim().length > 0 ||
    values.adDescription.trim().length > 0 ||
    values.adPrice.trim().length > 0 ||
    values.adYoutubeLink.trim().length > 0 ||
    values.adCity != null ||
    values.opstina != null ||
    values.isNew ||
    values.isTrade ||
    values.isSuggestPrice ||
    values.showDDV ||
    values.cargoReady ||
    Object.keys(values.properties).length > 0
  )
}

/** Validates untrusted local draft data before restoring the wizard. */
export function sanitizeAdFormDraft(value: unknown): AdFormDraft | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const rawValues = record.values
  if (typeof rawValues !== 'object' || rawValues === null || Array.isArray(rawValues)) return null
  const v = rawValues as Record<string, unknown>
  if (typeof v.adTitle !== 'string' || typeof v.adPrice !== 'string') return null
  if (
    typeof record.categoryId !== 'number' ||
    !Number.isInteger(record.categoryId) ||
    record.categoryId <= 0
  ) {
    return null
  }
  const values = sanitizeDraftValues(rawValues, record.categoryId)
  if (!values) return null
  const images = sanitizeDraftImages(record.images)
  const headfile =
    typeof record.headfile === 'string' && images.some((image) => image.name === record.headfile)
      ? record.headfile
      : null
  return { categoryId: record.categoryId, values, images, headfile }
}

/**
 * Validates the composer draft, including pre-category photo/note drafts.
 * An uncategorized draft is accepted only when it has meaningful content.
 */
export function sanitizeAdFormComposerDraft(value: unknown): AdFormComposerDraft | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const categoryId =
    typeof record.categoryId === 'number' &&
    Number.isInteger(record.categoryId) &&
    record.categoryId > 0
      ? record.categoryId
      : null
  const parsedValues = sanitizeDraftValues(record.values, categoryId ?? 0)
  if (record.values !== undefined && record.values !== null && !parsedValues) return null
  const values = parsedValues ?? createEmptyAdFormValues(categoryId ?? 0)
  const images = sanitizeDraftImages(record.images)
  const headfile =
    typeof record.headfile === 'string' && images.some((image) => image.name === record.headfile)
      ? record.headfile
      : null
  const note = typeof record.note === 'string' ? record.note.slice(0, AD_DRAFT_NOTE_MAX) : ''
  if (categoryId == null && !hasAdFormDraftContent(values, note, images)) return null
  return { categoryId, values, images, headfile, note }
}
