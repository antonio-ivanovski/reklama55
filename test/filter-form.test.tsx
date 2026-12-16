import { describe, expect, test } from 'bun:test'

import {
  Link,
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'

import { FilterForm } from '#/components/FilterForm'
import { CategoryPicker } from '#/components/filters/CategoryPicker'
import type { Category, Taxonomy } from '#/lib/domain'
import type { FilterSchema } from '#/lib/filters'
import { buildSearchQueryString, parseSearchUrl, type SearchUrlState } from '#/lib/search-params'

const categories: Category[] = [
  { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
  { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: false },
  { id: 23, parentId: 1, title: 'Мотоцикли', rank: 2, level: 2, hasChildren: false },
]

const taxonomy: Taxonomy = { categories, cities: [] }

const carSchema: FilterSchema = {
  categoryId: 24,
  controls: [
    {
      kind: 'select',
      key: 'f31',
      propertyId: 31,
      label: 'Марка',
      multiple: false,
      display: 'chips',
      group: 'primary',
      options: [
        { value: '84', label: 'BMW' },
        { value: '85', label: 'Audi' },
      ],
    },
    {
      kind: 'select',
      key: 'f32',
      propertyId: 32,
      label: 'Модел',
      multiple: false,
      display: 'combobox',
      group: 'primary',
      dependsOn: 'f31',
      options: [
        { value: '321', label: '320d', parentValue: '84' },
        { value: '322', label: 'A4', parentValue: '85' },
      ],
    },
    {
      kind: 'select',
      key: 'f35',
      propertyId: 35,
      label: 'Гориво',
      multiple: false,
      display: 'chips',
      group: 'more',
      options: [
        { value: '257', label: 'Бензин' },
        { value: '258', label: 'Дизел' },
      ],
    },
    {
      kind: 'select',
      key: 'f38',
      propertyId: 38,
      label: 'Каросерија',
      multiple: false,
      display: 'chips',
      group: 'more',
      options: [
        { value: '311', label: 'Седани' },
        { value: '312', label: 'Каравани' },
      ],
    },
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

async function renderFilterForm({
  variant = 'desktop',
  initialEntry = '/mk/search?cat=24',
}: {
  variant?: 'desktop' | 'sheet'
  initialEntry?: string
} = {}) {
  function Harness() {
    const search = searchRoute.useSearch() as SearchUrlState
    const [applied, setApplied] = useState(0)
    return (
      <div>
        <output data-testid="state">{buildSearchQueryString(search)}</output>
        <output data-testid="applied">{applied}</output>
        <Link to="/$locale/search" params={{ locale: 'mk' }} search={{ cat: 24, f38: '311' }}>
          external
        </Link>
        <FilterForm
          locale="mk"
          taxonomy={taxonomy}
          state={search}
          schema={carSchema}
          idPrefix={variant}
          variant={variant}
          onApplied={() => setApplied((value) => value + 1)}
        />
      </div>
    )
  }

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
    component: Harness,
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

function currentState(): string {
  return screen.getByTestId('state').textContent ?? ''
}

describe('FilterForm live desktop behavior', () => {
  test('applies selects immediately, debounces typing without remounting, and searches before All', async () => {
    const user = userEvent.setup()
    await renderFilterForm()

    // Brand chips are primary and apply immediately with replace navigation.
    await user.click(screen.getByText('BMW'))
    await waitFor(() => {
      expect(currentState()).toContain('f31=84')
    })

    // Dependent model combobox opens with the search input first and All first in the listbox.
    const modelTrigger = screen.getByRole('button', { name: 'Модел' })
    await user.click(modelTrigger)
    const searchInput = screen.getByRole('combobox', { name: 'Пребарај опции' })
    const listbox = screen.getByRole('listbox', { name: 'Опции' })
    expect(
      Boolean(searchInput.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    const modelOptions = within(listbox).getAllByRole('option')
    expect(modelOptions[0]?.textContent).toContain('Сите')
    expect(modelOptions.map((option) => option.textContent?.trim())).toEqual(['Сите', '320d'])

    await user.type(searchInput, '320')
    expect(within(listbox).queryByRole('option', { name: 'A4' })).toBeNull()
    await user.click(within(listbox).getByRole('option', { name: '320d' }))
    await waitFor(() => {
      expect(currentState()).toContain('f32=321')
    })
    expect(modelTrigger.textContent).toContain('320d')
    expect(document.activeElement).toBe(modelTrigger)

    // Typing keyword debounces; focus and typed value survive the URL update.
    const keyword = screen.getByLabelText('Клучен збор')
    await user.type(keyword, 'passat')
    expect((keyword as HTMLInputElement).value).toBe('passat')
    await waitFor(
      () => {
        expect(currentState()).toContain('q=passat')
      },
      { timeout: 1500 },
    )
    expect((keyword as HTMLInputElement).value).toBe('passat')
    expect(document.activeElement).toBe(keyword)

    // Body type has its own row, separate from the secondary facets.
    const moreButton = screen.getByRole('button', { name: /Повеќе филтри/ })
    expect(moreButton.getAttribute('aria-expanded')).toBe('false')
    await user.click(moreButton)
    expect(moreButton.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('img[src="/illustrations/subjects/fuel.svg"]')).not.toBeNull()
    expect(screen.queryByText('Каросерија')).toBeNull()
    await user.click(screen.getByText('Дизел'))
    await waitFor(() => {
      expect(currentState()).toContain('f35=258')
    })
    expect(screen.getByRole('button', { name: /Повеќе филтри/ }).textContent).toContain('1')

    // External URL changes (e.g. chip removal/back-forward) sync back into the draft.
    await user.click(screen.getByRole('link', { name: 'external' }))
    await waitFor(() => {
      expect(currentState()).toContain('f38=311')
    })
    await waitFor(() => {
      expect((screen.getByLabelText('Клучен збор') as HTMLInputElement).value).toBe('')
    })
    expect(currentState()).not.toContain('f35=258')
    await user.click(screen.getByText('Дизел'))
    await waitFor(() => expect(currentState()).toContain('f35=258'))
    expect(currentState()).toContain('f38=311')
    expect(moreButton.textContent).toContain('1')
  })

  test('keeps the mobile sheet batched until Apply and then closes', async () => {
    const user = userEvent.setup()
    await renderFilterForm({ variant: 'sheet' })

    await user.click(screen.getByText('BMW'))
    expect(currentState()).toBe('?cat=24')
    expect(screen.getByTestId('applied').textContent).toBe('0')

    await user.click(screen.getByRole('button', { name: 'Прикажи резултати' }))
    await waitFor(() => {
      expect(currentState()).toContain('f31=84')
    })
    expect(screen.getByTestId('applied').textContent).toBe('1')
  })
})

describe('searchable filters place the search field before All', () => {
  test('CategoryPicker focuses its search input and lists All categories first', async () => {
    const user = userEvent.setup()
    render(
      <CategoryPicker
        locale="mk"
        taxonomy={taxonomy}
        activeId={null}
        onSelect={() => {}}
        idPrefix="picker"
      />,
    )

    await user.click(screen.getByRole('button', { name: /Сите категории/ }))
    const input = screen.getByRole('combobox', { name: 'Пребарај категорија' })
    const listbox = screen.getByRole('listbox', { name: 'Категории' })
    await waitFor(() => {
      expect(document.activeElement).toBe(input)
    })
    expect(Boolean(input.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
      true,
    )
    expect(within(listbox).getAllByRole('option')[0]?.textContent).toContain('Сите категории')

    await user.type(input, 'авто')
    await waitFor(() => {
      expect(within(listbox).getAllByRole('option')).toHaveLength(2)
    })
    expect(within(listbox).getAllByRole('option')[1]?.textContent).toContain('Автомобили')
  })
})
