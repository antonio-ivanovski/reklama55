import { describe, expect, test } from 'bun:test'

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

import { BodyTypeRow, BrowseRail } from '#/components/BrowseRail'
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
    display: options.length <= 12 ? 'chips' : 'combobox',
    group: 'primary',
    ...overrides,
  }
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

test('body row changes or clears just the body type and resets pagination', async () => {
  const state = { cat: 24, page: 3, f31: '84', f38: '311' }
  await renderRail(
    <BodyTypeRow locale="mk" schema={brandModelSchema} state={state} />,
    '/mk/search?cat=24&page=3&f31=84&f38=311',
  )
  const sedan = screen.getByRole('link', { name: 'Седани' })
  expect(sedan.getAttribute('aria-current')).toBe('page')
  expect(sedan.querySelector('img')?.getAttribute('src')).toBe(
    '/illustrations/body-types/sedan.svg',
  )
  expect(hrefParams(screen.getByRole('link', { name: 'Сите' })).has('f38')).toBe(false)
  const estate = hrefParams(screen.getByRole('link', { name: 'Каравани' }))
  expect(estate.get('f38')).toBe('312')
  expect(estate.get('f31')).toBe('84')
  expect(estate.has('page')).toBe(false)
})

describe('BrowseRail category navigation', () => {
  test('renders sibling and child category tiles with toggle links and no filter rows', async () => {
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
    await renderRail(<BrowseRail locale="mk" taxonomy={taxonomy} state={state} />)

    const active = screen.getByRole('link', { name: 'Автомобили' })
    expect(active.getAttribute('aria-current')).toBe('page')
    expect(active.className).toContain('bg-butter')
    expect(active.querySelector('img')?.getAttribute('src')).toMatch(
      /^\/illustrations\/categories\/.+\.svg$/,
    )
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

    // Property facets live in the sidebar filter card; the rail never renders hero rows.
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(document.querySelector('img[src="/illustrations/body-types/sedan.svg"]')).toBeNull()
    expect(document.querySelector('img[src="/illustrations/subjects/fuel-diesel.svg"]')).toBeNull()
  })

  test('keeps long category names readable in compact tone-backed tiles', async () => {
    const longTitle = 'Електрични и хибридни теренски автомобили'
    const longTaxonomy: Taxonomy = {
      categories: [
        ...categories,
        { id: 2501, parentId: 1, title: longTitle, rank: 9, level: 4, hasChildren: false },
      ],
      cities: [],
    }
    await renderRail(
      <BrowseRail locale="mk" taxonomy={longTaxonomy} state={{ cat: 2501 }} />,
      '/mk/search?cat=2501',
    )

    const active = screen.getByRole('link', { name: longTitle })
    expect(active.getAttribute('aria-current')).toBe('page')
    const label = within(active).getByText(longTitle)
    expect(label.className).toContain('line-clamp-2')
    expect(active.title).toBe(longTitle)
    expect(label.className).not.toContain('truncate')
  })

  test('renders only category tiles for a leaf category', async () => {
    await renderRail(
      <BrowseRail locale="mk" taxonomy={taxonomy} state={{ cat: 23 }} />,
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

  test('top-level row clears property filters while keeping base options', async () => {
    const state: SearchUrlState = {
      q: 'bmw',
      view: 'grid',
      f38: '311',
    }
    await renderRail(<BrowseRail locale="mk" taxonomy={taxonomy} state={state} />, '/mk/search')

    const vehicles = screen.getByRole('link', { name: 'Моторни возила' })
    const params = hrefParams(vehicles)
    expect(params.get('cat')).toBe('1')
    expect(params.get('q')).toBe('bmw')
    expect(params.get('view')).toBe('grid')
    expect(params.get('f38')).toBeNull()
    expect(vehicles.querySelector('img')?.getAttribute('aria-hidden')).toBe('true')

    const property = screen.getByRole('link', { name: 'Недвижности' })
    expect(hrefParams(property).get('cat')).toBe('157')
  })
})

describe('toggleSelectFilterState', () => {
  test('sets a filter and keeps base options', () => {
    const state: SearchUrlState = {
      q: 'bmw',
      cat: 24,
      city: 1,
      priceFrom: 5000,
      priceTo: 15000,
      sort: 'price_asc',
      view: 'grid',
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
    const state: SearchUrlState = { cat: 24, f31: '84', f32: '321' }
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
