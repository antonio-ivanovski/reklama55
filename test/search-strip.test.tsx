import { describe, expect, test } from 'bun:test'

import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { SearchStrip } from '#/components/SearchStrip'
import type { Category, Taxonomy } from '#/lib/domain'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
]

const taxonomy: Taxonomy = {
  categories,
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
  ],
}

function SearchLocation() {
  const href = useRouterState({ select: (state) => state.location.href })
  return <div data-testid="search-location">{href}</div>
}

async function renderStrip() {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <SearchStrip locale="mk" taxonomy={taxonomy} />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: SearchLocation,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute])]),
    history: createMemoryHistory({ initialEntries: ['/mk'] }),
  })
  await router.load()
  const view = render(<RouterProvider router={router} />)
  return { router, ...view }
}

describe('SearchStrip suggestions', () => {
  test('shows brand suggestions, navigates with keyboard, and closes with Escape', async () => {
    const user = userEvent.setup()
    const { router } = await renderStrip()

    const input = await screen.findByRole('combobox', { name: /Пребарај/ })
    expect(input.getAttribute('aria-expanded')).toBe('false')

    await user.type(input, 'bmw')

    const listbox = await screen.findByRole('listbox')
    expect(listbox).toBeTruthy()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const option = screen.getByRole('option', { name: /BMW/ })
    expect(option.getAttribute('aria-selected')).toBe('false')
    expect(input.getAttribute('aria-activedescendant')).toBeNull()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.getAttribute('aria-expanded')).toBe('false')

    await user.click(input)
    expect(screen.getByRole('listbox')).toBeTruthy()
    await user.keyboard('{ArrowDown}')
    const active = screen.getByRole('option', { name: /BMW/ })
    expect(active.getAttribute('aria-selected')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe(active.id)

    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mk/search')
    })
    expect(router.state.location.search).toMatchObject({ cat: 24, f31: '84' })
  })

  test('picks category suggestions with click', async () => {
    const user = userEvent.setup()
    const { router } = await renderStrip()

    const input = await screen.findByRole('combobox', { name: /Пребарај/ })
    await user.type(input, 'avto')
    const option = await screen.findByRole('option', { name: /Автомобили/ })
    const illustration = option.querySelector('img')
    expect(illustration?.getAttribute('src')).toBe('/illustrations/categories/cars.svg')
    expect(illustration?.getAttribute('aria-hidden')).toBe('true')
    await user.click(option)

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mk/search')
    })
    expect(router.state.location.search).toMatchObject({ cat: 24 })
  })

  test('closes the suggestions panel when tabbing to the category select', async () => {
    const user = userEvent.setup()
    await renderStrip()

    const input = await screen.findByRole('combobox', { name: /Пребарај/ })
    await user.type(input, 'bmw')
    expect(await screen.findByRole('listbox')).toBeTruthy()

    await user.tab()
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('submits keywords as plain text without parsing price or city hints', async () => {
    const user = userEvent.setup()
    const { router } = await renderStrip()

    const input = await screen.findByRole('combobox', { name: /Пребарај/ })
    await user.type(input, 'bmw pod 10000 evra vo skopje')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: /Побарај/ }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mk/search')
    })
    expect(router.state.location.search).toEqual({ q: 'bmw pod 10000 evra vo skopje' })
  })
})
