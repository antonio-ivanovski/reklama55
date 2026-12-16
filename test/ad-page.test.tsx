import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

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

import { AdPage } from '#/features/ads/AdPage'
import type { AdDetail, Locale } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'

class NoopIntersectionObserver {
  readonly root = null
  readonly rootMargin = ''
  readonly thresholds: readonly number[] = []
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

const originalIntersectionObserver = globalThis.IntersectionObserver

beforeEach(async () => {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: NoopIntersectionObserver,
  })
  await resetLocalStoreForTests()
  await ensureLocalStoreHydrated()
})

function makeAd(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    id: 42,
    title: 'Тест оглас',
    price: { kind: 'fixed', amount: 5200, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-12-15T10:00:00.000Z',
    dateLabel: null,
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    description: 'Опис на огласот',
    specs: [{ propertyId: 1, label: 'Гориво', value: 'Бензин' }],
    latitude: 41.9981,
    longitude: 21.4254,
    locationText: 'Скопје',
    categoryText: 'Автомобили',
    seller: {
      id: 7,
      name: 'Мурат С',
      city: 'Скопје',
      municipality: 'Бутел',
      phone: '+389 70 000 000',
      email: 'seller@example.com',
      website: null,
      isVerified: true,
      isPremium: false,
      isCompany: false,
      logoUrl: null,
    },
    originalUrl: 'https://reklama5.mk/AdDetails?ad=42',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

function closestSection(element: HTMLElement | null): HTMLElement {
  const section = element?.closest('section')
  if (!section) throw new Error('Expected element inside a section')
  return section
}

async function renderAdPage(ad: AdDetail, locale: Locale = 'mk') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => (
      <QueryClientProvider client={queryClient}>
        <AdPage locale={locale} ad={ad} similar={[]} />
      </QueryClientProvider>
    ),
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <p>search</p>,
  })
  const agentRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/agent',
    component: () => <p>agent</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([indexRoute, searchRoute, agentRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('AdPage three-card detail layout', () => {
  test('merges specs then description into one card and links the header location to the map', async () => {
    await renderAdPage(makeAd())

    const specsHeading = screen.getByRole('heading', { name: 'Карактеристики' })
    const descriptionHeading = screen.getByRole('heading', { name: 'Опис' })
    const detailsCard = closestSection(specsHeading)
    expect(descriptionHeading.closest('section')).toBe(detailsCard)
    expect(
      within(detailsCard)
        .getAllByRole('heading')
        .map((heading) => heading.textContent?.trim()),
    ).toEqual(['Карактеристики', 'Опис'])
    expect(descriptionHeading.parentElement?.className).toContain('border-t')

    const mapLink = screen.getByRole('link', { name: 'Скопје' })
    expect(mapLink.getAttribute('href')).toContain('openstreetmap.org')
    expect(mapLink.getAttribute('href')).toContain('mlat=41.9981')
    expect(mapLink.getAttribute('target')).toBe('_blank')

    expect(screen.queryByRole('heading', { name: 'Локација' })).toBeNull()
    expect(screen.queryByText('Објавено')).toBeNull()
    expect(screen.queryByText('слики')).toBeNull()

    const sellerSection = closestSection(screen.getByText('Продавач'))
    expect(
      within(sellerSection).getByRole('heading', { name: 'Паметно пред состанок' }),
    ).toBeTruthy()
    const reportLink = within(sellerSection).getByRole('link', {
      name: 'Пријави оглас на изворот',
    })
    expect(reportLink.getAttribute('href')).toBe('https://reklama5.mk/AdDetails?ad=42')
    const sourceLink = within(sellerSection).getByRole('link', {
      name: 'Види на изворот',
    })
    expect(sourceLink.getAttribute('href')).toBe('https://reklama5.mk/AdDetails?ad=42')
    expect(within(sellerSection).getByRole('button', { name: 'Прикажи телефон' })).toBeTruthy()

    const priceContextButton = screen.getByRole('button', { name: 'Прикажи проценка' })
    expect(sellerSection.contains(priceContextButton)).toBe(false)
  })

  test('keeps a description-only card without an empty specs shell or stray divider', async () => {
    await renderAdPage(
      makeAd({
        specs: [],
        description: 'Само опис',
        latitude: null,
        longitude: null,
        locationText: 'Битола',
      }),
    )

    expect(screen.queryByRole('heading', { name: 'Карактеристики' })).toBeNull()
    const descriptionHeading = screen.getByRole('heading', { name: 'Опис' })
    expect(descriptionHeading.closest('section')).not.toBeNull()
    expect(descriptionHeading.parentElement?.className ?? '').not.toContain('border-t')
    expect(screen.queryByRole('link', { name: 'Битола' })).toBeNull()
    expect(screen.getByText('Битола')).toBeTruthy()
  })

  test('shows the header map link without location text and omits the empty details card', async () => {
    await renderAdPage(makeAd({ specs: [], description: '', locationText: null }), 'en')

    const mapLink = screen.getByRole('link', { name: 'Open on map' })
    expect(mapLink.getAttribute('href')).toContain('openstreetmap.org')
    expect(screen.queryByRole('heading', { name: 'Details' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Description' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Location' })).toBeNull()
  })
})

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
