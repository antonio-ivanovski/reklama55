import { describe, expect, test } from 'bun:test'

import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'

import { AllCategoriesGrid } from '#/components/AllCategoriesGrid'
import { CategoryVisual } from '#/components/CategoryVisual'
import type { Category, Taxonomy } from '#/lib/domain'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChildren: true },
  { id: 753, parentId: null, title: 'Музички инструменти', rank: 3, level: 1, hasChildren: true },
  { id: 7531, parentId: 753, title: 'Гитари', rank: 1, level: 2, hasChildren: false },
  { id: 987, parentId: null, title: 'Книги', rank: 4, level: 1, hasChildren: false },
  { id: 1257, parentId: null, title: 'Настани', rank: 5, level: 1, hasChildren: false },
]

const taxonomy: Taxonomy = {
  categories,
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

async function renderWithRouter(element: ReactNode, initialEntry = '/mk') {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <>{element}</>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: () => <div>search</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('AllCategoriesGrid', () => {
  test('reveals non-curated top-level categories with cat search links', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AllCategoriesGrid locale="mk" taxonomy={taxonomy} />)

    const toggle = await screen.findByRole('button', { name: /Уште 3 категории/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const panelId = toggle.getAttribute('aria-controls')
    expect(panelId).toBeTruthy()
    expect(document.getElementById(panelId ?? '')?.hidden).toBe(true)
    expect(screen.queryByRole('link', { name: 'Книги' })).toBeNull()

    await user.click(toggle)

    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(panelId ?? '')?.hidden).toBe(false)

    const books = screen.getByRole('link', { name: 'Книги' })
    expect(books.getAttribute('href')).toBe('/mk/search?cat=987')
    const music = screen.getByRole('link', { name: 'Музички инструменти' })
    expect(music.getAttribute('href')).toBe('/mk/search?cat=753')
    expect(music.querySelector('img[aria-hidden="true"]')?.getAttribute('src')).toBe(
      '/illustrations/categories/music-instruments.svg',
    )
    const events = screen.getByRole('link', { name: 'Настани' })
    expect(events.getAttribute('href')).toBe('/mk/search?cat=1257')

    // Curated ids and child categories stay out of the remaining grid.
    expect(screen.queryByRole('link', { name: 'Моторни возила' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Гитари' })).toBeNull()

    const collapse = screen.getByRole('button', { name: 'Прикажи помалку' })
    await user.click(collapse)
    expect(collapse.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Книги' })).toBeNull()
  })

  test('renders English copy and returns null when no remaining categories exist', async () => {
    await renderWithRouter(
      <AllCategoriesGrid
        locale="en"
        taxonomy={{ ...taxonomy, categories: categories.slice(0, 2) }}
      />,
      '/en',
    )
    expect(screen.queryByRole('button')).toBeNull()

    await renderWithRouter(<AllCategoriesGrid locale="en" taxonomy={taxonomy} />, '/en')
    const toggle = await screen.findByRole('button', { name: /3 more categories/ })
    await userEvent.setup().click(toggle)
    expect(screen.getByRole('link', { name: 'Книги' }).getAttribute('href')).toBe(
      '/en/search?cat=987',
    )
  })
})

describe('CategoryVisual', () => {
  test('renders the custom illustration for known ids and stays in the family for unknown ids', () => {
    const { container, unmount } = render(
      <CategoryVisual categoryId={1} title="Моторни возила" size="lg" />,
    )
    const image = container.querySelector('img')
    expect(image?.getAttribute('src')).toBe('/illustrations/categories/vehicles.svg')
    expect(image?.getAttribute('alt')).toBe('')
    expect(image?.getAttribute('aria-hidden')).toBe('true')
    unmount()

    const fallback = render(<CategoryVisual categoryId={999999} title="Непозната" />)
    const fallbackImage = fallback.container.querySelector('img')
    expect(fallbackImage?.getAttribute('src')).toBe('/illustrations/categories/other.svg')
    expect(fallbackImage?.getAttribute('alt')).toBe('')
    expect(fallback.container.querySelector('svg')).toBeNull()
    unmount()

    const keyword = render(<CategoryVisual categoryId={999999} title="Cars" />)
    expect(keyword.container.querySelector('img')?.getAttribute('src')).toBe(
      '/illustrations/categories/cars.svg',
    )
  })
})
