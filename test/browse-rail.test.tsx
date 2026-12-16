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

import { BrowseRail } from '#/components/BrowseRail'
import type { Category, Taxonomy } from '#/lib/domain'
import { toggleSelectFilterState, type FilterSchema, type SelectFilterControl } from '#/lib/filters'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 3, hasChildren: true },
  { id: 23, parentId: 1, title: 'Мотоцикли', rank: 2, level: 3, hasChildren: false },
  {
    id: 2400,
    parentId: 24,
    title: 'Електрични автомобили',
    rank: 1,
    level: 4,
    hasChildren: false,
  },
]

const taxonomy: Taxonomy = { categories, cities: [] }

function selectControl(
  key: string,
  label: string,
  options: Array<{ value: string; label: string; labelEn?: string; parentValue?: string }>,
  overrides: Partial<SelectFilterControl> = {},
): SelectFilterControl {
  return {
    kind: 'select',
    key,
    propertyId: Number(key.slice(1)),
    label,
    multiple: false,
    options,
    display: options.length <= 8 ? 'chips' : 'combobox',
    group: 'primary',
    ...overrides,
  }
}

const carSchema: FilterSchema = {
  categoryId: 24,
  controls: [
    selectControl('f31', 'Марка', [
      { value: '84', label: 'BMW' },
      { value: '85', label: 'Audi' },
      { value: '86', label: 'Mercedes-Benz' },
    ]),
    selectControl('f35', 'Гориво', [
      { value: '257', label: 'Бензин', labelEn: 'Petrol' },
      { value: '258', label: 'Дизел', labelEn: 'Diesel' },
      { value: '259', label: 'Електричен автомобил', labelEn: 'Electric car' },
    ]),
    selectControl('f38', 'Каросерија', [
      { value: '301', label: 'Мали градски', labelEn: 'City car' },
      { value: '302', label: 'Хеџбек', labelEn: 'Hatchback' },
      { value: '311', label: 'Седани', labelEn: 'Sedan' },
      { value: '312', label: 'Каравани', labelEn: 'Estate' },
    ]),
  ],
}

const brandModelSchema: FilterSchema = {
  categoryId: 24,
  controls: [
    selectControl('f31', 'Марка', [
      { value: '84', label: 'BMW' },
      { value: '85', label: 'Audi' },
    ]),
    selectControl(
      'f32',
      'Модел',
      [
        { value: '321', label: '320d', parentValue: '84' },
        { value: '322', label: 'A4', parentValue: '85' },
      ],
      { dependsOn: 'f31' },
    ),
    selectControl('f38', 'Каросерија', [
      { value: '311', label: 'Седани', labelEn: 'Sedan' },
      { value: '312', label: 'Каравани', labelEn: 'Estate' },
    ]),
  ],
}

function parseFlatSearch(searchStr: string): Record<string, unknown> {
  const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr)
  const result: Record<string, unknown> = {}
  for (const [key, value] of params) result[key] = value
  return result
}

function stringifyFlatSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value === 'string' || typeof value === 'number') params.set(key, String(value))
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

async function renderRail(element: ReactNode, initialEntry = '/mk/search?cat=24') {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
    component: () => <>{element}</>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([localeRoute.addChildren([searchRoute])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  return render(<RouterProvider router={router} />)
}

function hrefParams(link: HTMLElement): URLSearchParams {
  const href = link.getAttribute('href') ?? ''
  return new URLSearchParams(href.split('?')[1] ?? '')
}

describe('BrowseRail category rows and visual heroes', () => {
  test('renders sibling/child tiles, body silhouettes and fuel chips with toggle links', async () => {
    const state: SearchUrlState = {
      cat: 24,
      q: 'bmw',
      city: 1,
      priceFrom: 1000,
      priceTo: 5000,
      sort: 'price_asc',
      view: 'grid',
      f35: '257',
    }
    await renderRail(
      <BrowseRail locale="mk" taxonomy={taxonomy} state={state} schema={carSchema} />,
    )

    const active = screen.getByRole('link', { name: 'Автомобили' })
    expect(active.getAttribute('aria-current')).toBe('page')
    expect(active.className).toContain('bg-butter')
    const activeParams = hrefParams(active)
    expect(activeParams.get('cat')).toBe('24')
    expect(activeParams.get('q')).toBe('bmw')
    expect(activeParams.get('city')).toBe('1')
    expect(activeParams.get('priceFrom')).toBe('1000')
    expect(activeParams.get('priceTo')).toBe('5000')
    expect(activeParams.get('sort')).toBe('price_asc')
    expect(activeParams.get('view')).toBe('grid')
    expect(activeParams.get('f35')).toBeNull()
    expect(activeParams.get('page')).toBeNull()

    const sibling = screen.getByRole('link', { name: 'Мотоцикли' })
    expect(hrefParams(sibling).get('cat')).toBe('23')
    expect(sibling.getAttribute('aria-current')).toBeNull()

    const parentAll = screen.getByRole('link', { name: 'Сите — Моторни возила' })
    expect(hrefParams(parentAll).get('cat')).toBe('1')
    expect(hrefParams(parentAll).get('f35')).toBeNull()

    const child = screen.getByRole('link', { name: 'Електрични автомобили' })
    expect(hrefParams(child).get('cat')).toBe('2400')
    expect(hrefParams(child).get('f35')).toBeNull()

    expect(screen.getByRole('heading', { name: 'Каросерија' })).toBeTruthy()
    const sedan = screen.getByRole('link', { name: 'Седани' })
    const sedanParams = hrefParams(sedan)
    expect(sedanParams.get('cat')).toBe('24')
    expect(sedanParams.get('f38')).toBe('311')
    expect(sedanParams.get('f35')).toBe('257')
    expect(sedanParams.get('q')).toBe('bmw')
    expect(sedanParams.get('view')).toBe('grid')
    expect(sedanParams.get('page')).toBeNull()
    expect(sedan.getAttribute('aria-current')).toBeNull()
    const silhouette = sedan.querySelector('img')
    expect(silhouette?.getAttribute('src')).toBe('/illustrations/body-types/sedan.svg')
    expect(silhouette?.getAttribute('alt')).toBe('')
    expect(silhouette?.getAttribute('aria-hidden')).toBe('true')

    const clearBody = screen.getByRole('link', { name: 'Сите: Каросерија' })
    expect(hrefParams(clearBody).get('f38')).toBeNull()
    expect(hrefParams(clearBody).get('f35')).toBe('257')
    expect(clearBody.getAttribute('aria-current')).toBe('true')

    expect(screen.getByRole('heading', { name: 'Гориво' })).toBeTruthy()
    const petrol = screen.getByRole('link', { name: 'Бензин' })
    expect(petrol.getAttribute('aria-current')).toBe('true')
    expect(petrol.className).toContain('bg-ink')
    expect(hrefParams(petrol).get('f35')).toBeNull()

    const diesel = screen.getByRole('link', { name: 'Дизел' })
    expect(diesel.getAttribute('aria-current')).toBeNull()
    expect(hrefParams(diesel).get('f35')).toBe('258')
    expect(diesel.querySelector('svg')).not.toBeNull()

    expect(screen.getByRole('heading', { name: 'Марка' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Избери бренд' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Сите: Марка' })).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  test('renders only category tiles for a category without hero schema', async () => {
    await renderRail(
      <BrowseRail
        locale="mk"
        taxonomy={taxonomy}
        state={{ cat: 23 }}
        schema={{ categoryId: 23, controls: [] }}
      />,
      '/mk/search?cat=23',
    )

    const active = screen.getByRole('link', { name: 'Мотоцикли' })
    expect(active.getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Автомобили' }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('link', { name: 'Сите — Моторни возила' })).toBeTruthy()
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  test('top-level row clears property filters and page while keeping base options', async () => {
    const state: SearchUrlState = {
      q: 'bmw',
      view: 'grid',
      page: 2,
      f38: '311',
    }
    await renderRail(
      <BrowseRail
        locale="mk"
        taxonomy={taxonomy}
        state={state}
        schema={{ categoryId: 0, controls: [] }}
      />,
      '/mk/search',
    )

    const vehicles = screen.getByRole('link', { name: 'Моторни возила' })
    const params = hrefParams(vehicles)
    expect(params.get('cat')).toBe('1')
    expect(params.get('q')).toBe('bmw')
    expect(params.get('view')).toBe('grid')
    expect(params.get('f38')).toBeNull()
    expect(params.get('page')).toBeNull()
    expect(vehicles.querySelector('img')?.getAttribute('aria-hidden')).toBe('true')

    const property = screen.getByRole('link', { name: 'Недвижности' })
    expect(hrefParams(property).get('cat')).toBe('157')
  })
})

describe('BrowseRail brand picker', () => {
  test('shows the selected brand, clears via link and filters brand options in the popover', async () => {
    const user = userEvent.setup()
    await renderRail(
      <BrowseRail
        locale="mk"
        taxonomy={taxonomy}
        state={{ cat: 24, f31: '84' }}
        schema={carSchema}
      />,
    )

    const trigger = screen.getByRole('button', { name: 'BMW' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.className).toContain('bg-butter')

    const clearLink = screen.getByRole('link', { name: 'Отстрани BMW' })
    expect(hrefParams(clearLink).get('f31')).toBeNull()

    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')

    const search = screen.getByRole('searchbox', { name: 'Пребарај бренд' })
    const bmwLink = screen.getByRole('link', { name: 'BMW' })
    expect(bmwLink.getAttribute('aria-current')).toBe('true')
    expect(bmwLink.querySelector('span[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Audi' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mercedes-Benz' })).toBeTruthy()

    const panelClear = screen.getByRole('link', { name: 'Сите брендови' })
    expect(hrefParams(panelClear).get('f31')).toBeNull()

    await user.type(search, 'audi')
    expect(screen.queryByRole('link', { name: 'BMW' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Mercedes-Benz' })).toBeNull()
    const audiLink = screen.getByRole('link', { name: 'Audi' })
    expect(hrefParams(audiLink).get('f31')).toBe('85')

    await user.click(audiLink)
    await waitFor(() => {
      expect(screen.queryByRole('searchbox')).toBeNull()
    })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  test('opens for an unselected brand, filters by label, and closes with Escape restoring focus', async () => {
    const user = userEvent.setup()
    await renderRail(
      <BrowseRail locale="mk" taxonomy={taxonomy} state={{ cat: 24 }} schema={carSchema} />,
    )

    const trigger = screen.getByRole('button', { name: 'Избери бренд' })
    await user.click(trigger)
    expect(screen.queryByRole('link', { name: 'Сите брендови' })).toBeNull()

    const search = screen.getByRole('searchbox', { name: 'Пребарај бренд' })
    await user.type(search, 'merc')
    expect(screen.queryByRole('link', { name: 'BMW' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Audi' })).toBeNull()
    const mercedes = screen.getByRole('link', { name: 'Mercedes-Benz' })
    expect(hrefParams(mercedes).get('f31')).toBe('86')

    await user.type(search, 'zzz')
    expect(screen.queryByRole('link', { name: 'Mercedes-Benz' })).toBeNull()
    expect(screen.getByText('Нема бренд за тој поим. Пробај поинаку.')).toBeTruthy()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('searchbox')).toBeNull()
    })
    expect(document.activeElement).toBe(trigger)
  })
})

describe('toggleSelectFilterState', () => {
  test('sets a filter, keeps base options and drops page', () => {
    const state: SearchUrlState = {
      q: 'bmw',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 15000,
      sort: 'price_asc',
      view: 'grid',
      page: 3,
      f31: '84',
    }
    expect(toggleSelectFilterState(state, brandModelSchema, 'f38', '311')).toEqual({
      q: 'bmw',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 15000,
      sort: 'price_asc',
      view: 'grid',
      f31: '84',
      f38: '311',
    })
  })

  test('clears the active value when toggled again and removes dependent values', () => {
    const state: SearchUrlState = {
      cat: 24,
      f31: '84',
      f32: '321',
      f38: '311',
    }
    expect(toggleSelectFilterState(state, brandModelSchema, 'f38', '311')).toEqual({
      cat: 24,
      f31: '84',
      f32: '321',
    })
    expect(toggleSelectFilterState(state, brandModelSchema, 'f31', '84')).toEqual({
      cat: 24,
      f38: '311',
    })
  })

  test('changing a brand clears a model tied to the previous brand', () => {
    const state: SearchUrlState = { cat: 24, f31: '84', f32: '321', page: 2 }
    expect(toggleSelectFilterState(state, brandModelSchema, 'f31', '85')).toEqual({
      cat: 24,
      f31: '85',
    })

    const modelOnly: SearchUrlState = { cat: 24, f31: '85', f32: '322' }
    expect(toggleSelectFilterState(modelOnly, brandModelSchema, 'f31', '84')).toEqual({
      cat: 24,
      f31: '84',
    })

    const noBrand: SearchUrlState = { cat: 24, f32: '322' }
    expect(toggleSelectFilterState(noBrand, brandModelSchema, 'f31', '84')).toEqual({
      cat: 24,
      f31: '84',
    })
  })

  test('clearing a brand removes its model and ignores invalid filter keys', () => {
    const state = parseSearchUrl({ cat: 24, f31: '85', f32: '322', bad: 'x' })
    expect(toggleSelectFilterState(state, brandModelSchema, 'f31', '85')).toEqual({ cat: 24 })
  })
})

describe('BrowseRail brand panel semantics', () => {
  test('brand option links stay reachable inside the labelled section', async () => {
    const user = userEvent.setup()
    await renderRail(
      <BrowseRail locale="mk" taxonomy={taxonomy} state={{ cat: 24 }} schema={carSchema} />,
    )

    const section = screen.getByRole('region', { name: 'Марка' })
    await user.click(within(section).getByRole('button', { name: 'Избери бренд' }))
    const links = within(section).getAllByRole('link')
    expect(links.some((link) => link.getAttribute('href')?.includes('f31=85'))).toBe(true)
  })
})
