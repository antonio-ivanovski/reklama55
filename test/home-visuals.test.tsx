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
  { id: 23, parentId: 1, title: 'Мотори (над 50 cc)', rank: 1, level: 2, hasChildren: false },
  { id: 20, parentId: 1, title: 'Товарни возила', rank: 3, level: 2, hasChildren: false },
  { id: 27, parentId: 1, title: 'Приколки', rank: 4, level: 2, hasChildren: false },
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
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

describe('AllCategoriesGrid', () => {
  test('renders illustrated poster tiles with ordered shortcuts and expands the remaining categories in place', async () => {
    const user = userEvent.setup()
    await renderWithRouter(<AllCategoriesGrid locale="mk" taxonomy={taxonomy} />)

    expect(screen.getAllByRole('article')).toHaveLength(15)

    const vehicles = screen.getByRole('article', { name: 'Моторни возила — сите огласи' })
    const vehicleLinks = within(vehicles).getAllByRole('link')
    expect(vehicleLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/mk/search?cat=1',
      '/mk/search?cat=24',
      '/mk/search?cat=23',
      '/mk/search?cat=20',
      '/mk/c/vozila#category-hub-subcategories',
    ])
    expect(vehicleLinks[0]?.querySelector('img')?.getAttribute('src')).toBe(
      '/illustrations/categories/vehicles.svg',
    )
    expect(within(vehicles).queryByRole('link', { name: 'Приколки' })).toBeNull()
    expect(within(vehicles).getByText('Сите 4 поткатегории')).toBeTruthy()
    expect(
      within(vehicles)
        .getByRole('link', { name: 'Мотори над 50 cc' })
        .querySelector('img')
        ?.getAttribute('src'),
    ).toContain('/illustrations/categories/')
    const thirdShortcutItem = vehicleLinks[3]?.closest('li')
    expect(thirdShortcutItem?.className).toContain('hidden')
    expect(thirdShortcutItem?.className).toContain('sm:block')

    // Curated ids absent from the taxonomy still link out and simply omit shortcuts.
    const phones = screen.getByRole('article', { name: 'Мобилни телефони — сите огласи' })
    expect(
      within(phones)
        .getByRole('link', { name: 'Мобилни телефони — сите огласи' })
        .getAttribute('href'),
    ).toBe('/mk/search?cat=558')
    expect(within(phones).queryByRole('list')).toBeNull()

    const toggle = await screen.findByRole('button', { name: /Уште 3 категории/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    const gridId = toggle.getAttribute('aria-controls')
    expect(gridId).toBeTruthy()
    const grid = document.getElementById(gridId ?? '')
    expect(grid).not.toBeNull()
    expect(grid?.className).toContain('grid-cols-2')
    expect(grid?.className).toContain('lg:grid-cols-4')
    expect(grid?.children).toHaveLength(16)
    expect(
      toggle.querySelector('img[src="/illustrations/subjects/all-categories.svg"]'),
    ).not.toBeNull()
    expect(within(toggle).getByText('Прикажи')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Книги — сите огласи' })).toBeNull()

    await user.click(toggle)

    expect(screen.queryByRole('button', { name: /Уште 3 категории/ })).toBeNull()
    const expandedGrid = document.getElementById(gridId ?? '')
    expect(expandedGrid?.children).toHaveLength(18)
    expect(screen.getAllByRole('article')).toHaveLength(18)

    const music = screen.getByRole('article', { name: 'Музички инструменти — сите огласи' })
    const musicLink = within(music).getByRole('link', {
      name: 'Музички инструменти — сите огласи',
    })
    expect(musicLink.getAttribute('href')).toBe('/mk/search?cat=753')
    expect(
      within(music)
        .getByRole('link', { name: /1 поткатегорија/ })
        .getAttribute('href'),
    ).toBe('/mk/search?cat=753')
    expect(within(music).getByRole('link', { name: 'Гитари' }).getAttribute('href')).toBe(
      '/mk/search?cat=7531',
    )
    const books = screen.getByRole('article', { name: 'Книги — сите огласи' })
    expect(
      within(books).getByRole('link', { name: 'Книги — сите огласи' }).getAttribute('href'),
    ).toBe('/mk/search?cat=987')
    const events = screen.getByRole('article', { name: 'Настани — сите огласи' })
    expect(
      within(events).getByRole('link', { name: 'Настани — сите огласи' }).getAttribute('href'),
    ).toBe('/mk/search?cat=1257')
    expect(within(events).queryByRole('list')).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(musicLink))

    const collapse = screen.getByRole('button', { name: 'Прикажи помалку' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(collapse.getAttribute('aria-controls')).toBe(gridId)
    await user.click(collapse)

    expect(screen.queryByRole('button', { name: 'Прикажи помалку' })).toBeNull()
    expect(screen.getAllByRole('article')).toHaveLength(15)
    expect(screen.queryByRole('link', { name: 'Книги — сите огласи' })).toBeNull()
    const restoredToggle = screen.getByRole('button', { name: /Уште 3 категории/ })
    await waitFor(() => expect(document.activeElement).toBe(restoredToggle))
  })

  test('renders English copy and returns no disclosure when no remaining categories exist', async () => {
    const curatedOnly = categories.filter(
      (category) => category.parentId === null && (category.id === 1 || category.id === 157),
    )
    const view = await renderWithRouter(
      <AllCategoriesGrid locale="en" taxonomy={{ ...taxonomy, categories: curatedOnly }} />,
      '/en',
    )

    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryAllByRole('list')).toHaveLength(0)
    expect(screen.getAllByRole('article')).toHaveLength(15)
    expect(screen.getByRole('link', { name: 'Vehicles — all listings' }).getAttribute('href')).toBe(
      '/en/search?cat=1',
    )
    view.unmount()

    const user = userEvent.setup()
    await renderWithRouter(<AllCategoriesGrid locale="en" taxonomy={taxonomy} />, '/en')
    const toggle = await screen.findByRole('button', { name: /3 more categories/ })
    expect(within(toggle).getByText('Show')).toBeTruthy()
    await user.click(toggle)
    expect(screen.getByRole('link', { name: 'Книги — all listings' }).getAttribute('href')).toBe(
      '/en/search?cat=987',
    )
    expect(screen.getByRole('link', { name: 'Vehicles — all listings' }).getAttribute('href')).toBe(
      '/en/search?cat=1',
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
