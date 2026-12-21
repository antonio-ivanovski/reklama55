import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'

import { AdGallery } from '#/components/AdGallery'
import { AdDiscountBadge, AdStatusStamps } from '#/components/AdStamps'
import { ListingRow } from '#/components/ListingRow'
import { RowGallery } from '#/components/RowGallery'
import { SpecGrid, SpecLine, SpecTiles } from '#/components/SpecPills'
import type { AdImageSet, AdSpec, AdSummary, RowEnrichment } from '#/lib/domain'
import { createRowEnrichmentBatcher } from '#/lib/row-enrichment-batcher'
import { presentSpecs } from '#/lib/spec-presentation'
import { buildSpecTokens, buildSpecView } from '#/lib/spec-visuals'
import { toExcerpt } from '#/lib/text'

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

describe('RowGallery', () => {
  test('paints the fast preview, upgrades the active slide to full-res, and opens full-res in the lightbox', async () => {
    const user = userEvent.setup()
    render(<RowGallery images={images} title="Тест оглас" locale="mk" priority />)

    expect(screen.getByText('1 / 2')).toBeTruthy()
    const firstSlide = screen.getByRole('img', { name: 'Тест оглас — 1' })
    const firstPreview = firstSlide.querySelector('img')
    expect(firstPreview?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/a.jpg')
    expect(firstPreview?.getAttribute('srcset')).toBeNull()
    expect(firstPreview?.getAttribute('alt')).toBe('')
    expect(MockImage.created).toContain('https://reklama5.mk/photos/big/a.jpg')
    expect(MockImage.created).toContain('https://reklama5.mk/photos/medium/b.jpg')
    await waitFor(() => {
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/a.jpg"]'),
      ).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    const secondSlide = screen.getByRole('img', { name: 'Тест оглас — 2' })
    const secondPreview = secondSlide.querySelector('img')
    expect(secondPreview?.getAttribute('src')).toBe('https://reklama5.mk/photos/medium/b.jpg')
    expect(secondSlide.parentElement?.className).toContain('motion-safe:animate-gallery-next')
    const outgoing = secondSlide.parentElement?.previousElementSibling
    expect(outgoing?.getAttribute('aria-hidden')).toBe('true')
    expect(
      outgoing?.querySelector('img[src="https://reklama5.mk/photos/big/a.jpg"]'),
    ).not.toBeNull()
    await waitFor(() => {
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/b.jpg"]'),
      ).not.toBeNull()
    })
    expect(MockImage.created).toContain('https://reklama5.mk/photos/big/b.jpg')

    await user.click(screen.getByRole('button', { name: /^Отвори галерија/ }))
    const dialog = screen.getByRole('dialog', { name: 'Галерија — Тест оглас' })
    expect(within(dialog).getByText('2 / 2')).toBeTruthy()
    await waitFor(() => {
      expect(dialog.querySelector('img[src="https://reklama5.mk/photos/big/b.jpg"]')).not.toBeNull()
    })
  })

  test('detail gallery preloads adjacent full-res slides so next/prev paints immediately', async () => {
    const user = userEvent.setup()
    render(<AdGallery images={images} title="Тест оглас" locale="mk" />)

    expect(MockImage.created).toContain('https://reklama5.mk/photos/medium/b.jpg')
    expect(MockImage.created).toContain('https://reklama5.mk/photos/big/b.jpg')
    await waitFor(() => {
      expect(
        document.querySelector('img[src="https://reklama5.mk/photos/big/a.jpg"]'),
      ).not.toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 2')).toBeTruthy()
    expect(document.querySelector('img[src="https://reklama5.mk/photos/big/b.jpg"]')).not.toBeNull()
    const active = screen.getByRole('img', { name: 'Тест оглас — 2' }).parentElement
    expect(active?.className).toContain('motion-safe:animate-gallery-next')
    expect(
      active?.previousElementSibling?.querySelector(
        'img[src="https://reklama5.mk/photos/big/a.jpg"]',
      ),
    ).not.toBeNull()
  })

  test('defers the full-res preload until the gallery nears the viewport', async () => {
    const originalObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver')
    const observers: DeferredIntersectionObserver[] = []

    type DeferredEntry = { target: Element; isIntersecting: boolean }
    type DeferredCallback = (entries: DeferredEntry[], observer: unknown) => void

    class DeferredIntersectionObserver {
      readonly root = null
      readonly rootMargin = ''
      readonly thresholds: readonly number[] = []
      private readonly callback: DeferredCallback
      private readonly targets = new Set<Element>()

      constructor(callback: DeferredCallback) {
        this.callback = callback
        observers.push(this)
      }

      observe(target: Element) {
        this.targets.add(target)
      }

      unobserve(target: Element) {
        this.targets.delete(target)
      }

      disconnect() {
        this.targets.clear()
      }

      takeRecords(): never[] {
        return []
      }

      trigger(isIntersecting = true) {
        this.callback(
          Array.from(this.targets, (target) => ({ target, isIntersecting })),
          this,
        )
      }
    }

    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      writable: true,
      value: DeferredIntersectionObserver,
    })
    try {
      render(<RowGallery images={images} title="Тест оглас" locale="mk" />)
      expect(
        screen
          .getByRole('img', { name: 'Тест оглас — 1' })
          .querySelector('img')
          ?.getAttribute('src'),
      ).toBe('https://reklama5.mk/photos/medium/a.jpg')
      await act(async () => {
        await Promise.resolve()
      })
      expect(MockImage.created).toEqual([])
      expect(document.querySelector('img[src*="/photos/big/"]')).toBeNull()

      await act(async () => {
        for (const observer of observers) observer.trigger(true)
      })
      await waitFor(() => {
        expect(MockImage.created).toContain('https://reklama5.mk/photos/big/a.jpg')
        expect(
          document.querySelector('img[src="https://reklama5.mk/photos/big/a.jpg"]'),
        ).not.toBeNull()
      })
    } finally {
      if (originalObserver) {
        Object.defineProperty(globalThis, 'IntersectionObserver', originalObserver)
      } else {
        Reflect.deleteProperty(globalThis, 'IntersectionObserver')
      }
    }
  })

  test('keeps listing rows to one main photo without a thumbnail strip', async () => {
    const user = userEvent.setup()
    const manyImages: AdImageSet[] = Array.from({ length: 7 }, (_, index) => ({
      small: `https://reklama5.mk/photos/small/p-${index + 1}.jpg`,
      big: `https://reklama5.mk/photos/big/p-${index + 1}.jpg`,
    }))
    render(<RowGallery images={manyImages} title="Тест оглас" locale="mk" />)

    expect(screen.getByText('1 / 7')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Слика \d/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Види сите/ })).toBeNull()
    expect(screen.queryByText('+2')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Следна слика' }))
    expect(screen.getByText('2 / 7')).toBeTruthy()
  })

  test('shows a category fallback instead of an empty pattern when there are no photos', () => {
    render(
      <RowGallery
        images={[]}
        title="Оглас без слика"
        locale="mk"
        categoryId={24}
        categoryName="Автомобили"
      />,
    )

    expect(screen.getByText('Нема слика')).toBeTruthy()
    expect(document.querySelector('.pattern-grid')).toBeNull()
    expect(document.querySelector('img[src^="/illustrations/categories/"]')).not.toBeNull()
  })

  test('opens the lightbox, navigates, closes with Escape and restores focus', async () => {
    const user = userEvent.setup()
    render(<RowGallery images={images} title="Тест оглас" locale="mk" />)

    const openButton = screen.getByRole('button', { name: /^Отвори галерија/ })
    await user.click(openButton)

    const dialog = screen.getByRole('dialog', { name: 'Галерија — Тест оглас' })
    expect(within(dialog).getByText('1 / 2')).toBeTruthy()
    expect(MockImage.created).toContain('https://reklama5.mk/photos/big/b.jpg')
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

describe('SpecTiles', () => {
  test('shows four value-aware tiles, opens the passport and closes with Escape', async () => {
    const user = userEvent.setup()
    const tokens = buildSpecTokens(presentSpecs(specRows, 'en'), 24, 'Cars')
    expect(tokens).toHaveLength(6)
    render(<SpecTiles tokens={tokens} locale="en" max={4} />)

    expect(screen.getByText('2020')).toBeTruthy()
    expect(screen.getByText('Petrol')).toBeTruthy()
    expect(screen.getByText('Automatic')).toBeTruthy()
    expect(document.querySelector('img[src="/illustrations/subjects/year.svg"]')).not.toBeNull()
    expect(document.querySelector('img[src="/illustrations/subjects/fuel.svg"]')).not.toBeNull()
    // Automatic transmissions get the dedicated gearbox-auto glyph.
    expect(
      document.querySelector('img[src="/illustrations/subjects/gearbox-auto.svg"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/registration.svg"]'),
    ).not.toBeNull()
    const unknown = screen.queryByText('Долг непознат опис што треба да се прикаже')
    expect(unknown).toBeNull()
    expect(screen.queryByText('Black')).toBeNull()
    expect(screen.getByText('2025')).toBeTruthy()
    expect(document.querySelector('[data-spec-tile]')).toBeNull()
    expect(document.querySelectorAll('[data-spec-cell="row"]')).toHaveLength(4)
    expect(screen.getByText('Year').className).not.toContain('uppercase')
    expect(screen.getByText('Year').className).not.toContain('tracking-')

    const trigger = screen.getByRole('button', { name: '+2' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const dialog = screen.getByRole('dialog', { name: 'All details' })
    expect(within(dialog).getByText('Black')).toBeTruthy()
    expect(within(dialog).getByText('2025')).toBeTruthy()
    expect(within(dialog).getByText('Мистерија')).toBeTruthy()
    expect(within(dialog).getByText('Долг непознат опис што треба да се прикаже')).toBeTruthy()
    expect(dialog.querySelector('dl')).not.toBeNull()
    expect(dialog.querySelectorAll('[data-spec-cell="passport"]')).toHaveLength(6)
    expect(dialog.querySelector('[data-spec-tile]')).toBeNull()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(document.activeElement).toBe(trigger)
  })

  test('keeps the compact +N count while showing identity tokens in the full passport', async () => {
    const user = userEvent.setup()
    const view = buildSpecView(
      presentSpecs(
        [
          { propertyId: 1, label: 'Бренд', value: 'VW Volkswagen' },
          { propertyId: 2, label: 'Модел', value: 'Golf 7' },
          { propertyId: 3, label: 'Боја', value: 'Црна' },
          { propertyId: 4, label: 'Година', value: '2015' },
          { propertyId: 5, label: 'Гориво', value: 'Дизел' },
          { propertyId: 6, label: 'Менувач', value: 'Автоматски' },
          { propertyId: 7, label: 'Каросерија', value: 'Караван' },
        ],
        'mk',
      ),
      { categoryId: 24, categoryName: 'Автомобили', locale: 'mk' },
    )
    expect(view.tokens).toHaveLength(5)
    render(<SpecTiles tokens={view.tokens} fullTokens={view.fullTokens} locale="mk" max={3} />)

    await user.click(screen.getByRole('button', { name: '+2' }))
    const dialog = screen.getByRole('dialog', { name: 'Карактеристики' })
    expect(Array.from(dialog.querySelectorAll('dt')).map((node) => node.textContent)).toEqual([
      'Бренд',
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
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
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
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('ListingRow', () => {
  test('renders the compact row with specs, title link, city/age and actions slot', async () => {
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

    expect(screen.queryByText('Одличен автомобил во добра состојба')).toBeNull()
    expect(screen.getByText('2020')).toBeTruthy()
    expect(screen.getByText('Бензин')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'BMW 320d' }).getAttribute('href')).toBe('/mk/ad/123')
    expect(screen.getByRole('button', { name: 'Зачувај' })).toBeTruthy()
    expect(screen.getByText('Битола')).toBeTruthy()
    expect(screen.getByText('Денес')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Види детали/ })).toBeNull()
    expect(screen.getByRole('article').textContent).toContain('18.500')
  })

  test('keeps the compact row stable while enrichment loads without an excerpt skeleton', async () => {
    await renderListingRow(makeAd(), { enrichmentLoading: true })

    const article = screen.getByRole('article')
    expect(article.querySelector('.animate-pulse')).toBeNull()
    expect(article.querySelector('p')).toBeNull()
    expect(screen.getByText('2020')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Зачувај оглас: BMW 320d' })).toBeTruthy()
  })

  test('renders the brand identity line and value-aware tiles from enriched specs', async () => {
    const user = userEvent.setup()
    const ad = makeAd()
    await renderListingRow(ad, {
      enrichment: {
        descriptionExcerpt: 'Одличен автомобил во добра состојба',
        specs: [
          { propertyId: 1, label: 'Марка', value: 'VW Volkswagen' },
          { propertyId: 2, label: 'Модел', value: 'Golf 7' },
          { propertyId: 3, label: 'Година', value: '2015' },
          { propertyId: 4, label: 'Гориво', value: 'Дизел' },
          { propertyId: 5, label: 'Менувач', value: 'Автоматски' },
          { propertyId: 6, label: 'Каросерија', value: 'Караван' },
          { propertyId: 7, label: 'Боја', value: 'Црна' },
        ],
      },
    })

    expect(screen.getByText('VW Volkswagen Golf 7')).toBeTruthy()
    expect(document.querySelector('[style*="/logos/brands/volkswagen.svg"]')).not.toBeNull()
    expect(document.querySelector('img[src="/illustrations/body-types/estate.svg"]')).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/fuel-diesel.svg"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/gearbox-auto.svg"]'),
    ).not.toBeNull()
    const overflow = screen.getByRole('button', { name: '+1' })
    await user.click(overflow)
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

describe('SpecGrid', () => {
  test('uses the same visual tiles on the ad detail characteristics grid', () => {
    render(
      <SpecGrid
        specs={[
          { propertyId: 1, label: 'Марка', value: 'VW Volkswagen' },
          { propertyId: 2, label: 'Модел', value: 'Passat' },
          { propertyId: 3, label: 'Година', value: '2015' },
          { propertyId: 4, label: 'Гориво', value: 'Дизел' },
          { propertyId: 5, label: 'Менувач', value: 'Автоматски' },
          { propertyId: 6, label: 'Каросерија', value: 'Караван' },
          { propertyId: 7, label: 'Боја', value: 'Кафеава' },
          { propertyId: 8, label: 'Регистрирана до', value: '08.2026' },
        ]}
        locale="mk"
        categoryId={24}
        categoryName="Автомобили"
      />,
    )

    expect(screen.getByText('Марка')).toBeTruthy()
    expect(screen.getByText('VW Volkswagen')).toBeTruthy()
    expect(screen.getByText('Passat')).toBeTruthy()
    expect(document.querySelector('[style*="/logos/brands/volkswagen.svg"]')).not.toBeNull()
    expect(document.querySelector('img[src="/illustrations/body-types/estate.svg"]')).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/fuel-diesel.svg"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/gearbox-auto.svg"]'),
    ).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/registration.svg"]'),
    ).not.toBeNull()
    expect(document.querySelector('[data-spec-tile]')).toBeNull()
    const grid = document.querySelector('dl[data-spec-grid]')
    expect(grid).not.toBeNull()
    expect(grid?.querySelectorAll('[data-spec-cell="detail"]')).toHaveLength(8)
    expect(grid?.querySelectorAll('dt')).toHaveLength(8)
    expect(grid?.querySelectorAll('dd')).toHaveLength(8)
    expect(screen.getByText('Марка').className).not.toContain('uppercase')
    expect(screen.getByText('VW Volkswagen').className).not.toContain('bg-')
    expect(document.querySelector('[data-spec-swatch="#92400e"]')).not.toBeNull()
  })
})

describe('AdStatusStamps', () => {
  test('keeps only company, new and urgent status cues', () => {
    render(
      <AdStatusStamps
        badges={{ promoted: false, highlighted: false, company: true, isNew: true, urgent: true }}
        locale="mk"
      />,
    )

    expect(screen.getByText('Компанија')).toBeTruthy()
    expect(screen.getByText('Ново')).toBeTruthy()
    expect(screen.getByText('Итно')).toBeTruthy()
    expect(screen.queryByText('Ново денес')).toBeNull()
    expect(screen.queryByText(/Намалена/)).toBeNull()
  })

  test('renders a computed discount percent next to the price', () => {
    render(
      <AdDiscountBadge
        price={{ kind: 'fixed', amount: 8800, currency: 'EUR', previousAmount: 10000 }}
        locale="mk"
      />,
    )

    expect(screen.getByText('Намалена −12%')).toBeTruthy()
  })
})

describe('SpecLine', () => {
  test('renders one inline value-aware metadata line and hides a repeated identity', async () => {
    const user = userEvent.setup()
    const tokens = buildSpecTokens(presentSpecs(specRows, 'mk'), 24, 'Автомобили')
    render(
      <SpecLine
        identity={{ kind: 'brand', logoName: 'VW Volkswagen', text: 'VW Volkswagen Golf 7' }}
        tokens={tokens}
        locale="mk"
        title="VW Golf 7 2.0 TDI"
        max={4}
      />,
    )

    expect(document.querySelector('[data-spec-line]')).not.toBeNull()
    expect(document.querySelector('[data-spec-tile]')).toBeNull()
    expect(document.querySelector('[data-spec-cell]')).toBeNull()
    // The brand is already in the title, so only the logo leads the line.
    expect(screen.queryByText('VW Volkswagen Golf 7')).toBeNull()
    expect(document.querySelector('[style*="/logos/brands/volkswagen.svg"]')).not.toBeNull()
    expect(document.querySelector('img[src="/illustrations/subjects/fuel.svg"]')).not.toBeNull()
    expect(
      document.querySelector('img[src="/illustrations/subjects/gearbox-auto.svg"]'),
    ).not.toBeNull()
    expect(screen.getByText('2020')).toBeTruthy()

    const overflow = screen.getByRole('button', { name: '+2' })
    await user.click(overflow)
    const dialog = screen.getByRole('dialog', { name: 'Карактеристики' })
    expect(within(dialog).getByText('Долг непознат опис што треба да се прикаже')).toBeTruthy()
    expect(dialog.querySelectorAll('[data-spec-cell="passport"]')).toHaveLength(6)
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })

  test('keeps a non-repeated identity text inline when it adds information', () => {
    const view = buildSpecView(
      presentSpecs(
        [
          { propertyId: 1, label: 'Тип на стан', value: 'Стан' },
          { propertyId: 2, label: 'Соби', value: '2' },
          { propertyId: 3, label: 'Површина', value: '58 m²' },
          { propertyId: 4, label: 'Спрат', value: '3' },
        ],
        'mk',
      ),
      { categoryId: 159, categoryName: 'Станови', locale: 'mk' },
    )
    render(
      <SpecLine
        identity={view.identity}
        tokens={view.tokens}
        locale="mk"
        title="Светол стан во Центар"
        max={4}
      />,
    )

    expect(screen.getByText('Стан · 2 соби · 58 m²')).toBeTruthy()
    expect(document.querySelector('[data-spec-tile]')).toBeNull()
    expect(document.querySelector('[data-spec-cell]')).toBeNull()
  })
})

describe('toExcerpt', () => {
  test('normalizes whitespace, strips decorative symbols, truncates on a word boundary', () => {
    expect(toExcerpt(null)).toBeNull()
    expect(toExcerpt('   ')).toBeNull()
    expect(toExcerpt('  short   text\n')).toBe('short text')
    expect(toExcerpt('🚗 Продава ✅ одлична состојба ❗')).toBe('Продава одлична состојба')
    expect(toExcerpt('alpha beta gamma delta', 12)).toBe('alpha beta…')
    expect(toExcerpt('word one, two', 9)).toBe('word one…')
  })
})

function waitUntil(condition: () => boolean, timeoutMs = 1000): Promise<void> {
  const startedAt = Date.now()
  return new Promise((resolve, reject) => {
    const poll = () => {
      if (condition()) {
        resolve()
        return
      }
      if (Date.now() - startedAt > timeoutMs) {
        reject(new Error('Timed out waiting for condition'))
        return
      }
      setTimeout(poll, 5)
    }
    poll()
  })
}

function makeEnrichment(id: number): RowEnrichment {
  return { descriptionExcerpt: `Description ${id}`, specs: [] }
}

describe('createRowEnrichmentBatcher', () => {
  test('schedules the next batch after a full batch so all queued rows enrich', async () => {
    const cache = new Map<number, RowEnrichment | null>()
    const calls: number[][] = []
    const batcher = createRowEnrichmentBatcher({
      delayMs: 1,
      getCached: (id) => cache.get(id),
      setCached: (id, value) => {
        cache.set(id, value)
      },
      fetchEnrichments: async (ids) => {
        calls.push(ids)
        const result: Record<string, RowEnrichment> = {}
        for (const id of ids) result[String(id)] = makeEnrichment(id)
        return result
      },
    })
    try {
      for (let id = 1; id <= 14; id++) batcher.request(id)
      await waitUntil(() => cache.size === 14)
      expect(calls).toEqual([
        [1, 2, 3, 4, 5, 6],
        [7, 8, 9, 10, 11, 12],
        [13, 14],
      ])
      expect(cache.get(14)).toEqual(makeEnrichment(14))
    } finally {
      batcher.dispose()
    }
  })

  test('retries a failed batch once and then resolves ids to null', async () => {
    const cache = new Map<number, RowEnrichment | null>()
    const calls: number[][] = []
    const errors: string[] = []
    let failures = 1
    const batcher = createRowEnrichmentBatcher({
      delayMs: 1,
      getCached: (id) => cache.get(id),
      setCached: (id, value) => {
        cache.set(id, value)
      },
      onError: (error) => {
        errors.push(error instanceof Error ? error.message : String(error))
      },
      fetchEnrichments: async (ids) => {
        calls.push([...ids])
        if (failures > 0) {
          failures -= 1
          throw new Error('network down')
        }
        const result: Record<string, RowEnrichment> = {}
        for (const id of ids) result[String(id)] = makeEnrichment(id)
        return result
      },
    })
    try {
      batcher.request(1)
      batcher.request(2)
      await waitUntil(() => cache.size === 2)
      expect(calls).toEqual([
        [1, 2],
        [1, 2],
      ])
      expect(errors).toEqual(['network down'])
      expect(cache.get(1)).toEqual(makeEnrichment(1))
      expect(cache.get(2)).toEqual(makeEnrichment(2))
    } finally {
      batcher.dispose()
    }

    const failingCache = new Map<number, RowEnrichment | null>()
    let attempts = 0
    const failingBatcher = createRowEnrichmentBatcher({
      delayMs: 1,
      getCached: (id) => failingCache.get(id),
      setCached: (id, value) => {
        failingCache.set(id, value)
      },
      fetchEnrichments: async () => {
        attempts += 1
        throw new Error('still down')
      },
    })
    try {
      failingBatcher.request(3)
      await waitUntil(() => failingCache.has(3))
      expect(attempts).toBe(2)
      expect(failingCache.get(3)).toBeNull()
    } finally {
      failingBatcher.dispose()
    }
  })

  test('resolves ids missing from a successful batch to null', async () => {
    const cache = new Map<number, RowEnrichment | null>()
    const batcher = createRowEnrichmentBatcher({
      delayMs: 1,
      getCached: (id) => cache.get(id),
      setCached: (id, value) => {
        cache.set(id, value)
      },
      fetchEnrichments: async () => ({ '2': makeEnrichment(2) }),
    })
    try {
      batcher.request(2)
      batcher.request(3)
      await waitUntil(() => cache.size === 2)
      expect(cache.get(2)).toEqual(makeEnrichment(2))
      expect(cache.get(3)).toBeNull()
    } finally {
      batcher.dispose()
    }
  })
})
