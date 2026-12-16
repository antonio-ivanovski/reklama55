import { describe, expect, test } from 'bun:test'

import {
  adFormControlLabel,
  adFormControlOptions,
  adFormToUpstreamFields,
  normalizeAdFormSchema,
  normalizeAdPriceInput,
  parseAdPriceInput,
  sanitizeAdFormDraft,
  validateAdForm,
  type AdFormValues,
  type RawAdFormControlInput,
} from '#/lib/ad-form'
import type { City, Locale } from '#/lib/domain'

const rawControls: RawAdFormControlInput[] = [
  {
    id: 1,
    controlID: 'f31',
    title: 'Марка',
    searchControlType: 1,
    isNumber: false,
    multiple: false,
    rank: 1,
    items: [
      { id: 1, title: 'Abarth', value: '10081', parentId: 0, rank: 1 },
      { id: 2, title: 'Acura', value: '77', parentId: 0, rank: 2 },
      { id: 3, title: 'Одберете марка', value: '0', parentId: 0, rank: 3 },
    ],
  },
  {
    id: 2,
    controlID: 'f32',
    title: 'Модел',
    searchControlType: 1,
    isNumber: false,
    multiple: false,
    rank: 2,
    items: [
      { id: 4, title: 'RL', value: '318', parentId: 77, rank: 1 },
      { id: 5, title: '124 Spider', value: '10084', parentId: 10081, rank: 2 },
      { id: 6, title: 'Одберете модел', value: '999', parentId: 0, rank: 3 },
    ],
  },
  {
    id: 3,
    controlID: 'f35',
    title: 'Гориво',
    searchControlType: 1,
    isNumber: false,
    multiple: false,
    rank: 3,
    items: [
      { id: 7, title: 'Бензин', value: '257', parentId: 0, rank: 1 },
      { id: 8, title: 'Дизел', value: '258', parentId: 0, rank: 2 },
    ],
  },
  {
    id: 4,
    controlID: 'f10016',
    title: 'Сила на моторот KW',
    searchControlType: 0,
    isNumber: true,
    multiple: false,
    rank: 4,
    items: [],
  },
  {
    id: 5,
    controlID: 'not-a-filter',
    title: 'Ignored',
    items: [{ id: 9, title: 'X', value: '1', parentId: 0, rank: 1 }],
  },
]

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

function validValues(overrides: Partial<AdFormValues> = {}): AdFormValues {
  return {
    adType: 'sell',
    isNew: false,
    isTrade: false,
    isSuggestPrice: false,
    showDDV: false,
    cargoReady: false,
    adTitle: 'Test title',
    adDescription: 'A sufficiently long description.',
    adPrice: '1500',
    adCurrency: 'EUR',
    adYoutubeLink: '',
    adCity: 1,
    opstina: 267,
    lat: 41.99,
    lng: 21.43,
    properties: { f31: '77', f32: '318', f35: '257', f10016: '120' },
    ...overrides,
  }
}

describe('ad form schema normalization', () => {
  test('drops invalid keys and infers dependent controls from parent values', () => {
    const schema = normalizeAdFormSchema(24, rawControls)
    expect(schema.categoryId).toBe(24)
    expect(schema.controls.map((control) => control.key)).toEqual(['f31', 'f32', 'f35', 'f10016'])
    const model = schema.controls.find((control) => control.key === 'f32')
    expect(model?.dependsOn).toBe('f31')
    expect(model?.display).toBe('chips')
    expect(model?.options.map((option) => option.value)).toEqual(['318', '10084'])
    const fuel = schema.controls.find((control) => control.key === 'f35')
    expect(fuel?.dependsOn).toBeUndefined()
    expect(fuel?.display).toBe('chips')
    const power = schema.controls.find((control) => control.key === 'f10016')
    expect(power?.kind).toBe('number')
    expect(adFormControlLabel(model!, '318', 'en')).toBe('RL')
    expect(adFormControlLabel(power!, '120', 'en')).toBe('120')
  })

  test('narrows dependent options by the selected parent', () => {
    const schema = normalizeAdFormSchema(24, rawControls)
    const model = schema.controls.find((control) => control.key === 'f32')!
    expect(adFormControlOptions(model, { properties: {} })).toEqual([])
    expect(adFormControlOptions(model, { properties: { f31: '77' } })).toEqual([
      { value: '318', label: 'RL', parentValue: '77' },
    ])
    expect(
      adFormControlOptions(model, { properties: { f31: '10081' } }).map((o) => o.value),
    ).toEqual(['10084'])
  })
})

describe('ad form validation and upstream mapping', () => {
  const schema = normalizeAdFormSchema(24, rawControls)

  test('accepts a complete form and rejects missing or mismatched values', () => {
    const locale: Locale = 'mk'
    expect(validateAdForm(validValues(), schema, cities, locale)).toEqual({})

    const missing = validateAdForm(
      validValues({ adTitle: 'x', adDescription: 'short', adPrice: '0' }),
      schema,
      cities,
      locale,
    )
    expect(Object.keys(missing).sort()).toEqual(['adDescription', 'adPrice', 'adTitle'])

    const mismatch = validateAdForm(
      validValues({ properties: { f31: '77', f32: '10084', f35: '257', f10016: '120' } }),
      schema,
      cities,
      'en',
    )
    expect(mismatch.f32).toContain('does not match')

    const missingParent = validateAdForm(
      validValues({ properties: { f32: '318', f35: '257', f10016: '120' } }),
      schema,
      cities,
      locale,
    )
    expect(missingParent.f31).toBeTruthy()
  })

  test('validates city and municipality pairs including cities without children', () => {
    expect(validateAdForm(validValues({ opstina: 1 }), schema, cities, 'en').opstina).toContain(
      'does not belong',
    )
    const noChildren = validValues({ adCity: 30, opstina: 30 })
    expect(validateAdForm(noChildren, schema, cities, 'en')).toEqual({})
    expect(
      validateAdForm(validValues({ adCity: 30, opstina: 267 }), schema, cities, 'en').opstina,
    ).toContain('city')
  })

  test('parses prices tolerantly', () => {
    expect(parseAdPriceInput('1500')).toBe(1500)
    expect(parseAdPriceInput('1500,5')).toBe(1500.5)
    expect(parseAdPriceInput('0')).toBeNull()
    expect(parseAdPriceInput('abc')).toBeNull()
    expect(normalizeAdPriceInput('15,50')).toBe('15.5')
  })

  test('maps values to the verified AddUpdateAd form fields', () => {
    const fields = adFormToUpstreamFields(
      validValues({
        adType: 'buy',
        isNew: true,
        isSuggestPrice: true,
        adCurrency: 'MKD',
        adPrice: '1500,5',
        adYoutubeLink: 'https://youtu.be/x',
        opstina: 267,
      }),
      schema,
      {
        newImages: ['aaaa1111-1111-1111-1111-111111111111.jpg'],
        removedImages: ['bbbb2222-2222-2222-2222-222222222222.jpg'],
        headfile: 'aaaa1111-1111-1111-1111-111111111111.jpg',
      },
    )
    expect(fields).toMatchObject({
      categoryId: '24',
      adTitle: 'Test title',
      adPrice: '1500.5',
      adCurrency: '0',
      adType: '1',
      isNew: '1',
      isSuggestPrice: '1',
      isTrade: '0',
      showDDV: '0',
      cargoReady: '0',
      adYoutubeLink: 'https://youtu.be/x',
      adCity: '1',
      opstina: '267',
      lat: '41.99',
      lng: '21.43',
      f31: '77',
      f32: '318',
      f35: '257',
      f10016: '120',
      filelist: 'aaaa1111-1111-1111-1111-111111111111.jpg',
      fileremovedlist: 'bbbb2222-2222-2222-2222-222222222222.jpg',
      headfile: 'aaaa1111-1111-1111-1111-111111111111.jpg',
    })
    expect(fields.token).toBeUndefined()
    expect(fields.adId).toBeUndefined()
  })

  test('sanitizes local drafts and rejects malformed shapes', () => {
    const draft = {
      categoryId: 24,
      values: validValues(),
      images: [
        {
          name: 'aaaa1111-1111-1111-1111-111111111111.jpg',
          previewUrl: 'https://reklama5.mk/photos/medium/aaaa1111-1111-1111-1111-111111111111.jpg',
          existing: false,
        },
        { name: '../evil.jpg', previewUrl: 'javascript:alert(1)', existing: true },
      ],
      headfile: 'aaaa1111-1111-1111-1111-111111111111.jpg',
    }
    const sanitized = sanitizeAdFormDraft(draft)
    expect(sanitized?.categoryId).toBe(24)
    expect(sanitized?.images).toHaveLength(1)
    expect(sanitized?.headfile).toBe('aaaa1111-1111-1111-1111-111111111111.jpg')
    expect(sanitizeAdFormDraft({ ...draft, categoryId: 0 })).toBeNull()
    expect(sanitizeAdFormDraft({ values: draft.values })).toBeNull()
    expect(sanitizeAdFormDraft({ ...draft, headfile: 'missing.jpg' })?.headfile).toBeNull()
  })
})
