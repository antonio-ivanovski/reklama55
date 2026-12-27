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

import { BrowseIndexPage } from '#/features/browse/BrowseIndexPage'
import { BrowseLandingPage } from '#/features/browse/BrowseLandingPage'
import { BRAND_HUBS } from '#/lib/brand-hubs'
import {
  BROWSE_CATEGORIES,
  BROWSE_CITIES,
  BROWSE_CITY_GUIDE_LANDINGS,
  BROWSE_LANDINGS,
  browseLandingSlug,
  resolveBrowseLanding,
  type BrowseLanding,
} from '#/lib/browse'
import { CURATED_CATEGORIES } from '#/lib/catalog'
import type { AdSummary, SearchPageResult } from '#/lib/domain'
import { ensureLocalStoreHydrated } from '#/lib/local-store'
import { PRICE_GUIDES } from '#/lib/price-guides'
import { parseSearchUrl } from '#/lib/search-params'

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

function landing(slug: string): BrowseLanding {
  const found = resolveBrowseLanding(slug)
  if (!found) throw new Error(`missing browse landing fixture: ${slug}`)
  return found
}

function ad(id: number, title: string, promoted = false): AdSummary {
  return {
    id,
    title,
    price: { kind: 'fixed', amount: 8500, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Скопје',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: null,
    dateLabel: null,
    specs: ['2019', '120.000 km'],
    badges: { promoted, highlighted: false, company: false, isNew: false, urgent: false },
  }
}

const carResult: SearchPageResult = {
  timeline: [
    { kind: 'ad', ad: ad(101, 'BMW 320d 2019', true) },
    { kind: 'ad', ad: ad(102, 'Audi A4 2.0 TDI 2018') },
  ],
  nextCursor: 'cursor:test',
  total: 987,
  windowCapped: false,
}

const emptyResult: SearchPageResult = {
  timeline: [],
  nextCursor: null,
  total: 0,
  windowCapped: false,
}

async function renderInRouter(node: ReactNode, initialEntry: string) {
  installNoopIntersectionObserver()
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const page = (path: string, label: string, component?: () => ReactNode) =>
    createRoute({
      getParentRoute: () => localeRoute,
      path,
      component: component ?? (() => <p>{label}</p>),
    })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    validateSearch: (search: Record<string, unknown>) => parseSearchUrl(search),
    component: () => <p>search</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([
        page('/', 'home'),
        searchRoute,
        page('/browse', 'browse', () => <>{node}</>),
        page('/browse/$slug', 'browse-landing', () => <>{node}</>),
        page('/c/$slug', 'category-hub'),
        page('/b/$slug', 'brand-hub'),
        page('/prices', 'prices'),
        page('/prices/$slug', 'price-guide'),
        page('/ad/$adId', 'ad'),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  await ensureLocalStoreHydrated()
  await router.load()
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}

function searchLinks(): HTMLElement[] {
  return screen
    .getAllByRole('link')
    .filter((link) => (link.getAttribute('href') ?? '').startsWith('/en/search'))
}

describe('BrowseIndexPage', () => {
  test('renders the complete HTML directory with every landing, hub and guide link', async () => {
    await renderInRouter(<BrowseIndexPage locale="en" />, '/en/browse')

    expect(
      screen.getByRole('heading', { level: 1, name: 'Browse listings by city and category' }),
    ).toBeTruthy()
    expect(screen.getByText(/Curated overview/)).toBeTruthy()
    expect(screen.getByText(/cars, apartments, mobile phones and laptops/)).toBeTruthy()

    const links = screen.getAllByRole('link')
    const hrefs = links.map((link) => link.getAttribute('href') ?? '')

    for (const item of BROWSE_LANDINGS) {
      expect(hrefs).toContain(`/en/browse/${item.slug}`)
    }
    for (const category of BROWSE_CATEGORIES) {
      expect(hrefs).toContain(`/en/browse/${category.slug}`)
      expect(screen.getAllByText(category.en).length).toBeGreaterThan(0)
    }
    for (const city of BROWSE_CITIES) {
      expect(hrefs).toContain(`/en/browse/${city.slug}`)
    }
    for (const combo of BROWSE_CITY_GUIDE_LANDINGS) {
      expect(
        within(
          screen.getByRole('link', { name: `${combo.category.en} in ${combo.city.en}` }),
        ).getByText(combo.category.en),
      ).toBeTruthy()
    }

    for (const category of CURATED_CATEGORIES) {
      expect(hrefs).toContain(`/en/c/${category.slug}`)
    }
    for (const brand of BRAND_HUBS) {
      expect(hrefs).toContain(`/en/b/${brand.slug}`)
    }
    for (const seed of PRICE_GUIDES) {
      expect(hrefs).toContain(`/en/prices/${seed.slug}`)
    }
    expect(hrefs).toContain('/en/prices')

    // Only the clean base search link appears here; no redirecting clean landings.
    const search = hrefs.filter((href) => href.startsWith('/en/search'))
    expect(search).toEqual(['/en/search'])
    expect(new Set(hrefs.filter((href) => href.startsWith('/en/browse'))).size).toBe(
      BROWSE_LANDINGS.length,
    )
  })

  test('localizes the index heading and directory copy in Macedonian', async () => {
    await renderInRouter(<BrowseIndexPage locale="mk" />, '/mk/browse')

    expect(
      screen.getByRole('heading', { level: 1, name: 'Разгледај огласи по град и категорија' }),
    ).toBeTruthy()
    expect(screen.getByText(/Куриран преглед/)).toBeTruthy()
    expect(screen.getByText(/Градови и градски водичи/)).toBeTruthy()
    expect(screen.getAllByText('Сите огласи во градот').length).toBeGreaterThan(0)
  })
})

describe('BrowseLandingPage', () => {
  test('renders a city/category landing with real listings, breadcrumbs and non-redirecting search CTAs', async () => {
    const combo = landing('skopje-avtomobili')
    await renderInRouter(
      <BrowseLandingPage locale="en" landing={combo} result={carResult} />,
      '/en/browse/skopje-avtomobili',
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Cars in Skopje' })).toBeTruthy()
    expect(screen.getAllByText(/987/).length).toBeGreaterThan(0)
    expect(screen.getByText('BMW 320d 2019')).toBeTruthy()
    expect(screen.getByText('Audi A4 2.0 TDI 2018')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'BMW 320d 2019' }).getAttribute('href')).toBe(
      '/en/ad/101',
    )
    expect(screen.getAllByText(/Compare brand, model, fuel/).length).toBeGreaterThan(0)

    const breadcrumb = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(breadcrumb).getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/en')
    expect(within(breadcrumb).getByRole('link', { name: 'Browse' }).getAttribute('href')).toBe(
      '/en/browse',
    )
    expect(within(breadcrumb).getByRole('link', { name: 'Skopje' }).getAttribute('href')).toBe(
      '/en/browse/skopje',
    )
    expect(within(breadcrumb).getByText('Cars in Skopje')).toBeTruthy()

    const links = screen.getAllByRole('link')
    const hrefs = links.map((link) => link.getAttribute('href') ?? '')
    expect(hrefs).toContain('/en/browse/skopje')
    expect(hrefs).toContain('/en/browse/avtomobili')
    expect(hrefs).toContain('/en/c/vozila')
    expect(hrefs).toContain('/en/browse/skopje-stanovi')
    expect(hrefs).toContain('/en/browse/bitola-avtomobili')
    expect(hrefs).toContain('/en/b/bmw')
    expect(hrefs).toContain('/en/prices/bmw-118')
    expect(hrefs).toContain('/en/browse')
    expect(hrefs).not.toContain('/en/browse/skopje-avtomobili')

    const search = searchLinks()
    expect(hrefs).toContain('/en/search?cat=24&city=1&mode=all')
    expect(search.length).toBeGreaterThan(0)
    for (const link of search) {
      const href = link.getAttribute('href') ?? ''
      const query = href.includes('?') ? href.slice(href.indexOf('?') + 1) : ''
      if (new URLSearchParams(query).get('mode') === 'all') continue
      const state = parseSearchUrl(Object.fromEntries(new URLSearchParams(query)))
      expect(browseLandingSlug(state)).toBeNull()
    }
    expect(search.some((link) => link.getAttribute('href') === '/en/search')).toBe(true)
    const refined = search.find((link) =>
      (link.getAttribute('href') ?? '').includes('sort=price_asc'),
    )
    expect(refined?.getAttribute('href')).toBe('/en/search?cat=24&city=1&sort=price_asc')
    expect(refined?.textContent).toContain('Open in search · Price ↑')
  })

  test('renders a sparse city landing honestly with empty-state alternatives', async () => {
    const city = landing('skopje')
    if (city.kind !== 'city') throw new Error('expected a city landing fixture')
    await renderInRouter(
      <BrowseLandingPage locale="mk" landing={city} result={emptyResult} />,
      '/mk/browse/skopje',
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Огласи во Скопје' })).toBeTruthy()
    expect(
      screen.getByRole('heading', { level: 3, name: 'Моментално нема активни огласи тука.' }),
    ).toBeTruthy()
    expect(screen.getAllByText('Отвори го именикот').length).toBeGreaterThan(0)

    const links = screen.getAllByRole('link')
    const hrefs = links.map((link) => link.getAttribute('href') ?? '')
    for (const combo of BROWSE_CITY_GUIDE_LANDINGS.filter(
      (item) => item.city.id === city.city.id,
    )) {
      expect(hrefs).toContain(`/mk/browse/${combo.slug}`)
    }
    expect(hrefs).toContain('/mk/browse/bitola')
    expect(hrefs).toContain('/mk/browse/avtomobili')
    expect(hrefs).not.toContain('/mk/browse/skopje')
    expect(hrefs).toContain('/mk/search?city=1&mode=all')
  })

  test('renders a category-only landing with sibling, city-guide, brand and price links', async () => {
    const cars = landing('avtomobili')
    await renderInRouter(
      <BrowseLandingPage locale="en" landing={cars} result={carResult} />,
      '/en/browse/avtomobili',
    )

    expect(
      screen.getByRole('heading', { level: 1, name: 'Cars across North Macedonia' }),
    ).toBeTruthy()
    const links = screen.getAllByRole('link')
    const hrefs = links.map((link) => link.getAttribute('href') ?? '')
    expect(hrefs).toContain('/en/c/vozila')
    expect(hrefs).toContain('/en/browse/gumi')
    expect(hrefs).toContain('/en/browse/skopje-avtomobili')
    expect(hrefs).toContain('/en/b/bmw')
    expect(hrefs).toContain('/en/prices/bmw-118')
    expect(hrefs).not.toContain('/en/browse/avtomobili')

    const refined = searchLinks().find((link) =>
      (link.getAttribute('href') ?? '').includes('sort=price_asc'),
    )
    expect(refined?.getAttribute('href')).toBe('/en/search?cat=24&sort=price_asc')
  })

  test('localizes city/category headings in Macedonian', async () => {
    const miscellaneous = landing('ohrid-stanovi')
    await renderInRouter(
      <BrowseLandingPage locale="mk" landing={miscellaneous} result={emptyResult} />,
      '/mk/browse/ohrid-stanovi',
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Станови во Охрид' })).toBeTruthy()
    expect(screen.getByText(/Моментално нема активни огласи за оваа комбинација/)).toBeTruthy()
    expect(screen.getAllByText(/независен, некомерцијален експеримент/).length).toBeGreaterThan(0)
  })
})

describe('BrowseLandingPage locale helper', () => {
  test('keeps the four useful city categories in the landing matrix', () => {
    const categoryIds = BROWSE_CITY_GUIDE_LANDINGS.map((item) => item.category.id)
    expect(new Set(categoryIds)).toEqual(new Set([24, 159, 559, 582]))
    expect(BROWSE_CATEGORIES.filter((category) => category.cityGuide)).toHaveLength(4)
    expect(BROWSE_CITIES).toHaveLength(8)
  })
})
