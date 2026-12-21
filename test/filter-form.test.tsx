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

const taxonomy: Taxonomy = {
  categories,
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
  ],
}

const cityTaxonomy: Taxonomy = {
  categories,
  cities: [
    { id: 1, parentId: null, name: 'Скопје', latitude: null, longitude: null, hasChildren: true },
    { id: 100, parentId: 1, name: 'Центар', latitude: null, longitude: null, hasChildren: false },
    { id: 2, parentId: null, name: 'Битола', latitude: null, longitude: null, hasChildren: false },
  ],
}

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

function inputValue(input: HTMLElement): string {
  return (input as unknown as { value: string }).value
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
  schema = carSchema,
  taxonomyOverride = taxonomy,
}: {
  variant?: 'desktop' | 'sheet'
  initialEntry?: string
  schema?: FilterSchema
  taxonomyOverride?: Taxonomy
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
          taxonomy={taxonomyOverride}
          state={search}
          schema={schema}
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
  test('composes brand and model above the common fields and applies selects immediately', async () => {
    const user = userEvent.setup()
    await renderFilterForm()

    // Brand + model sits between the category picker and the keyword field.
    const identityTrigger = screen.getByRole('button', { name: 'Марка и модел' })
    const keyword = screen.getByLabelText('Клучен збор')
    expect(
      Boolean(identityTrigger.compareDocumentPosition(keyword) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    expect((keyword as HTMLInputElement).placeholder).toBe('Дополнителни клучни зборови…')

    // One searchable control spans brands and brand/model pairs.
    await user.click(identityTrigger)
    const searchInput = screen.getByRole('combobox', { name: 'Пребарај марка или модел' })
    const listbox = screen.getByRole('listbox', { name: 'Марки и модели' })
    await waitFor(() => {
      expect(document.activeElement).toBe(searchInput)
    })
    expect(
      Boolean(searchInput.compareDocumentPosition(listbox) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent?.trim()),
    ).toEqual(['BMW', 'Audi'])

    await user.type(searchInput, '320')
    expect(within(listbox).queryByRole('option', { name: 'Audi' })).toBeNull()
    await user.click(within(listbox).getByRole('option', { name: /BMW.*320d/ }))
    await waitFor(() => {
      expect(currentState()).toContain('f31=84')
      expect(currentState()).toContain('f32=321')
    })
    expect(identityTrigger.textContent).toContain('BMW 320d')
    expect(document.activeElement).toBe(identityTrigger)

    // Typing keyword debounces; focus and typed value survive the URL update.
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

    // Body type and fuel live together inside the collapsible secondary filters.
    const moreButton = screen.getByRole('button', { name: /Повеќе филтри/ })
    expect(moreButton.getAttribute('aria-expanded')).toBe('false')
    await user.click(moreButton)
    expect(moreButton.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector('img[src="/illustrations/subjects/fuel.svg"]')).not.toBeNull()
    expect(screen.getByText('Каросерија')).toBeTruthy()
    expect(document.querySelector('img[src="/illustrations/body-types/sedan.svg"]')).not.toBeNull()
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
    expect(moreButton.textContent).toContain('2')
  })

  test('keeps the body type filter available in secondary filters without the rail row', async () => {
    const user = userEvent.setup()
    await renderFilterForm({ initialEntry: '/mk/search?cat=24' })

    expect(screen.queryByText('Каросерија')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Повеќе филтри/ }))

    expect(screen.getByText('Каросерија')).toBeTruthy()
    expect(document.querySelector('img[src="/illustrations/body-types/sedan.svg"]')).not.toBeNull()
    await user.click(screen.getByRole('radio', { name: 'Седани' }))
    await waitFor(() => {
      expect(currentState()).toContain('f38=311')
    })
  })

  test('exposes direct child categories for accessible subcategory discovery', async () => {
    const user = userEvent.setup()
    await renderFilterForm({
      initialEntry: '/mk/search?cat=1&q=bmw&city=1&priceFrom=1000&f38=311',
      schema: { categoryId: 1, controls: [] },
    })

    const group = screen.getByRole('group', { name: 'Подкатегории' })
    const cars = within(group).getByRole('button', { name: 'Автомобили' })
    expect(cars.querySelector('img')?.getAttribute('src')).toMatch(
      /^\/illustrations\/categories\/.+\.svg$/,
    )
    expect(within(group).getByRole('button', { name: 'Мотоцикли' })).toBeTruthy()

    await user.click(cars)
    await waitFor(() => {
      expect(currentState()).toContain('cat=24')
    })
    expect(currentState()).toContain('q=bmw')
    expect(currentState()).toContain('city=1')
    expect(currentState()).toContain('priceFrom=1000')
    expect(currentState()).not.toContain('f38=')
  })

  test('lifts standalone brand controls into the identity tier', async () => {
    const phoneSchema: FilterSchema = {
      categoryId: 559,
      controls: [
        {
          kind: 'select',
          key: 'f39',
          propertyId: 39,
          label: 'Марка',
          multiple: false,
          display: 'combobox',
          group: 'primary',
          options: [
            { value: '1', label: 'Apple ( iPhone)' },
            { value: '2', label: 'Samsung' },
          ],
        },
        {
          kind: 'select',
          key: 'f10007',
          propertyId: 10007,
          label: 'Интерна меморија',
          multiple: false,
          display: 'chips',
          group: 'primary',
          options: [{ value: '1', label: '64 GB' }],
        },
      ],
    }
    await renderFilterForm({ initialEntry: '/mk/search?cat=559', schema: phoneSchema })

    const brandButton = screen.getByRole('button', { name: 'Марка' })
    const keyword = screen.getByLabelText('Клучен збор')
    expect(
      Boolean(brandButton.compareDocumentPosition(keyword) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    expect((keyword as HTMLInputElement).placeholder).toBe('Дополнителни клучни зборови…')
    expect(
      Boolean(
        keyword.compareDocumentPosition(screen.getByText('64 GB')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true)
  })

  test('brand drill-down keeps its model list open and clear removes both values', async () => {
    const user = userEvent.setup()
    await renderFilterForm()

    const identityTrigger = screen.getByRole('button', { name: 'Марка и модел' })
    await user.click(identityTrigger)
    const searchInput = screen.getByRole('combobox', { name: 'Пребарај марка или модел' })
    const listbox = screen.getByRole('listbox', { name: 'Марки и модели' })

    await user.click(within(listbox).getByRole('option', { name: 'BMW' }))
    await waitFor(() => {
      expect(currentState()).toContain('f31=84')
    })
    expect(searchInput.isConnected).toBe(true)
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent?.trim()),
    ).toEqual(['Сите марки', 'Сите модели', '320d'])

    await user.click(within(listbox).getByRole('option', { name: '320d' }))
    await waitFor(() => {
      expect(currentState()).toContain('f32=321')
    })
    expect(identityTrigger.textContent).toContain('BMW 320d')

    await user.click(screen.getByRole('button', { name: 'Исчисти марка и модел' }))
    await waitFor(() => {
      expect(currentState()).not.toContain('f31=84')
      expect(currentState()).not.toContain('f32=321')
    })
    expect(identityTrigger.textContent).toContain('Избери марка и модел')
  })

  test('keeps the mobile sheet batched until Apply and then closes', async () => {
    const user = userEvent.setup()
    await renderFilterForm({ variant: 'sheet' })

    await user.click(screen.getByRole('button', { name: 'Марка и модел' }))
    const searchInput = screen.getByRole('combobox', { name: 'Пребарај марка или модел' })
    await user.type(searchInput, '320')
    const listbox = screen.getByRole('listbox', { name: 'Марки и модели' })
    await user.click(within(listbox).getByRole('option', { name: /BMW.*320d/ }))
    expect(currentState()).toBe('?cat=24')
    expect(screen.getByTestId('applied').textContent).toBe('0')

    await user.click(screen.getByRole('button', { name: 'Прикажи резултати' }))
    await waitFor(() => {
      expect(currentState()).toContain('f31=84')
      expect(currentState()).toContain('f32=321')
    })
    expect(screen.getByTestId('applied').textContent).toBe('1')
  })

  test('syncs swapped price bounds into the visible inputs after live sanitization', async () => {
    const user = userEvent.setup()
    await renderFilterForm()

    const priceFrom = document.querySelector<HTMLInputElement>('input[name="priceFrom"]')
    const priceTo = document.querySelector<HTMLInputElement>('input[name="priceTo"]')
    if (!priceFrom || !priceTo) throw new Error('missing price inputs')
    await user.type(priceFrom, '10000')
    await user.type(priceTo, '5000')

    await waitFor(
      () => {
        expect(currentState()).toContain('priceFrom=5000')
        expect(currentState()).toContain('priceTo=10000')
      },
      { timeout: 2000 },
    )
    await waitFor(() => {
      expect(priceFrom.value).toBe('5000')
      expect(priceTo.value).toBe('10000')
    })
    expect(document.activeElement).toBe(priceTo)
  })

  test('syncs swapped range bounds into the visible range inputs', async () => {
    const user = userEvent.setup()
    const rangeSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'range',
          fromKey: 'f33_from',
          toKey: 'f33_to',
          propertyId: 33,
          label: 'Година',
          labelEn: 'Year',
          presets: [],
          group: 'primary',
        },
      ],
    }
    await renderFilterForm({ schema: rangeSchema })

    const fromInput = screen.getByLabelText(/Година.*Од/)
    const toInput = screen.getByLabelText(/Година.*До/)
    await user.type(fromInput, '2020')
    await user.type(toInput, '2010')

    await waitFor(
      () => {
        expect(currentState()).toContain('f33_from=2010')
        expect(currentState()).toContain('f33_to=2020')
      },
      { timeout: 2000 },
    )
    await waitFor(() => {
      expect(inputValue(fromInput)).toBe('2010')
      expect(inputValue(toInput)).toBe('2020')
    })
    expect(document.activeElement).toBe(toInput)
  })

  test('preserves and allows selecting an active child municipality', async () => {
    const user = userEvent.setup()
    await renderFilterForm({
      initialEntry: '/mk/search?cat=24&city=100',
      taxonomyOverride: cityTaxonomy,
    })

    const citySelect = screen.getByLabelText('Локација')
    const selectValue = () => (citySelect as unknown as { value: string }).value
    const selectOptions = () =>
      Array.from(
        (
          citySelect as unknown as {
            options: ArrayLike<{ value: string; textContent: string | null }>
          }
        ).options,
      )
    expect(selectValue()).toBe('100')
    const childOption = selectOptions().find((option) => option.value === '100')
    expect(childOption?.textContent).toBe('Центар')
    expect(
      citySelect.querySelector('optgroup[label="Скопје"] option[value="100"]')?.textContent,
    ).toBe('Центар')

    await user.type(screen.getByLabelText('Клучен збор'), 'x')
    await waitFor(
      () => {
        expect(currentState()).toContain('q=x')
      },
      { timeout: 1500 },
    )
    expect(currentState()).toContain('city=100')
    expect(selectValue()).toBe('100')

    await user.selectOptions(citySelect, '2')
    await waitFor(() => expect(currentState()).toContain('city=2'))
    await user.selectOptions(citySelect, '100')
    await waitFor(() => expect(selectValue()).toBe('100'))
    expect(currentState()).toContain('city=100')
  })

  test('category changes clear property filters and page while keeping common options', async () => {
    const user = userEvent.setup()
    await renderFilterForm({
      initialEntry: '/mk/search?cat=24&q=bmw&city=1&priceFrom=1000&page=2&f31=84&f32=321&f38=311',
    })

    await user.click(screen.getByRole('button', { name: /Автомобили/ }))
    const listbox = await screen.findByRole('listbox', { name: 'Категории' })
    await user.click(within(listbox).getByRole('option', { name: 'Мотоцикли' }))

    await waitFor(() => {
      expect(currentState()).toContain('cat=23')
    })
    expect(currentState()).toContain('q=bmw')
    expect(currentState()).toContain('city=1')
    expect(currentState()).toContain('priceFrom=1000')
    expect(currentState()).not.toContain('f31=')
    expect(currentState()).not.toContain('f32=')
    expect(currentState()).not.toContain('f38=')
    expect(currentState()).not.toContain('page=')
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
      expect(within(listbox).getAllByRole('option')).toHaveLength(1)
    })
    expect(within(listbox).getAllByRole('option')[0]?.textContent).toContain('Автомобили')
  })

  test('CategoryPicker drills from the current branch with breadcrumb and search jump', async () => {
    const user = userEvent.setup()
    const treeCategories: Category[] = [
      { id: 1, parentId: null, title: 'Моторни возила', rank: 1, level: 1, hasChildren: true },
      { id: 24, parentId: 1, title: 'Автомобили', rank: 1, level: 2, hasChildren: true },
      { id: 23, parentId: 1, title: 'Мотоцикли', rank: 2, level: 2, hasChildren: false },
      {
        id: 240,
        parentId: 24,
        title: 'Електрични автомобили',
        rank: 1,
        level: 3,
        hasChildren: false,
      },
    ]
    const selected: Array<number | null> = []
    render(
      <CategoryPicker
        locale="mk"
        taxonomy={{ categories: treeCategories, cities: [] }}
        activeId={24}
        onSelect={(categoryId) => selected.push(categoryId)}
        idPrefix="tree"
      />,
    )

    await user.click(screen.getByRole('button', { name: /Автомобили/ }))
    const input = screen.getByRole('combobox', { name: 'Пребарај категорија' })
    const listbox = screen.getByRole('listbox', { name: 'Категории' })

    // Starts at the active category's branch with breadcrumb up and active row marked.
    const branchButtons = within(
      screen.getByRole('navigation', { name: 'Патека на категории' }),
    ).getAllByRole('button')
    expect(branchButtons[0]?.textContent).toBe('Сите')
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['СитеМоторни возила', 'Автомобили', 'Мотоцикли'])
    expect(
      within(listbox).getByRole('option', { name: 'Автомобили' }).getAttribute('aria-selected'),
    ).toBe('true')

    // Tapping a branch drills into its children; breadcrumb climbs back.
    await user.click(within(listbox).getByRole('option', { name: 'Автомобили' }))
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['СитеАвтомобили', 'Електрични автомобили'])
    await user.click(
      within(screen.getByRole('navigation', { name: 'Патека на категории' })).getByRole('button', {
        name: 'Моторни возила',
      }),
    )
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['СитеМоторни возила', 'Автомобили', 'Мотоцикли'])
    await user.click(within(listbox).getByRole('option', { name: 'Автомобили' }))

    // Typing searches flat; clearing returns to the current branch tree.
    await user.type(input, 'елек')
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Електрични автомобилиМоторни возила › Автомобили'])
    await user.click(screen.getByRole('button', { name: 'Исчисти пребарување' }))
    expect(within(listbox).getByRole('option', { name: 'Електрични автомобили' })).toBeTruthy()

    await user.click(within(listbox).getByRole('option', { name: 'Електрични автомобили' }))
    expect(selected).toEqual([240])
  })
})
