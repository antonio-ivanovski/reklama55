import { describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'

import { HomePage } from '#/features/home/HomePage'
import type { HomeData, Locale, Taxonomy } from '#/lib/domain'
import { ensureLocalStoreHydrated } from '#/lib/local-store'

const taxonomy: Taxonomy = {
  categories: [
    { id: 157, parentId: null, title: 'Недвижности', rank: 1, level: 1, hasChildren: true },
    { id: 159, parentId: 157, title: 'Станови', rank: 1, level: 2, hasChildren: false },
    { id: 1, parentId: null, title: 'Моторни возила', rank: 2, level: 1, hasChildren: false },
  ],
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

const home: HomeData = { totalAds: 0, featured: [], latest: [] }

async function renderHome(locale: Locale) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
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
        <HomePage locale={locale} home={home} taxonomy={taxonomy} />
      </QueryClientProvider>
    ),
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <div>search</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
  })
  await ensureLocalStoreHydrated()
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('HomePage quick searches', () => {
  test('apartments in Skopje links to the Apartments category, not the Property root', async () => {
    await renderHome('mk')
    const link = screen.getByRole('link', { name: 'Станови во Скопје' })
    const href = link.getAttribute('href') ?? ''
    expect(href.startsWith('/mk/search?')).toBe(true)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('cat')).toBe('159')
    expect(params.get('city')).toBe('1')
  })

  test('English apartments quick search uses the Apartments category id', async () => {
    await renderHome('en')
    const link = screen.getByRole('link', { name: 'Apartments in Skopje' })
    const href = link.getAttribute('href') ?? ''
    expect(href.startsWith('/en/search?')).toBe(true)
    const params = new URLSearchParams(href.split('?')[1])
    expect(params.get('cat')).toBe('159')
    expect(params.get('city')).toBe('1')
  })
})
