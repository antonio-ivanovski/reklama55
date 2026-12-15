import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'

import { ListingRow } from '#/components/ListingRow'
import { RowGallery } from '#/components/RowGallery'
import { SpecPills } from '#/components/SpecPills'
import type { AdImageSet, AdSpec, AdSummary } from '#/lib/domain'
import { presentSpecs } from '#/lib/spec-presentation'
import { toExcerpt } from '#/lib/text'

const originalImageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Image')

class MockImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  decoding = 'auto'
  private currentSrc = ''

  get src(): string {
    return this.currentSrc
  }

  set src(value: string) {
    this.currentSrc = value
    if (value) {
      queueMicrotask(() => {
        this.onload?.()
      })
    }
  }
}

function installMockImage() {
  Object.defineProperty(globalThis, 'Image', {
    configurable: true,
    writable: true,
    value: MockImage,
  })
}

beforeEach(() => {
  installMockImage()
})

afterEach(() => {
  if (originalImageDescriptor) {
    Object.defineProperty(globalThis, 'Image', originalImageDescriptor)
  } else {
    Reflect.deleteProperty(globalThis, 'Image')
  }
})

const primaryImage: AdImageSet = {
  small: 'https://reklama5.mk/photos/small/a.jpg',
  big: 'https://reklama5.mk/photos/big/a.jpg',
}

const images: AdImageSet[] = [
  primaryImage,
  {
    small: 'https://reklama5.mk/photos/small/b.jpg',
    big: 'https://reklama5.mk/photos/big/b.jpg',
  },
]

describe('RowGallery', () => {
  test('navigates photos and upgrades to the full-res image after preload', async () => {
    const user = userEvent.setup()
    render(<RowGallery images={images} title="Тест оглас" locale="mk" />)

    expect(screen.getByText('1 / 2')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(
      document.querySelector('img[src="https://reklama5.mk/photos/small/b.jpg"]'),
    ).not.toBeNull()

    await waitFor(() => {
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/b.jpg"]'),
      ).not.toBeNull()
    })
  })

  test('opens the lightbox, navigates, closes with Escape and restores focus', async () => {
    const user = userEvent.setup()
    render(<RowGallery images={images} title="Тест оглас" locale="mk" />)

    const openButton = screen.getByRole('button', { name: /^Отвори галерија/ })
    await user.click(openButton)

    const dialog = screen.getByRole('dialog', { name: 'Галерија — Тест оглас' })
    expect(within(dialog).getByText('1 / 2')).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Следна слика' }))
    expect(within(dialog).getByText('2 / 2')).toBeTruthy()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.activeElement).toBe(openButton)
  })
})

const specRows: AdSpec[] = [
  { propertyId: 1, label: 'Година', value: '2020' },
  { propertyId: 2, label: 'Гориво', value: 'Бензин' },
  { propertyId: 3, label: 'Менувач', value: 'Автоматски' },
  { propertyId: 4, label: 'Мистерија', value: 'Долг непознат опис што треба да се прикаже' },
  { propertyId: 5, label: 'Боја', value: 'Црна' },
  { propertyId: 6, label: 'Регистрација', value: '2025' },
]

describe('SpecPills', () => {
  test('shows four pills, opens all specs in a dialog and closes with Escape', async () => {
    const user = userEvent.setup()
    const pills = presentSpecs(specRows, 'en')
    expect(pills).toHaveLength(6)
    render(<SpecPills pills={pills} locale="en" max={4} />)

    expect(screen.getByText('2020')).toBeTruthy()
    expect(screen.getByText('Petrol')).toBeTruthy()
    expect(screen.getByText('Automatic')).toBeTruthy()
    const unknown = screen.getByText('Мистерија: Долг непознат опис што треба да се прикаже')
    expect(unknown.closest('[lang="mk"]')).not.toBeNull()
    expect(screen.queryByText('Black')).toBeNull()
    expect(screen.queryByText('2025')).toBeNull()

    const trigger = screen.getByRole('button', { name: '+2' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const dialog = screen.getByRole('dialog', { name: 'All details' })
    expect(within(dialog).getByText('Black')).toBeTruthy()
    expect(within(dialog).getByText('2025')).toBeTruthy()
    expect(within(dialog).getByText('Мистерија')).toBeTruthy()
    expect(within(dialog).getByText('Долг непознат опис што треба да се прикаже')).toBeTruthy()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.activeElement).toBe(trigger)
  })
})

function makeAd(overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id: 123,
    title: 'BMW 320d',
    price: { kind: 'fixed', amount: 18500, currency: 'EUR', previousAmount: null },
    imageUrl: 'https://reklama5.mk/photos/medium/a.jpg',
    imageCount: 1,
    images: [primaryImage],
    cityId: 285,
    cityName: 'Битола',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: 'Денес',
    specs: ['2020', '200,000 km'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

async function renderListingRow(
  ad: AdSummary,
  props: Omit<ComponentProps<typeof ListingRow>, 'ad' | 'locale'> = {},
) {
  const rootRoute = createRootRoute()
  const adRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale/ad/$adId',
    component: () => <ListingRow ad={ad} locale="mk" {...props} />,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([adRoute]),
    history: createMemoryHistory({ initialEntries: ['/mk/ad/123'] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('ListingRow', () => {
  test('renders the enriched excerpt, spec pills, title link and actions slot', async () => {
    const ad = makeAd()
    await renderListingRow(ad, {
      enrichment: {
        descriptionExcerpt: 'Одличен автомобил во добра состојба',
        specs: [
          { propertyId: 1, label: 'Година', value: '2020' },
          { propertyId: 2, label: 'Гориво', value: 'Бензин' },
        ],
      },
      actions: <button type="button">Зачувај</button>,
    })

    expect(screen.getByText('Одличен автомобил во добра состојба')).toBeTruthy()
    expect(screen.getByText('2020')).toBeTruthy()
    expect(screen.getByText('Бензин')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'BMW 320d' }).getAttribute('href')).toBe('/mk/ad/123')
    expect(screen.getByRole('button', { name: 'Зачувај' })).toBeTruthy()
  })

  test('shows a skeleton region while enrichment is loading and no excerpt', async () => {
    await renderListingRow(makeAd(), { enrichmentLoading: true })

    const article = screen.getByRole('article')
    const skeleton = article.querySelector('.animate-pulse')
    expect(skeleton).not.toBeNull()
    expect(skeleton?.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(article.querySelector('p')).toBeNull()
    expect(screen.getByText('2020')).toBeTruthy()
  })
})

describe('toExcerpt', () => {
  test('normalizes whitespace, truncates on a word boundary and handles empty text', () => {
    expect(toExcerpt(null)).toBeNull()
    expect(toExcerpt('   ')).toBeNull()
    expect(toExcerpt('  short   text\n')).toBe('short text')
    expect(toExcerpt('alpha beta gamma delta', 12)).toBe('alpha beta…')
    expect(toExcerpt('word one, two', 9)).toBe('word one…')
  })
})
