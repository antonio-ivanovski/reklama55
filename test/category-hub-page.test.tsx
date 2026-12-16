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
import { act, render, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { CategoryHubPage } from '#/features/categories/CategoryHubPage'
import { getCuratedCategory, type CuratedCategory } from '#/lib/catalog'
import type { Category, SearchHubResult, Taxonomy } from '#/lib/domain'
import { parseSearchUrl, type SearchUrlState } from '#/lib/search-params'

function curatedCategory(id: number): CuratedCategory {
  const category = getCuratedCategory(id)
  if (!category) throw new Error(`missing curated category fixture ${id}`)
  return category
}

const vehicles = curatedCategory(1)
const property = curatedCategory(157)

function makeChildren(parentId: number, titlePrefix: string, count: number): Category[] {
  return Array.from({ length: count }, (_, index) => ({
    id: parentId * 100 + index + 1,
    parentId,
    title: `${titlePrefix} ${index + 1}`,
    rank: index + 1,
    level: 2,
    hasChildren: false,
  }))
}

const taxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
    { id: 157, parentId: null, title: 'Недвижности', rank: 2, level: 1, hasChildren: true },
    ...makeChildren(1, 'Подкатегорија', 13),
    ...makeChildren(157, 'Недвижност', 13),
  ],
  cities: [],
}

const compactTaxonomy: Taxonomy = {
  categories: [
    { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
    ...makeChildren(1, 'Подкатегорија', 3),
  ],
  cities: [],
}

const emptyResult: SearchHubResult = { total: 0, promoted: [], organic: [] }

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

function subcategorySection(): HTMLElement {
  const section = document
    .getElementById('category-hub-subcategories')
    ?.closest<HTMLElement>('section')
  if (!section) throw new Error('missing subcategory section')
  return section
}

function noopUpdateCategory(_category: CuratedCategory) {}

async function renderHub(initial: CuratedCategory, hubTaxonomy: Taxonomy = taxonomy) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  let updateCategory: (category: CuratedCategory) => void = noopUpdateCategory

  function HubHarness() {
    const [category, setCategory] = useState(initial)
    updateCategory = setCategory
    return (
      <CategoryHubPage
        locale="mk"
        category={category}
        result={emptyResult}
        taxonomy={hubTaxonomy}
        state={{ cat: category.id }}
      />
    )
  }

  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const localeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/$locale',
    component: () => <Outlet />,
  })
  const indexRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/',
    component: () => <div>home</div>,
  })
  const searchRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/search',
    validateSearch: (search: Record<string, unknown>): SearchUrlState => parseSearchUrl(search),
    component: () => <div>search</div>,
  })
  const hubRoute = createRoute({
    getParentRoute: () => localeRoute,
    path: '/c/$slug',
    component: () => (
      <QueryClientProvider client={queryClient}>
        <HubHarness />
      </QueryClientProvider>
    ),
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      localeRoute.addChildren([indexRoute, searchRoute, hubRoute]),
    ]),
    history: createMemoryHistory({ initialEntries: [`/mk/c/${initial.slug}`] }),
    parseSearch: parseFlatSearch,
    stringifySearch: stringifyFlatSearch,
  })
  await router.load()
  render(<RouterProvider router={router} />)

  return {
    showCategory(next: CuratedCategory) {
      act(() => updateCategory(next))
    },
  }
}

describe('CategoryHubPage subcategory directory', () => {
  test('renders an illustrated wrapping grid with inline expand and collapse', async () => {
    const user = userEvent.setup()
    await renderHub(vehicles)

    const section = subcategorySection()
    expect(within(section).getAllByRole('link')).toHaveLength(12)
    expect(within(section).queryByRole('link', { name: 'Подкатегорија 13' })).toBeNull()

    const first = within(section).getAllByRole('link')[0]
    if (!first) throw new Error('missing first subcategory link')
    const firstLabel = within(first).getByText(/Подкатегорија \d+/)
    const firstIndex = Number(firstLabel.textContent?.split(' ').pop())
    expect(first.getAttribute('href')).toBe(`/mk/search?cat=${100 + firstIndex}`)
    expect(first.className).toContain('min-h-18')
    expect(firstLabel.className).toContain('break-words')
    expect(firstLabel.className).not.toContain('truncate')
    const visual = first.querySelector('span[aria-hidden="true"]')
    expect(visual?.className).toMatch(/\bbg-/)
    expect(visual?.className).toContain('size-14')
    expect(first.querySelector('img')?.getAttribute('src')).toMatch(
      /^\/illustrations\/categories\/.+\.svg$/,
    )

    const expand = within(section).getByRole('button', { name: 'Уште 1 поткатегорија' })
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    const panelId = expand.getAttribute('aria-controls')
    expect(panelId).toBeTruthy()
    expect(document.getElementById(panelId ?? '')?.hidden).toBe(true)

    await user.click(expand)
    expect(expand.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(panelId ?? '')?.hidden).toBe(false)
    expect(within(section).getAllByRole('link')).toHaveLength(13)
    expect(document.activeElement).toBe(
      within(section).getByRole('link', { name: 'Подкатегорија 13' }),
    )

    const collapse = within(section).getByRole('button', { name: 'Прикажи помалку' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    await user.click(collapse)
    expect(collapse.getAttribute('aria-expanded')).toBe('false')
    expect(within(section).getAllByRole('link')).toHaveLength(12)
    expect(within(section).queryByRole('link', { name: 'Подкатегорија 13' })).toBeNull()
  })

  test('collapses expanded subcategories when the hub category changes', async () => {
    const user = userEvent.setup()
    const hub = await renderHub(vehicles)

    await user.click(
      within(subcategorySection()).getByRole('button', { name: 'Уште 1 поткатегорија' }),
    )
    expect(within(subcategorySection()).getAllByRole('link')).toHaveLength(13)

    hub.showCategory(property)
    expect(within(subcategorySection()).getAllByRole('link')).toHaveLength(12)
    expect(within(subcategorySection()).queryByRole('link', { name: 'Недвижност 13' })).toBeNull()
    const toggle = within(subcategorySection()).getByRole('button', {
      name: 'Уште 1 поткатегорија',
    })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
  })

  test('omits the expand control when every subcategory fits in the preview grid', async () => {
    await renderHub(vehicles, compactTaxonomy)

    const section = subcategorySection()
    expect(within(section).getAllByRole('link')).toHaveLength(3)
    expect(within(section).queryByRole('button')).toBeNull()
  })
})
