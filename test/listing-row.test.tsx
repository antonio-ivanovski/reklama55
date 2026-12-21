import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, type ReactNode } from 'react'

import { ResultCard } from '#/features/search/ResultCard'
import { ResultRow } from '#/features/search/ResultRow'
import type { AdSummary, Locale } from '#/lib/domain'
import { ensureLocalStoreHydrated, resetLocalStoreForTests } from '#/lib/local-store'

let panelMounts = 0
let panelContent: (props: { adId: number; locale: Locale }) => ReactNode = ({ adId }) => (
  <div>Similar panel for {adId}</div>
)

function MockSimilarPanel({ adId, locale }: { adId: number; locale: Locale }) {
  useEffect(() => {
    panelMounts += 1
  }, [])
  return <>{panelContent({ adId, locale })}</>
}

void mock.module('#/features/ads/SimilarPanel', () => ({
  SimilarPanel: MockSimilarPanel,
}))

afterAll(() => {
  mock.restore()
})

function makeAd(overrides: Partial<AdSummary> = {}): AdSummary {
  return {
    id: 123,
    title: 'BMW 320d',
    price: { kind: 'fixed', amount: 18500, currency: 'EUR', previousAmount: null },
    imageUrl: null,
    imageCount: 0,
    images: [],
    cityId: 285,
    cityName: 'Битола',
    categoryId: 24,
    categoryName: 'Автомобили',
    publishedAt: '2026-01-01T00:00:00.000Z',
    dateLabel: 'Денес',
    specs: ['2020', '200,000 km'],
    badges: { promoted: false, highlighted: false, company: false, isNew: false, urgent: false },
    ...overrides,
  }
}

const originalMatchMediaDescriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia')

function installMatchMedia(desktopRow: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: desktopRow && query === '(min-width: 768px)',
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

async function renderAt(path: string, element: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
  })
  queryClient.setQueryData(['account', 'session'], { authenticated: false, user: null })
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => element,
  })
  const adRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/ad/$adId',
    component: () => element,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([searchRoute, adRoute])]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await act(async () => {
    await Promise.resolve()
  })
  return { view, router }
}

async function openOverflow(
  user: ReturnType<typeof userEvent.setup>,
  locale: Locale,
  title = 'BMW 320d',
): Promise<HTMLButtonElement> {
  const label = locale === 'mk' ? `Повеќе дејства: ${title}` : `More actions: ${title}`
  const more = screen.getByRole<HTMLButtonElement>('button', { name: label })
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
  await user.click(more)
  expect(more.getAttribute('aria-expanded')).toBe('true')
  const openRoot = document.querySelector('[data-listing-actions-open]')
  expect(openRoot?.contains(more)).toBe(true)
  const panel = more.nextElementSibling
  if (!(panel instanceof HTMLElement)) throw new Error('Expected overflow panel after trigger')
  expect(panel.className).toContain('right-0')
  expect(panel.className).toContain('max-w-[calc(100vw-2rem)]')
  return more
}

beforeEach(() => {
  panelMounts = 0
  panelContent = ({ adId }) => <div>Similar panel for {adId}</div>
  installMatchMedia(false)
  window.localStorage.clear()
})

afterEach(() => {
  if (originalMatchMediaDescriptor) {
    Object.defineProperty(window, 'matchMedia', originalMatchMediaDescriptor)
  } else {
    Reflect.deleteProperty(window, 'matchMedia')
  }
})

describe('Similar results action', () => {
  test('desktop row mounts similar results lazily inline and dismisses with Escape', async () => {
    const user = userEvent.setup()
    const { router } = await renderAt(
      '/en/search?q=bmw&cat=24',
      <ResultRow ad={makeAd({ id: 501 })} locale="en" />,
    )

    expect(screen.queryByText('Similar panel for 501')).toBeNull()
    expect(panelMounts).toBe(0)
    expect(screen.queryByRole('button', { name: 'Similar' })).toBeNull()
    const more = await openOverflow(user, 'en')
    const trigger = screen.getByRole('button', { name: 'Similar' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.className).toContain('cursor-pointer')

    installMatchMedia(true)
    await user.click(trigger)
    expect(await screen.findByText('Similar panel for 501')).toBeTruthy()
    await waitFor(() => {
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    })
    expect(screen.queryByRole('button', { name: 'Similar' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    const region = screen.getByRole('region', { name: 'Similar listings' })
    expect(within(region).getByText('Similar panel for 501')).toBeTruthy()
    expect(panelMounts).toBe(1)
    expect(router.state.location.pathname).toBe('/en/search')
    expect(router.state.location.searchStr).toBe('?q=bmw&cat=24')

    const close = within(region).getByRole('button', { name: 'Close similar listings' })
    close.focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Similar listings' })).toBeNull()
    await waitFor(() => {
      expect(document.activeElement).toBe(more)
    })
    expect(router.state.location.searchStr).toBe('?q=bmw&cat=24')
  })

  test('mobile row opens similar results in an accessible sheet and restores focus', async () => {
    const user = userEvent.setup()
    const { router } = await renderAt(
      '/mk/search?cat=24',
      <ResultRow ad={makeAd({ id: 502 })} locale="mk" />,
    )

    const more = await openOverflow(user, 'mk')
    const trigger = screen.getByRole('button', { name: 'Слични' })
    expect(trigger.className).toContain('cursor-pointer')
    await user.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Слични огласи' })
    expect(within(dialog).getByText('Similar panel for 502')).toBeTruthy()
    await waitFor(() => {
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    })
    expect(panelMounts).toBe(1)
    expect(screen.queryByRole('region', { name: 'Слични огласи' })).toBeNull()
    expect(router.state.location.searchStr).toBe('?cat=24')

    const close = within(dialog).getByRole('button', { name: 'Затвори слични огласи' })
    await waitFor(() => {
      expect(document.activeElement).toBe(close)
    })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Слични огласи' })).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(more)
    })
    expect(router.state.location.searchStr).toBe('?cat=24')
  })

  test('grid card opts into the sheet action and stays plain without showSimilar', async () => {
    installMatchMedia(true)
    const user = userEvent.setup()
    const ad = makeAd({ id: 503 })
    const searchView = await renderAt(
      '/en/search?view=grid',
      <ResultCard ad={ad} locale="en" showSimilar />,
    )

    const more = await openOverflow(user, 'en')
    await user.click(screen.getByRole('button', { name: 'Similar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Similar listings' })
    expect(within(dialog).getByText('Similar panel for 503')).toBeTruthy()
    await waitFor(() => {
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    })
    expect(panelMounts).toBe(1)
    await user.click(within(dialog).getByRole('button', { name: 'Close similar listings' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Similar listings' })).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(more)
    })
    searchView.view.unmount()

    panelMounts = 0
    await renderAt('/en/search?view=grid', <ResultCard ad={ad} locale="en" />)
    expect(screen.queryByRole('button', { name: 'Similar' })).toBeNull()
    const plainMore = await openOverflow(user, 'en')
    expect(screen.queryByRole('button', { name: 'Similar' })).toBeNull()
    expect(plainMore.getAttribute('aria-expanded')).toBe('true')
    expect(panelMounts).toBe(0)
  })

  test('plain ResultCard inside an open similar panel does not offer Similar again', async () => {
    installMatchMedia(true)
    const user = userEvent.setup()
    panelContent = ({ adId }) => (
      <div>
        <span>Similar panel for {adId}</span>
        <ResultCard ad={makeAd({ id: 999, title: 'Nested card' })} locale="en" />
      </div>
    )
    await renderAt('/en/search', <ResultRow ad={makeAd({ id: 504 })} locale="en" />)

    const more = await openOverflow(user, 'en')
    expect(screen.getAllByRole('button', { name: 'Similar' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Similar' }))
    expect(await screen.findByText('Similar panel for 504')).toBeTruthy()
    expect(screen.getByText('Nested card')).toBeTruthy()
    expect(panelMounts).toBe(1)
    await waitFor(() => {
      expect(more.getAttribute('aria-expanded')).toBe('false')
      expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    })

    const nestedCard = screen.getByText('Nested card').closest('article')
    if (!nestedCard) throw new Error('Expected nested card article')
    await user.click(within(nestedCard).getByRole('button', { name: 'More actions: Nested card' }))
    expect(screen.queryByRole('button', { name: 'Similar' })).toBeNull()
  })

  test('row overflow closes with Escape and keeps compare interactive', async () => {
    await resetLocalStoreForTests()
    await ensureLocalStoreHydrated()
    const user = userEvent.setup()
    await renderAt('/en/search', <ResultRow ad={makeAd({ id: 506 })} locale="en" />)

    const more = await openOverflow(user, 'en')
    const compare = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Add to compare: BMW 320d',
    })
    await waitFor(() => {
      expect(compare.disabled).toBe(false)
    })
    await user.click(compare)
    expect(compare.getAttribute('aria-pressed')).toBe('true')
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('[data-listing-actions-open]')).not.toBeNull()

    await user.keyboard('{Escape}')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(document.querySelector('[data-listing-actions-open]')).toBeNull()
    expect(document.activeElement).toBe(more)

    await user.click(more)
    expect(screen.getByRole('button', { name: 'Remove from compare: BMW 320d' })).toBeTruthy()
  })

  test('cards show up to four verified match badges plus overflow', async () => {
    await renderAt(
      '/en/search?view=grid',
      <ResultCard
        ad={makeAd({ id: 505, title: 'Skoda Octavia' })}
        locale="en"
        similarMatches={[
          'Brand: Skoda',
          'Model: Octavia',
          'Year: 2020',
          'Fuel: Diesel',
          'Transmission: Automatic',
        ]}
      />,
    )
    const card = screen.getByText('Skoda Octavia').closest('article')
    if (!card) throw new Error('Expected Skoda card')
    const withinCard = within(card)
    expect(withinCard.getByText('Brand: Skoda')).toBeTruthy()
    expect(withinCard.getByText('Model: Octavia')).toBeTruthy()
    expect(withinCard.getByText('Year: 2020')).toBeTruthy()
    expect(withinCard.getByText('Fuel: Diesel')).toBeTruthy()
    expect(withinCard.queryByText('Transmission: Automatic')).toBeNull()
    expect(withinCard.getByText('+1')).toBeTruthy()
  })
})
