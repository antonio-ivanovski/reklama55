import { describe, expect, test } from 'bun:test'

import { render, screen } from '@testing-library/react'

import { AdBuyerPreview } from '#/features/account/AdBuyerPreview'
import {
  createEmptyAdFormValues,
  normalizeAdFormSchema,
  type AdFormImage,
  type AdFormSchema,
  type AdFormValues,
} from '#/lib/ad-form'
import type { DescriptionContact } from '#/lib/description-text'
import type { Locale, Taxonomy } from '#/lib/domain'

const taxonomy: Taxonomy = {
  categories: [
    { id: 10, parentId: null, title: 'Возила', rank: 1, level: 1, hasChildren: true },
    { id: 24, parentId: 10, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 267, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
  ],
}

const schema: AdFormSchema = normalizeAdFormSchema(24, [
  {
    id: 1,
    controlID: 'f31',
    title: 'Марка',
    searchControlType: 1,
    isNumber: false,
    multiple: false,
    rank: 1,
    items: [{ id: 1, title: 'Toyota', value: '5', parentId: 0, rank: 1 }],
  },
  {
    id: 2,
    controlID: 'f35',
    title: 'Гориво',
    searchControlType: 1,
    isNumber: false,
    multiple: false,
    rank: 2,
    items: [{ id: 2, title: 'Бензин', value: '257', parentId: 0, rank: 1 }],
  },
])

const images: AdFormImage[] = [
  { name: 'one.jpg', previewUrl: 'https://cdn.example.test/one.jpg', existing: false },
  { name: 'two.jpg', previewUrl: 'https://cdn.example.test/two.jpg', existing: false },
]

function makeValues(overrides: Partial<AdFormValues> = {}): AdFormValues {
  return {
    ...createEmptyAdFormValues(24),
    adTitle: 'Toyota Corolla 2018',
    adDescription: 'Одлична состојба, редовно сервисирана.',
    adPrice: '5200',
    adCurrency: 'EUR',
    adType: 'sell',
    isNew: true,
    isSuggestPrice: true,
    showDDV: true,
    cargoReady: true,
    adCity: 1,
    opstina: 267,
    adYoutubeLink: 'https://youtu.be/demo',
    properties: { f31: '5', f35: '257' },
    ...overrides,
  }
}

function renderPreview({
  locale = 'mk',
  values = makeValues(),
  categoryId = 24,
  previewImages = images,
  headfile = 'two.jpg',
  previewSchema = schema,
  compact = false,
  contact,
}: {
  locale?: Locale
  values?: AdFormValues
  categoryId?: number | null
  previewImages?: AdFormImage[]
  headfile?: string | null
  previewSchema?: AdFormSchema | null
  compact?: boolean
  contact?: DescriptionContact
} = {}) {
  return render(
    <AdBuyerPreview
      locale={locale}
      taxonomy={taxonomy}
      categoryId={categoryId}
      values={values}
      images={previewImages}
      headfile={headfile}
      schema={previewSchema}
      compact={compact}
      contact={contact}
    />,
  )
}

describe('AdBuyerPreview', () => {
  test('renders the full buyer view with gallery, price sticker, flags, labels and location', () => {
    renderPreview()

    expect(screen.getByText('Возила › Автомобили')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Toyota Corolla 2018' })).toBeTruthy()
    const price = screen.getByText(/5[.,]?200/)
    expect(price.textContent).toContain('€')
    expect(screen.getByText('Продавам')).toBeTruthy()
    expect(screen.getByText('Ново')).toBeTruthy()
    expect(screen.getByText('По договор')).toBeTruthy()
    expect(screen.getByText('Со ДДВ')).toBeTruthy()
    expect(screen.getByText('Подготвено за товар')).toBeTruthy()
    expect(screen.getByText('Скопје · Центар')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Опис' })).toBeTruthy()
    expect(screen.getByText('Одлична состојба, редовно сервисирана.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Карактеристики' })).toBeTruthy()
    expect(screen.getByText('Марка')).toBeTruthy()
    expect(screen.getByText('Toyota')).toBeTruthy()
    expect(screen.getByText('Гориво')).toBeTruthy()
    expect(screen.getByText('Бензин')).toBeTruthy()
    expect(screen.getByText(/YouTube видео/).textContent).toContain('https://youtu.be/demo')

    const firstSlide = screen.getByRole('img', { name: 'Toyota Corolla 2018 — 1' })
    expect(firstSlide.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.test/two.jpg',
    )

    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(
      screen.queryByRole('button', { name: /Објави|Уреди|Избриши|Publish|Edit|Delete/i }),
    ).toBeNull()
  })

  test('renders the compact sidebar card with buyer-facing details and the main photo first', () => {
    renderPreview({ compact: true })

    expect(screen.getByRole('heading', { name: 'Преглед за купувач' })).toBeTruthy()
    expect(screen.getByText('Toyota Corolla 2018')).toBeTruthy()
    expect(screen.getByText('Возила › Автомобили')).toBeTruthy()
    expect(screen.getByText(/5[.,]?200/).textContent).toContain('€')
    expect(screen.getByText('Продавам')).toBeTruthy()
    expect(screen.getByText('Ново')).toBeTruthy()
    expect(screen.getByText('Скопје · Центар')).toBeTruthy()
    expect(screen.getByText('Одлична состојба, редовно сервисирана.')).toBeTruthy()
    expect(screen.getByText('Toyota')).toBeTruthy()
    expect(screen.getByText('Марка')).toBeTruthy()

    const firstSlide = screen.getByRole('img', { name: 'Toyota Corolla 2018 — 1' })
    expect(firstSlide.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.test/two.jpg',
    )
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(
      screen.queryByRole('button', { name: /Објави|Уреди|Избриши|Publish|Edit|Delete/i }),
    ).toBeNull()
  })

  test('renders truthful EN empty-state placeholders without inventing content', () => {
    renderPreview({
      locale: 'en',
      categoryId: null,
      previewImages: [],
      headfile: null,
      previewSchema: null,
      values: createEmptyAdFormValues(0),
    })

    expect(screen.getByRole('heading', { name: 'Ad title' })).toBeTruthy()
    expect(screen.getByText('Category')).toBeTruthy()
    expect(screen.getByText('Selling')).toBeTruthy()
    expect(screen.getByText('No price entered')).toBeTruthy()
    expect(screen.getByText('No location selected.')).toBeTruthy()
    expect(screen.getByText('Description is still empty.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Description' })).toBeTruthy()
    expect(screen.getByText('No photo')).toBeTruthy()
    expect(screen.queryByText(/undefined|null/)).toBeNull()
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: /Publish|Edit|Delete/i })).toBeNull()
  })

  test('links Viber, WhatsApp and mail in the preview with nearby override and profile fallback', () => {
    renderPreview({
      values: makeValues({
        adDescription: 'Viber/WhatsApp: 070 111 222, mail.',
      }),
      contact: { phone: '+389 70 000 000', email: 'me@example.com' },
    })

    expect(screen.getByRole('link', { name: 'Viber' }).getAttribute('href')).toBe(
      'viber://chat?number=%2B38970111222',
    )
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe(
      'https://wa.me/38970111222',
    )
    expect(screen.getByRole('link', { name: 'mail' }).getAttribute('href')).toBe(
      'mailto:me@example.com',
    )
  })
})
