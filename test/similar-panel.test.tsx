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
import userEvent from '@testing-library/user-event'
import { useState, type ReactNode } from 'react'

import { AdPage } from '#/features/ads/AdPage'
import { SimilarPanel, SimilarPanelContent } from '#/features/ads/SimilarPanel'
import type { AdDetail, AdSummary, Locale } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'
import type { SearchUrlState } from '#/lib/search-params'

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
const originalFetch = globalThis.fetch
const guestFetch = Object.assign(
  async () =>
    new Response(JSON.stringify({ authenticated: false, user: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  { preconnect: () => undefined },
) as typeof fetch

beforeEach(async () => {
  Object.defineProperty(globalThis, 'IntersectionObserver', {
    configurable: true,
    writable: true,
    value: NoopIntersectionObserver,
  })
  globalThis.fetch = guestFetch
  await resetLocalStoreForTests()
  await ensureLocalStoreHydrated()
})

afterEach(() => {
  globalThis.fetch = originalFetch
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

function parseFlatSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
  return Object.fromEntries(params)
}

function stringifyFlatSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'object') params.set(key, JSON.stringify(value))
    else if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'bigint'
    ) {
      params.set(key, String(value))
    }
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

function makeAd(id: number, overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id,
    title: `Similar ad ${id}`,
    price: { kind: 'fixed', amount: 5000 + id, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 1,
    cityName: 'Skopje',
    categoryId: 24,
    categoryName: 'Cars',
    publishedAt: '2026-12-15T10:00:00.000Z',
    dateLabel: null,
    specs: [],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

function closestArticle(element: HTMLElement): HTMLElement {
  const article = element.closest('article')
  if (!article) throw new Error('Expected element inside an article')
  return article
}

function makeSimilarItems(prefix: string): AdSummary[] {
  return Array.from({ length: 24 }, (_, index) =>
    makeAd(index + 1, { title: `${prefix} ${index + 1}` }),
  )
}

function makeAdDetail(overrides: Partial<AdDetail> = {}): AdDetail {
  return {
    ...makeAd(42),
    description: 'Listing description',
    specs: [{ propertyId: 31, label: 'Марка', value: 'BMW' }],
    latitude: null,
    longitude: null,
    locationText: 'Skopje',
    categoryText: 'Cars',
    seller: null,
    originalUrl: 'https://reklama5.mk/AdDetails?ad=42',
    videoUrl: null,
    adType: null,
    ...overrides,
  }
}

const choices = [
  { key: 'f31', label: 'Марка', value: 'BMW', propertyId: 31 },
  { key: 'f32', label: 'Модел', value: '320', propertyId: 32, parentKey: 'f31' },
  { key: 'f33', label: 'Година', value: '2015', propertyId: 33 },
]

interface SimilarResponse {
  items: AdSummary[]
  choices: typeof choices
  selected: string[]
  search: SearchUrlState | null
  matches?: Record<string, string[]>
  priceBand?: { from: number; to: number } | null
}

function response(overrides: Partial<SimilarResponse> = {}): SimilarResponse {
  return {
    items: [makeAd(1), makeAd(2)],
    choices,
    selected: ['f31', 'f32'],
    search: { cat: 24, f31: '84' },
    ...overrides,
  }
}

async function renderInRouter(element: ReactNode, queryClient: QueryClient, locale: Locale = 'en') {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <QueryClientProvider client={queryClient}>{element}</QueryClientProvider>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <p>search</p>,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => <p>ad</p>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute, adRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

function seededQueryClient(entries: Array<[readonly unknown[], unknown]>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  for (const [key, data] of entries) queryClient.setQueryData(key, data)
  return queryClient
}

function closestSection(element: HTMLElement | null): HTMLElement {
  const section = element?.closest('section')
  if (!section) throw new Error('Expected element inside a section')
  return section
}

function PanelSwitcher() {
  const [adId, setAdId] = useState(42)
  return (
    <div>
      <button type="button" onClick={() => setAdId(43)}>
        Switch ad
      </button>
      <SimilarPanel adId={adId} locale="en" />
    </div>
  )
}

describe('SimilarPanel', () => {
  test('shows mapped spec chips, modes, cards and the exact view-all search link', async () => {
    const queryClient = seededQueryClient([[['ad-similar', 42, 'auto', null], response()]])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    expect(screen.getByRole('heading', { name: 'Similar listings' })).toBeTruthy()
    const bestMatch = screen.getByRole('button', { name: 'Best match' })
    expect(bestMatch.getAttribute('aria-pressed')).toBe('true')
    expect(bestMatch.className).toContain('cursor-pointer')
    expect(screen.getByRole('button', { name: 'Alternatives' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Similar price' }).getAttribute('aria-pressed')).toBe(
      'false',
    )

    const brandChip = screen.getByRole('button', { name: 'Brand: BMW' })
    const modelChip = screen.getByRole('button', { name: 'Model: 320' })
    const yearChip = screen.getByRole('button', { name: 'Year: 2015' })
    expect(brandChip.getAttribute('aria-pressed')).toBe('true')
    expect(brandChip.className).toContain('cursor-pointer')
    expect(modelChip.getAttribute('aria-pressed')).toBe('true')
    expect(yearChip.getAttribute('aria-pressed')).toBe('false')
    expect(modelChip.hasAttribute('disabled')).toBe(false)
    expect(
      screen.getByText(
        'Presets are flexible and loosen automatically; manually selected details are required to match exactly.',
      ),
    ).toBeTruthy()

    expect(screen.getByText('Similar ad 1')).toBeTruthy()
    expect(screen.getByText('Similar ad 2')).toBeTruthy()

    const viewAll = screen.getByRole('link', { name: /View all results/ })
    const url = new URL(viewAll.getAttribute('href') ?? '', 'https://reklama55.test')
    expect(url.pathname).toBe('/en/search')
    expect(url.searchParams.get('cat')).toBe('24')
    expect(url.searchParams.get('f31')).toBe('84')
    expect(viewAll.className).toContain('cursor-pointer')
    expect(viewAll.parentElement?.className).toContain('justify-center')
    const firstCard = closestArticle(screen.getByText('Similar ad 1'))
    expect(
      firstCard.compareDocumentPosition(viewAll) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  test('switches modes, requests the winning query and clears explicit selection', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'alternatives', null],
        response({
          items: [makeAd(9)],
          selected: ['f33'],
          search: { cat: 24 },
        }),
      ],
      [
        ['ad-similar', 42, 'price', null],
        response({
          items: [makeAd(10)],
          selected: ['f33'],
          search: { cat: 24, priceFrom: 4000, priceTo: 6000 },
        }),
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    await user.click(screen.getByRole('button', { name: 'Alternatives' }))
    expect(screen.getByRole('button', { name: 'Alternatives' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(await screen.findByText('Similar ad 9')).toBeTruthy()
    expect(screen.queryByText('Similar ad 1')).toBeNull()
    expect(screen.getByRole('button', { name: 'Year: 2015' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: 'Brand: BMW' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    // The dependent model stays selectable and selecting it will add its parent brand.
    const modelChip = screen.getByRole('button', { name: 'Model: 320' })
    expect(modelChip.hasAttribute('disabled')).toBe(false)
    expect(modelChip.className).toContain('cursor-pointer')
    expect(screen.queryByText(/first for dependent details/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Similar price' }))
    expect(await screen.findByText('Similar ad 10')).toBeTruthy()
    const viewAll = screen.getByRole('link', { name: /View all results/ })
    const url = new URL(viewAll.getAttribute('href') ?? '', 'https://reklama55.test')
    expect(url.searchParams.get('priceFrom')).toBe('4000')
    expect(url.searchParams.get('priceTo')).toBe('6000')
  })

  test('toggles chips with exact selection, clears dependent children and shows the empty state', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'auto', ['f31']],
        response({ items: [makeAd(9)], selected: ['f31'], search: { cat: 24, f31: '84' } }),
      ],
      [['ad-similar', 42, 'auto', []], response({ items: [], selected: [], search: { cat: 24 } })],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    await user.click(screen.getByRole('button', { name: 'Model: 320' }))
    expect(await screen.findByText('Similar ad 9')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Brand: BMW' }).getAttribute('aria-pressed')).toBe(
      'true',
    )

    // Removing Brand also removes its selected dependent Model in one action.
    await user.click(screen.getByRole('button', { name: 'Brand: BMW' }))
    expect(await screen.findByText('No similar listings match this choice.')).toBeTruthy()
    const brandChip = screen.getByRole('button', { name: 'Brand: BMW' })
    const modelChip = screen.getByRole('button', { name: 'Model: 320' })
    expect(brandChip.getAttribute('aria-pressed')).toBe('false')
    expect(modelChip.getAttribute('aria-pressed')).toBe('false')
    expect(modelChip.hasAttribute('disabled')).toBe(false)
    expect(screen.queryByText(/first for dependent details/)).toBeNull()
    const reset = screen.getByRole('button', { name: 'Reset matching' })
    expect(reset.className).toContain('cursor-pointer')
  })

  test('resets matching from an empty state back to the automatic winning query', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'alternatives', null],
        response({ items: [], selected: ['f33'], search: null }),
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    await user.click(screen.getByRole('button', { name: 'Alternatives' }))
    expect(await screen.findByText('No similar listings match this choice.')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /View all results/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Reset matching' }))
    expect(await screen.findByText('Similar ad 1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Best match' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  test('keeps the mode picker available when automatic matching has no mapped specs', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], { items: [], choices: [], selected: [], search: null }],
      [
        ['ad-similar', 42, 'price', null],
        {
          items: [makeAd(31)],
          choices: [],
          selected: [],
          search: { cat: 24, priceFrom: 4000, priceTo: 6000 },
        },
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    expect(screen.getByRole('group', { name: 'Matching mode' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Best match' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.queryByRole('group', { name: 'Match on details' })).toBeNull()
    expect(screen.getByText('No similar listings match this choice.')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Similar price' }))
    expect(await screen.findByText('Similar ad 31')).toBeTruthy()
    const viewAll = screen.getByRole('link', { name: /View all results/ })
    const url = new URL(viewAll.getAttribute('href') ?? '', 'https://reklama55.test')
    expect(url.searchParams.get('priceFrom')).toBe('4000')
    expect(url.searchParams.get('priceTo')).toBe('6000')
  })

  test('hides stale view-all, price band and match badges while a placeholder query is loading', async () => {
    const user = userEvent.setup()
    const initial = response({
      matches: { '1': ['f31'] },
      priceBand: { from: 4000, to: 6000 },
    })
    const queryClient = seededQueryClient([[['ad-similar', 42, 'auto', null], initial]])
    const pending: { resolve: ((value: SimilarResponse) => void) | null } = { resolve: null }
    await renderInRouter(
      <SimilarPanel
        adId={42}
        locale="en"
        loadSimilar={async ({ data }) => {
          if (data.mode === 'alternatives') {
            return await new Promise<SimilarResponse>((resolve) => {
              pending.resolve = resolve
            })
          }
          return initial
        }}
      />,
      queryClient,
    )
    expect(screen.getByText('Price range: €4,000 – €6,000')).toBeTruthy()
    const firstCard = closestArticle(screen.getByText('Similar ad 1'))
    expect(within(firstCard).getByText('Brand: BMW')).toBeTruthy()
    expect(screen.getByRole('link', { name: /View all results/ })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Alternatives' }))
    expect(screen.getByText('Updating similar listings…')).toBeTruthy()
    expect(screen.getByText('Similar ad 1')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /View all results/ })).toBeNull()
    expect(screen.queryByText('Price range: €4,000 – €6,000')).toBeNull()
    const placeholderCard = closestArticle(screen.getByText('Similar ad 1'))
    expect(within(placeholderCard).queryByText('Brand: BMW')).toBeNull()

    pending.resolve?.(
      response({
        items: [makeAd(77)],
        matches: { '77': ['f32'] },
        priceBand: { from: 6000, to: 8000 },
        search: { cat: 24, f31: '85' },
      }),
    )
  })

  test('renders the ad page panel from the deferred query cache without a legacy similar prop', async () => {
    const queryClient = seededQueryClient([[['ad-similar', 42, 'auto', null], response()]])
    await renderInRouter(<AdPage locale="en" ad={makeAdDetail()} categoryPath={[]} />, queryClient)
    expect(screen.getByRole('heading', { name: 'Similar listings' })).toBeTruthy()
    expect(await screen.findByText('Similar ad 1')).toBeTruthy()
  })

  test('keeps the legacy similar={[]} fixture free of the panel heading', async () => {
    const queryClient = seededQueryClient([])
    await renderInRouter(
      <AdPage locale="en" ad={makeAdDetail()} similar={[]} categoryPath={[]} />,
      queryClient,
    )
    expect(screen.queryByRole('heading', { name: 'Similar listings' })).toBeNull()
  })

  test('lets users select mapped specs from the ad details table and shares state with the panel', async () => {
    const user = userEvent.setup()
    const ad = makeAdDetail({
      specs: [
        { propertyId: 31, label: 'Марка', value: 'BMW' },
        { propertyId: 32, label: 'Модел', value: '320' },
        { propertyId: 33, label: 'Година', value: '2015' },
        { propertyId: 99, label: 'Боја', value: 'Црвена' },
      ],
    })
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'auto', ['f31']],
        response({ items: [makeAd(9)], selected: ['f31'], search: { cat: 24, f31: '84' } }),
      ],
      [
        ['ad-similar', 42, 'auto', []],
        response({ items: [makeAd(10)], selected: [], search: { cat: 24 } }),
      ],
    ])
    await renderInRouter(<AdPage locale="en" ad={ad} categoryPath={[]} />, queryClient)

    const specsSection = closestSection(screen.getByRole('heading', { name: 'Details' }))
    const findSimilar = within(specsSection).getByRole('button', { name: 'Find similar' })
    expect(findSimilar.getAttribute('aria-pressed')).toBe('false')
    expect(findSimilar.className).toContain('cursor-pointer')
    await user.click(findSimilar)
    expect(findSimilar.getAttribute('aria-pressed')).toBe('true')

    const brandCell = within(specsSection).getByRole('button', { name: 'Brand: BMW' })
    const modelCell = within(specsSection).getByRole('button', { name: 'Model: 320' })
    const yearCell = within(specsSection).getByRole('button', { name: 'Year: 2015' })
    expect(brandCell.getAttribute('aria-pressed')).toBe('true')
    expect(brandCell.className).toContain('cursor-pointer')
    expect(modelCell.getAttribute('aria-pressed')).toBe('true')
    expect(yearCell.getAttribute('aria-pressed')).toBe('false')
    expect(within(specsSection).queryByRole('button', { name: /Color/ })).toBeNull()

    await user.click(modelCell)
    expect(await screen.findByText('Similar ad 9')).toBeTruthy()
    expect(
      within(specsSection).getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed'),
    ).toBe('false')
    const panelSection = closestSection(screen.getByRole('heading', { name: 'Similar listings' }))
    expect(
      within(panelSection).getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed'),
    ).toBe('false')

    await user.click(within(specsSection).getByRole('button', { name: 'Brand: BMW' }))
    expect(await screen.findByText('Similar ad 10')).toBeTruthy()
    const enabledModel = within(specsSection).getByRole('button', { name: 'Model: 320' })
    expect(enabledModel.hasAttribute('disabled')).toBe(false)
    expect(within(specsSection).queryByText(/first for dependent details/)).toBeNull()
    expect(
      within(panelSection).getByRole('button', { name: 'Model: 320' }).hasAttribute('disabled'),
    ).toBe(false)
  })

  test('resets mode, choices and selection when the panel switches to another ad id', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'alternatives', null],
        response({ items: [makeAd(21)], selected: [], search: { cat: 24 } }),
      ],
      [
        ['ad-similar', 42, 'alternatives', ['f33']],
        response({ items: [makeAd(22)], selected: ['f33'], search: { cat: 24 } }),
      ],
      [
        ['ad-similar', 43, 'auto', null],
        response({
          items: [makeAd(43)],
          choices: [{ key: 'f99', label: 'Гориво', value: 'Дизел', propertyId: 99 }],
          selected: ['f99'],
          search: { cat: 24, f99: '1' },
        }),
      ],
    ])

    await renderInRouter(<PanelSwitcher />, queryClient)
    await user.click(screen.getByRole('button', { name: 'Alternatives' }))
    expect(await screen.findByText('Similar ad 21')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Year: 2015' }))
    expect(await screen.findByText('Similar ad 22')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Switch ad' }))
    expect(await screen.findByText('Similar ad 43')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Best match' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: 'Alternatives' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Fuel: Diesel' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.queryByRole('button', { name: 'Year: 2015' })).toBeNull()
  })

  test('selecting Model auto-selects its parent Brand and clearing Brand clears descendants', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [['ad-similar', 42, 'auto', null], response()],
      [
        ['ad-similar', 42, 'alternatives', null],
        response({ items: [makeAd(5)], selected: ['f33'], search: { cat: 24 } }),
      ],
      [
        ['ad-similar', 42, 'alternatives', ['f31', 'f32', 'f33']],
        response({
          items: [makeAd(6)],
          selected: ['f31', 'f32', 'f33'],
          search: { cat: 24, f31: '84', f32: '320' },
        }),
      ],
      [
        ['ad-similar', 42, 'alternatives', ['f33']],
        response({ items: [makeAd(7)], selected: ['f33'], search: { cat: 24 } }),
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    await user.click(screen.getByRole('button', { name: 'Alternatives' }))
    expect(await screen.findByText('Similar ad 5')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Brand: BMW' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Year: 2015' }).getAttribute('aria-pressed')).toBe(
      'true',
    )

    await user.click(screen.getByRole('button', { name: 'Model: 320' }))
    expect(await screen.findByText('Similar ad 6')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Brand: BMW' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
    expect(screen.getByRole('button', { name: 'Year: 2015' }).getAttribute('aria-pressed')).toBe(
      'true',
    )

    await user.click(screen.getByRole('button', { name: 'Brand: BMW' }))
    expect(await screen.findByText('Similar ad 7')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Brand: BMW' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Model: 320' }).getAttribute('aria-pressed')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Year: 2015' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  test('shows the price band and flexible-preset versus exact-manual explanation in Macedonian', async () => {
    const queryClient = seededQueryClient([
      [
        ['ad-similar', 42, 'auto', null],
        response({ priceBand: { from: 4000, to: 6000 }, matches: { '1': ['f31'] } }),
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="mk" />, queryClient, 'mk')

    expect(screen.getByText('Ценовен опсег: 4.000 € – 6.000 €')).toBeTruthy()
    expect(
      screen.getByText(
        'Пресетите се флексибилни и автоматски се прилагодуваат; рачно избраните карактеристики мора точно да се совпаѓаат.',
      ),
    ).toBeTruthy()
    expect(screen.getByText('Марка: BMW')).toBeTruthy()
  })

  test('shows localized verified match badges up to four plus overflow, including verified similar price', async () => {
    const badgeChoices = [
      ...choices,
      { key: 'f54', label: 'Гориво', value: 'Дизел', propertyId: 54 },
      { key: 'f55', label: 'Менувач', value: 'Автоматски', propertyId: 55 },
    ]
    const outOfBandPrice = {
      kind: 'fixed' as const,
      amount: 9000,
      currency: 'EUR' as const,
      previousAmount: null,
    }
    const queryClient = seededQueryClient([
      [
        ['ad-similar', 42, 'auto', null],
        response({
          items: [
            makeAd(1),
            makeAd(2),
            makeAd(3, { price: outOfBandPrice }),
            makeAd(4, { price: outOfBandPrice }),
          ],
          choices: badgeChoices,
          matches: {
            '1': ['f31', 'f32', 'f33', 'f54', 'f55'],
            '2': ['f31'],
            '3': ['f32'],
            '4': ['unknown'],
          },
          priceBand: { from: 4000, to: 6000 },
        }),
      ],
    ])
    await renderInRouter(<SimilarPanel adId={42} locale="en" />, queryClient)

    const firstCard = closestArticle(screen.getByText('Similar ad 1'))
    const secondCard = closestArticle(screen.getByText('Similar ad 2'))
    const thirdCard = closestArticle(screen.getByText('Similar ad 3'))
    const fourthCard = closestArticle(screen.getByText('Similar ad 4'))

    expect(within(firstCard).getByText('Brand: BMW')).toBeTruthy()
    expect(within(firstCard).getByText('Model: 320')).toBeTruthy()
    expect(within(firstCard).getByText('Year: 2015')).toBeTruthy()
    expect(within(firstCard).getByText('Fuel: Diesel')).toBeTruthy()
    expect(within(firstCard).queryByText('Transmission: Automatic')).toBeNull()
    expect(within(firstCard).queryByText('Similar price')).toBeNull()
    expect(within(firstCard).getByText('+2')).toBeTruthy()

    expect(within(secondCard).getByText('Brand: BMW')).toBeTruthy()
    expect(within(secondCard).getByText('Similar price')).toBeTruthy()
    expect(within(thirdCard).getByText('Model: 320')).toBeTruthy()
    expect(within(thirdCard).queryByText('Similar price')).toBeNull()
    expect(within(fourthCard).queryByLabelText('Matching filters')).toBeNull()
    expect(within(fourthCard).queryByText('Brand: BMW')).toBeNull()
    expect(within(fourthCard).queryByText('Similar price')).toBeNull()
  })

  test('reveals eight cards at a time up to 24, resets on criteria change and centers Прикажи повеќе', async () => {
    const user = userEvent.setup()
    const queryClient = seededQueryClient([
      [
        ['ad-similar', 42, 'auto', null],
        response({
          items: makeSimilarItems('Similar ad'),
          selected: ['f31', 'f32'],
          search: null,
        }),
      ],
      [
        ['ad-similar', 42, 'auto', ['f31', 'f32', 'f33']],
        response({
          items: makeSimilarItems('Criteria ad'),
          selected: ['f31', 'f32', 'f33'],
          search: null,
        }),
      ],
    ])
    const { container } = await renderInRouter(
      <SimilarPanel adId={42} locale="mk" />,
      queryClient,
      'mk',
    )

    expect(container.querySelectorAll('article')).toHaveLength(8)
    expect(screen.getByText('Similar ad 8')).toBeTruthy()
    expect(screen.queryByText('Similar ad 9')).toBeNull()
    const showMore = screen.getByRole('button', { name: 'Прикажи повеќе' })
    expect(showMore.className).toContain('cursor-pointer')
    expect(showMore.parentElement?.className).toContain('justify-center')

    await user.click(showMore)
    expect(container.querySelectorAll('article')).toHaveLength(16)
    expect(screen.getByText('Similar ad 16')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Прикажи повеќе' }))
    expect(container.querySelectorAll('article')).toHaveLength(24)
    expect(screen.getByText('Similar ad 24')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Прикажи повеќе' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Година: 2015' }))
    expect(await screen.findByText('Criteria ad 1')).toBeTruthy()
    expect(container.querySelectorAll('article')).toHaveLength(8)
    expect(screen.queryByText('Criteria ad 9')).toBeNull()
    expect(screen.getByRole('button', { name: 'Прикажи повеќе' })).toBeTruthy()
  })
})

describe('SimilarPanelContent states', () => {
  test('shows an accessible loading state before data arrives', async () => {
    const queryClient = seededQueryClient([])
    const { container } = await renderInRouter(
      <SimilarPanelContent
        locale="en"
        mode="auto"
        choices={[]}
        selected={[]}
        items={[]}
        search={null}
        loading
        updating={false}
        failed={false}
        canReset={false}
        onModeChange={() => {}}
        onToggleChoice={() => {}}
        onRetry={() => {}}
        onReset={() => {}}
      />,
      queryClient,
    )
    expect(screen.getByText('Loading similar listings…')).toBeTruthy()
    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe('true')
  })

  test('shows an alert with retry when loading failed', async () => {
    const user = userEvent.setup()
    let retries = 0
    const queryClient = seededQueryClient([])
    await renderInRouter(
      <SimilarPanelContent
        locale="en"
        mode="auto"
        choices={[]}
        selected={[]}
        items={[]}
        search={null}
        loading={false}
        updating={false}
        failed
        canReset={false}
        onModeChange={() => {}}
        onToggleChoice={() => {}}
        onRetry={() => {
          retries += 1
        }}
        onReset={() => {}}
      />,
      queryClient,
    )
    expect(screen.getByRole('alert').textContent).toContain('Similar listings could not load.')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(retries).toBe(1)
  })
})
