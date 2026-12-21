import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { AdCard } from '#/components/AdCard'
import type { AdImageSet, AdSummary, RowEnrichment } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'

const originalImageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'Image')

class MockImage {
  static created: string[] = []
  decoding = 'auto'
  private currentSrc = ''
  private listeners = new Map<string, Set<() => void>>()

  addEventListener(type: string, listener: () => void) {
    let handlers = this.listeners.get(type)
    if (!handlers) {
      handlers = new Set()
      this.listeners.set(type, handlers)
    }
    handlers.add(listener)
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener)
  }

  get src(): string {
    return this.currentSrc
  }

  set src(value: string) {
    this.currentSrc = value
    if (value) {
      MockImage.created.push(value)
      queueMicrotask(() => {
        for (const listener of this.listeners.get('load') ?? []) listener()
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
  MockImage.created = []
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

async function renderAdCard(ad: AdSummary, enrichment?: RowEnrichment | null, priority = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  const rootRoute = createRootRoute()
  const adRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale/ad/$adId',
    component: () => <AdCard ad={ad} locale="mk" enrichment={enrichment} priority={priority} />,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([adRoute]),
    history: createMemoryHistory({ initialEntries: ['/mk/ad/123'] }),
  })
  await router.load()
  const result = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await act(async () => {
    await Promise.resolve()
  })
  return result
}

describe('AdCard', () => {
  test('shows carousel arrows, paints previews first and upgrades the active slide to full-res', async () => {
    const user = userEvent.setup()
    const ad = makeAd({
      id: 501,
      imageCount: 2,
      imageUrl: 'https://reklama5.mk/photos/medium/a.jpg',
      images,
    })
    await renderAdCard(ad, undefined, true)

    expect(screen.getByText('1 / 2')).toBeTruthy()
    const firstPreview = screen
      .getByRole('img', { name: 'BMW 320d — 1', hidden: true })
      .querySelector('img')
    expect(firstPreview?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/a.jpg')
    expect(firstPreview?.getAttribute('srcset')).toBeNull()
    expect(screen.getByRole('link', { name: 'BMW 320d' }).getAttribute('href')).toBe('/mk/ad/501')
    await waitFor(() => {
      expect(MockImage.created).toContain('https://reklama5.mk/photos/big/a.jpg')
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/a.jpg"]'),
      ).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    const secondPreview = screen
      .getByRole('img', { name: 'BMW 320d — 2', hidden: true })
      .querySelector('img')
    expect(secondPreview?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/b.jpg')
    await waitFor(() => {
      expect(MockImage.created).toContain('https://reklama5.mk/photos/big/b.jpg')
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/b.jpg"]'),
      ).not.toBeNull()
    })
    expect(screen.queryByRole('button', { name: 'Слика 1' })).toBeNull()
  })

  test('omits carousel arrows for a single-image card', async () => {
    await renderAdCard(makeAd({ images: [primaryImage], imageCount: 1 }), undefined, true)

    expect(screen.queryByRole('button', { name: 'Следна слика' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Претходна слика' })).toBeNull()
    const image = screen.getByRole('img', { name: 'BMW 320d', hidden: true }).querySelector('img')
    expect(image?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/a.jpg')
    expect(image?.getAttribute('srcset')).toBeNull()
    await waitFor(() => {
      expect(MockImage.created).toContain('https://reklama5.mk/photos/big/a.jpg')
    })
  })

  test('keeps card actions grouped and the spec line on a single slot', async () => {
    const user = userEvent.setup()
    await renderAdCard(
      makeAd({
        specs: ['2020', '200,000 km', 'Бензин', 'Автоматски', 'Црна'],
      }),
    )

    expect(screen.getByRole('button', { name: 'Зачувај оглас: BMW 320d' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Додај во споредба: BMW 320d' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Повеќе дејства: BMW 320d' }))
    expect(screen.getByRole('button', { name: 'Додај во споредба: BMW 320d' })).toBeTruthy()
    expect(document.querySelector('[data-spec-line][data-single-line="true"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: '+3' })).toBeTruthy()
  })

  test('opens the card overflow with a reliable Escape close and focus restore', async () => {
    const user = userEvent.setup()
    await renderAdCard(makeAd())
    const more = screen.getByRole('button', { name: 'Повеќе дејства: BMW 320d' })

    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Додај во споредба: BMW 320d' })).toBeNull()

    await user.click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-listing-actions-open]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Додај во споредба: BMW 320d' })).toBeTruthy()

    await user.keyboard('{Escape}')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Додај во споредба: BMW 320d' })).toBeNull()
    expect(document.activeElement).toBe(more)
  })

  test('toggles compare inside the open card overflow without closing it', async () => {
    const user = userEvent.setup()
    await resetLocalStoreForTests()
    await ensureLocalStoreHydrated()
    await renderAdCard(makeAd())
    const more = screen.getByRole('button', { name: 'Повеќе дејства: BMW 320d' })
    await user.click(more)

    const compare = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Додај во споредба: BMW 320d',
    })
    await waitFor(() => {
      expect(compare.disabled).toBe(false)
    })
    await user.click(compare)
    expect(compare.getAttribute('aria-pressed')).toBe('true')
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-listing-actions-open]')).not.toBeNull()

    await user.click(screen.getByRole('button', { name: 'Отстрани од споредба: BMW 320d' }))
    expect(compare.getAttribute('aria-pressed')).toBe('false')
  })

  test('shows a category illustration fallback when a card has no photo', async () => {
    await renderAdCard(
      makeAd({
        images: [],
        imageUrl: null,
        categoryId: 24,
        categoryName: 'Автомобили',
        imageCount: 0,
      }),
    )

    expect(screen.getByText('Нема слика')).toBeTruthy()
    expect(document.querySelector('.pattern-grid')).toBeNull()
    expect(document.querySelector('img[src^="/illustrations/categories/"]')).not.toBeNull()
  })

  test('keeps the compact card line and +N count while showing identity in the passport', async () => {
    const user = userEvent.setup()
    await renderAdCard(makeAd(), {
      descriptionExcerpt: null,
      specs: [
        { propertyId: 1, label: 'Марка', value: 'VW Volkswagen' },
        { propertyId: 2, label: 'Модел', value: 'Golf 7' },
        { propertyId: 3, label: 'Боја', value: 'Црна' },
        { propertyId: 4, label: 'Година', value: '2015' },
        { propertyId: 5, label: 'Гориво', value: 'Дизел' },
        { propertyId: 6, label: 'Менувач', value: 'Автоматски' },
        { propertyId: 7, label: 'Каросерија', value: 'Караван' },
      ],
    })

    await user.click(screen.getByRole('button', { name: '+3' }))
    const dialog = screen.getByRole('dialog', { name: 'Карактеристики' })
    expect(Array.from(dialog.querySelectorAll('dt')).map((node) => node.textContent)).toEqual([
      'Марка',
      'Модел',
      'Година',
      'Каросерија',
      'Гориво',
      'Менувач',
      'Боја',
    ])
    expect(dialog.querySelectorAll('[data-spec-cell="passport"]')).toHaveLength(7)
  })
})
