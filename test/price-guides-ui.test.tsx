import { afterEach, describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'

import { PriceGuideIndexPage } from '#/features/prices/PriceGuideIndexPage'
import { PriceGuidePage } from '#/features/prices/PriceGuidePage'
import type { AdSummary, Locale } from '#/lib/domain'
import { ensureLocalStoreHydrated } from '#/lib/local-store'
import {
  PRICE_GUIDES,
  resolvePriceGuide,
  type PriceGuideAvailableData,
  type PriceGuideData,
  type PriceGuideSeed,
} from '#/lib/price-guides'

class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}

const originalIntersectionObserver = globalThis.IntersectionObserver

function installNoopIntersectionObserver(): void {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: NoopIntersectionObserver,
  })
}

afterEach(() => {
  if (originalIntersectionObserver) {
    Object.defineProperty(globalThis, 'IntersectionObserver', {
      configurable: true,
      writable: true,
      value: originalIntersectionObserver,
    })
  } else {
    Reflect.deleteProperty(globalThis, 'IntersectionObserver')
  }
})

function seedOf(slug: string): PriceGuideSeed {
  const seed = resolvePriceGuide(slug)
  if (!seed) throw new Error(`missing guide fixture: ${slug}`)
  return seed
}

function makeAd(id: number, title: string): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 6500, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

function availableData(overrides: Partial<PriceGuideAvailableData> = {}): PriceGuideAvailableData {
  const seed = seedOf('bmw-118')
  return {
    available: true,
    seed,
    filters: { f31: '84', f32: '321' },
    criteria: [
      { key: 'f31', label: 'Марка', labelEn: 'Brand', value: 'BMW' },
      { key: 'f32', label: 'Модел', labelEn: 'Model', value: '118' },
    ],
    stats: {
      sampleSize: 12,
      min: 4000,
      median: 5500,
      max: 7000,
      typicalLow: 4750,
      typicalHigh: 6250,
      currency: 'EUR',
    },
    yearBands: [
      {
        key: '2016-2020',
        label: '2016–2020',
        labelEn: '2016–2020',
        from: 2016,
        to: 2020,
        stats: {
          sampleSize: 5,
          min: 8000,
          median: 8400,
          max: 8800,
          typicalLow: 8000,
          typicalHigh: 8800,
          currency: 'EUR',
        },
      },
    ],
    activeListings: [makeAd(111, 'BMW 118d 2018')],
    activeListingsUnavailable: false,
    sourceTotal: 42,
    searchState: { cat: 24, f31: '84', f32: '321' },
    searchQuery: '?cat=24&f31=84&f32=321',
    ...overrides,
  }
}

async function renderInRouter(node: ReactNode, locale: Locale = 'en') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const pageRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <>{node}</>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <p>Ad</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([pageRoute, adRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
  })
  await ensureLocalStoreHydrated()
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

describe('PriceGuidePage', () => {
  test('renders overall stats, year bands, active listings and exact filtered search links', async () => {
    installNoopIntersectionObserver()
    const seed = seedOf('bmw-118')
    await renderInRouter(<PriceGuidePage locale="en" seed={seed} data={availableData()} />, 'en')

    expect(screen.getByRole('heading', { level: 1, name: 'BMW 118 prices by year' })).toBeTruthy()
    expect(screen.getByText('Based on 12 comparable active listings')).toBeTruthy()
    expect(screen.getByText('€4,750')).toBeTruthy()
    expect(screen.getByText('€5,500')).toBeTruthy()
    expect(screen.getByText('€6,250')).toBeTruthy()
    expect(screen.getByText('Brand: BMW')).toBeTruthy()
    expect(screen.getByText('Model: 118')).toBeTruthy()
    expect(
      screen.getByText(/Estimate from comparable active listings after trimming extreme prices/),
    ).toBeTruthy()

    const bandRow = screen.getByRole('row', { name: /2016–2020/ })
    expect(within(bandRow).getByText('€8,000 – €8,800')).toBeTruthy()
    expect(within(bandRow).getByText('€8,400')).toBeTruthy()
    expect(within(bandRow).getByText('5')).toBeTruthy()

    const listingLink = screen.getByRole('link', { name: 'BMW 118d 2018' })
    expect(listingLink.getAttribute('href')).toBe('/en/ad/111')
    expect(screen.getByText('Source total from Reklama5: 42')).toBeTruthy()

    const filteredLinks = screen.getAllByRole('link', { name: /Open filtered listings/ })
    expect(filteredLinks.length).toBeGreaterThan(0)
    const href = filteredLinks[0]?.getAttribute('href') ?? ''
    expect(href.startsWith('/en/search?')).toBe(true)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('cat')).toBe('24')
    expect(params.get('f31')).toBe('84')
    expect(params.get('f32')).toBe('321')
    expect(params.has('page')).toBe(false)

    const links = screen.getAllByRole('link')
    expect(links.some((link) => link.getAttribute('href') === '/en/b/bmw')).toBe(true)
    expect(links.some((link) => link.getAttribute('href') === '/en/c/vozila')).toBe(true)
    expect(links.some((link) => link.getAttribute('href') === '/en/prices')).toBe(true)
  })

  test('renders bilingual model guidance, related guide links, methodology and limitations', async () => {
    installNoopIntersectionObserver()
    const seed = seedOf('bmw-118')
    const enView = await renderInRouter(
      <PriceGuidePage locale="en" seed={seed} data={availableData()} />,
      'en',
    )
    expect(screen.getByRole('heading', { level: 2, name: 'BMW 118: what to know' })).toBeTruthy()
    expect(screen.getByText(/The BMW 118 is a premium compact/)).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 3, name: 'What to check when buying' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'How it compares' })).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Similar models to compare' }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: /Audi A4/ }).getAttribute('href')).toBe(
      '/en/prices/audi-a4',
    )
    expect(
      screen.getByRole('heading', { level: 3, name: 'How these estimates are calculated' }),
    ).toBeTruthy()
    expect(screen.getByText(/Only active fixed-price listings for the model are used/)).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Limitations' })).toBeTruthy()
    expect(
      screen.getByText(/asking prices on active listings, not completed sale prices/),
    ).toBeTruthy()
    enView.unmount()

    await renderInRouter(<PriceGuidePage locale="mk" seed={seed} data={availableData()} />, 'mk')
    expect(screen.getByRole('heading', { level: 2, name: 'Што да знаете за BMW 118' })).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Слични модели за споредба' }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: /Audi A4/ }).getAttribute('href')).toBe(
      '/mk/prices/audi-a4',
    )
    expect(
      screen.getByRole('heading', { level: 3, name: 'Како се пресметуваат проценките' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Ограничувања' })).toBeTruthy()
    expect(screen.getByText(/Се земаат само активни огласи со фиксна цена/)).toBeTruthy()
  })

  test('renders calm truthful empty and unavailable states', async () => {
    const seed = seedOf('bmw-118')
    const emptyView = await renderInRouter(
      <PriceGuidePage
        locale="mk"
        seed={seed}
        data={availableData({
          stats: null,
          yearBands: [],
          activeListings: [],
          sourceTotal: 0,
          searchQuery: '?cat=24&f31=84&f32=321',
        })}
      />,
      'mk',
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Цени за BMW 118 по години' }),
    ).toBeTruthy()
    expect(screen.getByText('Сè уште нема доволно споредливи огласи.')).toBeTruthy()
    expect(screen.getByText('Нема доволно податоци по годишни групи.')).toBeTruthy()
    expect(screen.getByText('Моментално нема активни огласи за BMW 118.')).toBeTruthy()
    emptyView.unmount()

    await renderInRouter(
      <PriceGuidePage
        locale="en"
        seed={seed}
        data={{ available: false, reason: 'model-unavailable' } satisfies PriceGuideData}
      />,
      'en',
    )
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'This model is not available in the filters right now.',
      }),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Prices by year' })).toBeNull()
    const links = screen.getAllByRole('link')
    const fallbackSearch = links.find((link) =>
      (link.getAttribute('href') ?? '').startsWith('/en/search?'),
    )
    expect(fallbackSearch?.getAttribute('href')).toBe('/en/search?cat=24&f31=84')
  })

  test('reports upstream unavailability without fabricating listings or stats', async () => {
    const seed = seedOf('bmw-118')
    await renderInRouter(
      <PriceGuidePage
        locale="en"
        seed={seed}
        data={{ available: false, reason: 'upstream-unavailable' }}
      />,
      'en',
    )
    expect(screen.getByText('Price data is unavailable right now.')).toBeTruthy()
    expect(screen.queryByText(/Typical low/)).toBeNull()
    expect(screen.queryByText(/Source total from Reklama5/)).toBeNull()
  })
})

describe('PriceGuideIndexPage', () => {
  test('renders static guide links grouped by model without live counts', () => {
    render(<PriceGuideIndexPage locale="en" />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Car prices by model and year' }),
    ).toBeTruthy()
    const links = screen.getAllByRole('link')
    for (const seed of PRICE_GUIDES) {
      expect(links.some((link) => link.getAttribute('href') === `/en/prices/${seed.slug}`)).toBe(
        true,
      )
    }
    expect(links.some((link) => link.getAttribute('href') === '/en/prices/bmw-118')).toBe(true)
    expect(
      links.some((link) => (link.getAttribute('href') ?? '').startsWith('/en/search?cat=24')),
    ).toBe(true)
    expect(links.some((link) => link.getAttribute('href') === '/en/c/vozila')).toBe(true)
    expect(screen.queryByText(/Source total/)).toBeNull()
    expect(screen.queryByText(/Typical low/)).toBeNull()
    expect(screen.getByText(/not an official valuation/i)).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 3, name: 'How these estimates are calculated' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Limitations' })).toBeTruthy()
    expect(screen.getByText(/Volkswagen Passat: estimated prices/)).toBeTruthy()
    expect(screen.getByText(/Toyota Corolla: estimated prices/)).toBeTruthy()
  })

  test('localizes the index heading in Macedonian', () => {
    render(<PriceGuideIndexPage locale="mk" />)
    expect(
      screen.getByRole('heading', { level: 1, name: 'Цени за автомобили по модел и години' }),
    ).toBeTruthy()
  })
})
