import { describe, expect, test } from 'bun:test'

import {
  applyAdDraftSuggestion,
  listAdComposerIssues,
  normalizeComposerFieldKey,
  refreshVehicleTitle,
} from '#/lib/ad-composer'
import {
  createEmptyAdFormValues,
  normalizeAdFormSchema,
  sanitizeAdFormComposerDraft,
  sanitizeAdFormDraft,
  validateAdForm,
  type AdFormValues,
  type RawAdFormControlInput,
} from '#/lib/ad-form'
import type { City } from '#/lib/domain'

const rawControls: RawAdFormControlInput[] = [
  {
    id: 1,
    controlID: 'f31',
    title: 'Марка',
    searchControlType: 1,
    rank: 1,
    items: [
      { id: 1, title: 'VW', value: '100', parentId: 0, rank: 1 },
      { id: 2, title: 'BMW', value: '200', parentId: 0, rank: 2 },
    ],
  },
  {
    id: 2,
    controlID: 'f32',
    title: 'Модел',
    searchControlType: 1,
    rank: 2,
    items: [
      { id: 3, title: 'Golf', value: '101', parentId: 100, rank: 1 },
      { id: 4, title: 'Passat', value: '102', parentId: 100, rank: 2 },
      { id: 5, title: 'X5', value: '201', parentId: 200, rank: 3 },
    ],
  },
  {
    id: 3,
    controlID: 'f10016',
    title: 'Сила на моторот KW',
    searchControlType: 0,
    isNumber: true,
    rank: 3,
    items: [],
  },
]

const schema = normalizeAdFormSchema(24, rawControls)

test('vehicle title tracks model, displacement and year without substituting power for capacity', () => {
  const cars = normalizeAdFormSchema(24, [
    ...rawControls,
    { id: 4, controlID: 'f41', title: 'Година на производство', isNumber: true, rank: 4 },
    { id: 5, controlID: 'f42', title: 'Работна зафатнина', isNumber: true, rank: 5 },
  ])
  const before = { f31: '100', f32: '101', f10016: '99' }
  expect(
    refreshVehicleTitle('VW Golf', cars, before, {
      ...before,
      f32: '102',
      f41: '2018',
      f42: '1968',
    }),
  ).toBe('VW Passat 1968 cm³, 2018')
  expect(refreshVehicleTitle('VW Golf TDI', cars, before, { ...before, f10016: '110' })).toBe(
    'VW Golf TDI',
  )
})

const cities: City[] = [
  { id: 1, parentId: null, name: 'Скопје', latitude: 42, longitude: 21.43, hasChildren: true },
  { id: 267, parentId: 1, name: 'Центар', latitude: 41.99, longitude: 21.43, hasChildren: false },
  {
    id: 30,
    parentId: null,
    name: 'Валандово',
    latitude: 41.31,
    longitude: 22.56,
    hasChildren: false,
  },
]

describe('composer drafts', () => {
  test('sanitizes pre-category note and photo drafts without raw files', () => {
    const draft = {
      categoryId: null,
      note: '  Toyota Corolla, 2018  ',
      values: createEmptyAdFormValues(0),
      images: [
        {
          name: 'aaaa1111-1111-1111-1111-111111111111.jpg',
          previewUrl: 'https://reklama5.mk/photos/medium/aaaa1111-1111-1111-1111-111111111111.jpg',
          existing: false,
        },
      ],
      headfile: 'aaaa1111-1111-1111-1111-111111111111.jpg',
    }
    const sanitized = sanitizeAdFormComposerDraft(draft)
    expect(sanitized?.categoryId).toBeNull()
    expect(sanitized?.note).toBe('  Toyota Corolla, 2018  ')
    expect(sanitized?.images).toHaveLength(1)
    expect(sanitized?.headfile).toBe(draft.headfile)
    expect(
      sanitizeAdFormComposerDraft({ categoryId: 0, values: {}, images: [], note: '' }),
    ).toBeNull()
    // Legacy strict draft sanitizer still requires a category.
    expect(sanitizeAdFormDraft({ ...draft, categoryId: 0 })).toBeNull()
  })
})

describe('applying AI draft suggestions', () => {
  test('merges valid values and schema properties without overwriting manual edits', () => {
    const current: AdFormValues = {
      ...createEmptyAdFormValues(24),
      adTitle: 'Manual title',
      properties: { f31: '200', f32: '201' },
    }
    const result = applyAdDraftSuggestion({
      suggestion: {
        values: {
          adTitle: 'AI title should not replace manual',
          adDescription: 'A clean family car with complete service history and new tires.',
          adPrice: '5200',
          adCurrency: 'MKD',
          isNew: true,
          adCity: 1,
          properties: {
            f31: '100',
            f32: '101',
            f10016: '110',
            f99999: 'bad',
          },
        },
        photoFields: ['adTitle', 'properties.f32', 'adPrice', 'f32'],
      },
      schema,
      current,
      cities,
      lockedFields: new Set(['adTitle', 'adCity']),
      lockedProperties: new Set(['f31', 'f32']),
    })
    expect(result.values.adTitle).toBe('Manual title')
    expect(result.values.adDescription).toContain('service history')
    expect(result.values.adPrice).toBe('5200')
    expect(result.values.adCurrency).toBe('MKD')
    expect(result.values.isNew).toBe(true)
    expect(result.values.properties).toEqual({ f31: '200', f32: '201', f10016: '110' })
    expect(result.values.adCity).toBeNull()
    expect(result.appliedKeys).not.toContain('adTitle')
    expect(result.appliedKeys).not.toContain('f31')
    expect(result.appliedKeys).toContain('f10016')
    expect(result.photoKeys).toEqual(['adPrice'])
  })

  test('validates dependent options and resolves city with a single municipality', () => {
    const result = applyAdDraftSuggestion({
      suggestion: {
        values: {
          properties: { f32: '201', f31: '100', f10016: '90' },
          adCity: 1,
        },
        photoFields: ['f31', 'f32'],
      },
      schema,
      current: createEmptyAdFormValues(24),
      cities,
      lockedFields: new Set(),
      lockedProperties: new Set(),
    })
    // Pass 1 processes f31 then f32; a mismatched model is dropped.
    expect(result.values.properties).toEqual({ f31: '100', f10016: '90' })
    expect(result.values.adCity).toBe(1)
    expect(result.values.opstina).toBe(267)
    expect(result.values.lat).toBe(41.99)
    expect(result.photoKeys).toEqual(['f31'])
  })

  test('normalizes photo field keys and lists actionable issues', () => {
    expect(normalizeComposerFieldKey('properties.f31')).toBe('f31')
    expect(normalizeComposerFieldKey('values.adTitle')).toBe('adTitle')
    expect(normalizeComposerFieldKey('')).toBeNull()
    const errors = validateAdForm(createEmptyAdFormValues(24), schema, cities, 'en')
    const issues = listAdComposerIssues(errors, schema, 'en')
    expect(issues[0]).toMatchObject({ key: 'adTitle', label: 'Title', fieldId: 'ad-title' })
    expect(issues.some((issue) => issue.key === 'f31' && issue.fieldId === 'ad-prop-f31')).toBe(
      true,
    )
    expect(issues.some((issue) => issue.fieldId === 'ad-city')).toBe(true)
  })
})
