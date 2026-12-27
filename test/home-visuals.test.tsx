import { describe, expect, test } from 'bun:test'

import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'

import { AllCategoriesGrid } from '#/components/AllCategoriesGrid'
import { CategoryVisual } from '#/components/CategoryVisual'
import type { Category, Taxonomy } from '#/lib/domain'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 2, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 2, level: 2, hasChildren: false },
  { id: 157, parentId: null, title: 'Недвижности', rank: 1, level: 1, hasChildren: true },
  { id: 159, parentId: 157, title: 'Станови', rank: 1, level: 2, hasChildren: false },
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
  const hubRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/c/$slug',
    component: () => <div>category hub</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([indexRoute, searchRoute, hubRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('AllCategoriesGrid', () => {
  test('shows five shortcuts plus all-categories disclosure and expands the full directory in place', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AllCategoriesGrid locale="mk" taxonomy={taxonomy} />)

    expect(screen.getAllByRole('link')).toHaveLength(5)

    const vehicles = screen.getByRole('link', { name: 'Моторни возила — сите огласи' })
    expect(vehicles.getAttribute('href')).toBe('/mk/c/vozila')
    expect(vehicles.querySelector('img')?.getAttribute('src')).toBe(
      '/illustrations/categories/vehicles.svg',
    )
    expect(vehicles.querySelector('img')?.getAttribute('aria-hidden')).toBe('true')
    expect(within(vehicles).queryByRole('list')).toBeNull()

    const phones = screen.getByRole('link', { name: 'Мобилни телефони — сите огласи' })
    expect(phones.getAttribute('href')).toBe('/mk/c/telefoni')
    expect(screen.getByRole('link', { name: 'Дом и градина — сите огласи' })).toBeTruthy()

    const toggle = screen.getByRole('button', { name: 'Сите категории' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const gridId = toggle.getAttribute('aria-controls')
    expect(gridId).toBeTruthy()
    const grid = document.getElementById(gridId ?? '')
    expect(grid).not.toBeNull()
    expect(grid?.className).toContain('grid-cols-2')
    expect(grid?.className).toContain('sm:grid-cols-3')
    expect(grid?.className).toContain('lg:grid-cols-6')
    expect(grid?.children).toHaveLength(6)
    expect(grid?.lastElementChild).toBe(toggle)
    expect(
      toggle.querySelector('img[src="/illustrations/subjects/all-categories.svg"]'),
    ).not.toBeNull()

    expect(screen.queryByRole('link', { name: 'Мода и облека — сите огласи' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Книги — сите огласи' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Хоби и животни — сите огласи' })).toBeNull()

    await user.click(toggle)

    expect(screen.queryByRole('button', { name: 'Сите категории' })).toBeNull()
    const expandedGrid = document.getElementById(gridId ?? '')
    expect(expandedGrid?.children).toHaveLength(18)
    expect(screen.getAllByRole('link')).toHaveLength(18)

    const fashion = screen.getByRole('link', { name: 'Мода и облека — сите огласи' })
    expect(fashion.getAttribute('href')).toBe('/mk/c/moda')
    expect(
      screen.getByRole('link', { name: 'Хоби и животни — сите огласи' }).getAttribute('href'),
    ).toBe('/mk/c/hobi')
    expect(screen.getByRole('link', { name: 'Книги — сите огласи' }).getAttribute('href')).toBe(
      '/mk/search?cat=987',
    )
    expect(
      screen.getByRole('link', { name: 'Музички инструменти — сите огласи' }).getAttribute('href'),
    ).toBe('/mk/search?cat=753')
    await waitFor(() => expect(document.activeElement).toBe(fashion))

    const collapse = screen.getByRole('button', { name: 'Прикажи помалку' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(collapse.getAttribute('aria-controls')).toBe(gridId)
    await user.click(collapse)

    expect(screen.queryByRole('button', { name: 'Прикажи помалку' })).toBeNull()
    expect(screen.getAllByRole('link')).toHaveLength(5)
    expect(screen.queryByRole('link', { name: 'Книги — сите огласи' })).toBeNull()
    const restoredToggle = screen.getByRole('button', { name: 'Сите категории' })
    await waitFor(() => expect(document.activeElement).toBe(restoredToggle))
  })

  test('renders English shortcut and disclosure copy', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AllCategoriesGrid locale="en" taxonomy={taxonomy} />, '/en')

    expect(screen.getAllByRole('link')).toHaveLength(5)
    expect(screen.getByRole('link', { name: 'Vehicles — all listings' }).getAttribute('href')).toBe(
      '/en/c/vozila',
    )
    expect(screen.getByRole('link', { name: 'Phones — all listings' }).getAttribute('href')).toBe(
      '/en/c/telefoni',
    )

    const toggle = screen.getByRole('button', { name: 'All categories' })
    await user.click(toggle)
    expect(screen.getByRole('link', { name: 'Книги — all listings' }).getAttribute('href')).toBe(
      '/en/search?cat=987',
    )
    expect(
      screen.getByRole('link', { name: 'Hobbies & Pets — all listings' }).getAttribute('href'),
    ).toBe('/en/c/hobi')
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeTruthy()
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
