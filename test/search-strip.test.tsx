import { describe, expect, test } from 'bun:test'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
import type { Category, Locale, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
]

const nestedCategories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: true },
  { id: 240, parentId: 24, title: 'Седани', rank: 1, level: 3, hasChildren: false },
]

const cities = [
  { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: false },
]

const taxonomy: Taxonomy = { categories, cities }
const nestedTaxonomy: Taxonomy = { categories: nestedCategories, cities }

function SearchLocation() {
  const href = useRouterState({ select: (state) => state.location.href })
  return <div data-testid="search-location">{href}</div>
}

interface RenderStripOptions {
  locale?: Locale
  taxonomy?: Taxonomy
  loadFilterSchema?: (categoryId: number, signal?: AbortSignal) => Promise<FilterSchema>
}

async function renderStrip({
  locale = 'mk',
  taxonomy: stripTaxonomy = taxonomy,
  loadFilterSchema,
}: RenderStripOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } },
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
      <SearchStrip locale={locale} taxonomy={stripTaxonomy} loadFilterSchema={loadFilterSchema} />
    ),
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    component: SearchLocation,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([indexRoute, searchRoute])]),
    history: createMemoryHistory({ initialEntries: [`/${locale}`] }),
  })
  await router.load()
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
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

  test('closes the suggestions panel when tabbing to the category picker', async () => {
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

describe('SearchStrip tailored category search', () => {
  test('selects a nested category, loads live primary filter controls, and submits structured filters', async () => {
    const user = userEvent.setup()
    const loads: number[] = []
    const schema: FilterSchema = {
      categoryId: 240,
      controls: [
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          options: [
            { value: '84', label: 'BMW' },
            { value: '85', label: 'Audi' },
          ],
          display: 'chips',
          group: 'primary',
        },
        {
          kind: 'select',
          key: 'f99',
          propertyId: 99,
          label: 'Боја',
          multiple: false,
          options: [{ value: '1', label: 'Црвена' }],
          display: 'chips',
          group: 'more',
        },
      ],
    }
    const { router } = await renderStrip({
      taxonomy: nestedTaxonomy,
      loadFilterSchema: async (categoryId) => {
        loads.push(categoryId)
        return schema
      },
    })

    const input = await screen.findByRole('combobox', { name: /Пребарај/ })
    await user.type(input, 'bmw')
    await user.click(screen.getByRole('button', { name: /Сите категории/ }))

    await user.click(await screen.findByRole('option', { name: 'Моторни возила' }))
    await user.click(await screen.findByRole('option', { name: 'Автомобили' }))
    await user.click(await screen.findByRole('option', { name: 'Седани' }))

    const bmw = await screen.findByRole('radio', { name: 'BMW' })
    expect(loads).toEqual([240])
    expect(screen.queryByText('Боја')).toBeNull()
    await user.click(bmw)
    await user.click(input)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const from = screen.getByRole('spinbutton', { name: 'Цена од' })
    expect(from.closest('form')?.noValidate).toBe(true)
    await user.type(from, '7500.5')
    expect(input.getAttribute('aria-expanded')).toBe('false')
    await user.type(screen.getByRole('spinbutton', { name: 'Цена до' }), '2500')

    const location = screen.getByRole('combobox', { name: 'Локација' })
    await user.selectOptions(location, '1')
    await user.click(screen.getByRole('button', { name: /Побарај/ }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mk/search')
    })
    expect(router.state.location.search).toEqual({
      q: 'bmw',
      cat: 240,
      priceFrom: 2500,
      priceTo: 7501,
      city: 1,
      f31: '84',
    })
  })
})
