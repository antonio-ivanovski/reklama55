import { describe, expect, test } from 'bun:test'

import {
  composeFilterState,
  describeActiveFilters,
  normalizeFilterSchema,
  normalizeRangeFilterValue,
  parseFilterNumber,
  quickRangePresets,
  removeFilterFromState,
  sanitizeFiltersWithSchema,
  setDraftFilterValue,
  type FilterDraftValues,
  type FilterSchema,
  type RangeFilterControl,
  type RawFilterControl,
  type RawFilterItem,
  type SelectFilterControl,
} from '#/lib/filters'
import {
  activeFilterCount,
  buildSearchQueryString,
  extractFilters,
  parseSearchUrl,
  withoutPropertyFilters,
  type SearchUrlState,
} from '#/lib/search-params'

function item(
  title: string,
  value: string,
  parentId: number | null = null,
  rank: number | null = null,
): RawFilterItem {
  return { title, value, parentId, rank }
}

function control(
  controlID: string,
  title: string,
  items: RawFilterItem[] = [],
  overrides: Partial<RawFilterControl> = {},
): RawFilterControl {
  return {
    controlID,
    title,
    searchControlType: 1,
    multiple: true,
    rank: null,
    items,
    ...overrides,
  }
}

function buildCarControls(): RawFilterControl[] {
  const yearItems = [
    item('Одберете година', '0'),
    ...Array.from({ length: 15 }, (_, index) => {
      const year = 2024 - index
      return item(String(year), String(year))
    }),
  ]
  return [
    control('f31', 'Марка', [
      item('Одберете марка', '0'),
      item('BMW', '84', null, 1),
      item('Audi', '85', null, 2),
      item('Mercedes-Benz', '86', null, 3),
    ]),
    control('f32', 'Модел', [
      item('Одберете модел', '0'),
      item('320d', '321', 84, 1),
      item('A4', '322', 85, 2),
      item('C200', '323', 86, 3),
    ]),
    control('f33_from', 'Година од', yearItems),
    control('f33_to', 'Година до', []),
    control('f36_from', 'Километри од', [
      item('0', '0'),
      item('50.000', '50000'),
      item('100.000', '100000'),
      item('150.000', '150000'),
      item('200.000', '200000'),
    ]),
    control('f36_to', 'Километри до', []),
    control('f42_from', 'Површина (m²)', [
      item('50', '50'),
      item('75', '75'),
      item('100', '100'),
      item('150', '150'),
      item('200', '200'),
    ]),
    control('f42_to', 'Површина (m²)', []),
    control('f50', 'Боја', [item('Црна', '1'), item('Бела', '2')]),
    control('f51', 'Каросерија', [item('Седан', '1'), item('Хеџбек', '2')]),
    control('f52', 'Регистрација', [item('Да', '1'), item('Не', '2')]),
    control('f53', 'Состојба', [item('Нов', '1'), item('Половен', '2')]),
    control('f54', 'Гориво', [item('Бензин', '1'), item('Дизел', '2')]),
  ]
}

function carSchema(): FilterSchema {
  return normalizeFilterSchema(24, buildCarControls())
}

function optionItems(count: number): RawFilterItem[] {
  return Array.from({ length: count }, (_, index) => item(`Опција ${index + 1}`, String(index + 1)))
}

function findSelect(schema: FilterSchema, key: string): SelectFilterControl {
  const found = schema.controls.find(
    (entry): entry is SelectFilterControl => entry.kind === 'select' && entry.key === key,
  )
  if (!found) throw new Error(`missing select control ${key}`)
  return found
}

function findRange(schema: FilterSchema, fromKey: string): RangeFilterControl {
  const found = schema.controls.find(
    (entry): entry is RangeFilterControl => entry.kind === 'range' && entry.fromKey === fromKey,
  )
  if (!found) throw new Error(`missing range control ${fromKey}`)
  return found
}

describe('search URL property filters', () => {
  test('round-trips view and filter keys while dropping invalid keys and values', () => {
    const state = parseSearchUrl({
      cat: '24',
      view: 'grid',
      priceFrom: '1000',
      page: '2',
      f31: '84',
      f33_from: '2015',
      f33_to: '2020',
      f42_from: '1,5',
      f36: 'abc',
      f9999999: '1',
      f31_x: '1',
      evil: '9',
    })
    expect(state).toEqual({
      cat: 24,
      view: 'grid',
      priceFrom: 1000,
      page: 2,
      f31: '84',
      f33_from: '2015',
      f33_to: '2020',
      f42_from: '1,5',
    })
    expect(parseSearchUrl({ view: 'rows' }).view).toBeUndefined()
    expect(extractFilters(state)).toEqual({
      f31: '84',
      f33_from: '2015',
      f33_to: '2020',
      f42_from: '1,5',
    })

    const query = buildSearchQueryString(state)
    expect(query).toContain('view=grid')
    const reparsed = parseSearchUrl(Object.fromEntries(new URLSearchParams(query.slice(1))))
    expect(reparsed).toEqual(state)

    expect(withoutPropertyFilters(state)).toEqual({
      cat: 24,
      view: 'grid',
      priceFrom: 1000,
      page: 2,
    })
    expect(
      activeFilterCount({
        cat: 24,
        city: 1,
        priceFrom: 100,
        priceTo: 200,
        f31: '84',
        f33_from: '2015',
        f33_to: '2020',
      }),
    ).toBe(5)
  })
})

describe('normalizeFilterSchema', () => {
  test('normalizes a car-like schema with dependencies, ranges and grouping', () => {
    const schema = carSchema()
    expect(schema.categoryId).toBe(24)
    expect(
      schema.controls.map((entry) => (entry.kind === 'range' ? entry.fromKey : entry.key)),
    ).toEqual(['f31', 'f32', 'f33_from', 'f36_from', 'f42_from', 'f50', 'f51', 'f52', 'f53', 'f54'])

    const brand = findSelect(schema, 'f31')
    expect(brand.label).toBe('Марка')
    expect(brand.labelEn).toBe('Brand')
    // Editorial popular tier for car brands orders Mercedes-Benz → BMW → Audi.
    expect(brand.options.map((option) => ({ value: option.value, label: option.label }))).toEqual([
      { value: '86', label: 'Mercedes-Benz' },
      { value: '84', label: 'BMW' },
      { value: '85', label: 'Audi' },
    ])
    expect(brand.multiple).toBe(false)
    expect(brand.display).toBe('chips')
    expect(brand.group).toBe('primary')

    const model = findSelect(schema, 'f32')
    expect(model.dependsOn).toBe('f31')
    expect(model.multiple).toBe(false)
    expect(model.group).toBe('primary')
    expect(model.options.find((option) => option.value === '321')?.parentValue).toBe('84')

    const year = findRange(schema, 'f33_from')
    expect(year.toKey).toBe('f33_to')
    expect(year.label).toBe('Година')
    expect(year.labelEn).toBe('Year')
    expect(year.propertyId).toBe(33)
    expect(year.presets.map((preset) => preset.value)).toEqual([
      2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024,
    ])
    expect(year.group).toBe('primary')

    const mileage = findRange(schema, 'f36_from')
    expect(mileage.unit).toBe('km')
    expect(mileage.label).toBe('Километри')
    expect(mileage.presets.map((preset) => preset.value)).toEqual([50000, 100000, 150000, 200000])

    const area = findRange(schema, 'f42_from')
    expect(area.label).toBe('Површина')
    expect(area.labelEn).toBe('Area')
    expect(area.unit).toBe('m²')
    expect(area.presets.map((preset) => preset.value)).toEqual([50, 75, 100, 150, 200])

    expect(year.group).toBe('primary')
    expect(mileage.group).toBe('primary')
    expect(area.group).toBe('more')
    for (const key of ['f50', 'f51', 'f52', 'f53', 'f54']) {
      expect(findSelect(schema, key).group).toBe('more')
    }
    expect(
      schema.controls.filter((entry) => entry.kind === 'select').every((entry) => !entry.multiple),
    ).toBe(true)
  })

  test('returns an empty schema for empty raw controls', () => {
    expect(normalizeFilterSchema(24, [])).toEqual({ categoryId: 24, controls: [] })
    expect(normalizeFilterSchema(0, buildCarControls())).toEqual({ categoryId: 0, controls: [] })
  })

  test('uses wrapped chips up to 12 options and a combobox above that', () => {
    const schema = normalizeFilterSchema(10, [
      control('f70', 'Кратка листа', optionItems(12)),
      control('f71', 'Долга листа', optionItems(13)),
    ])
    expect(findSelect(schema, 'f70').display).toBe('chips')
    expect(findSelect(schema, 'f71').display).toBe('combobox')
  })

  test('falls back to an unknown control when a non-searchable control has no items', () => {
    const schema = normalizeFilterSchema(10, [
      control('f70', 'Непознато', [], { searchControlType: 2 }),
    ])
    expect(schema.controls).toEqual([
      {
        kind: 'unknown',
        key: 'f70',
        propertyId: 70,
        label: 'Непознато',
        group: 'more',
      },
    ])
  })
})

describe('sanitizeFiltersWithSchema', () => {
  test('drops unknown keys, invalid options and dependent values without a parent', () => {
    const schema = carSchema()
    expect(sanitizeFiltersWithSchema({ f999: '1', f31: '12345', f32: '321' }, schema)).toEqual({})
    expect(sanitizeFiltersWithSchema({ f32: '321' }, schema)).toEqual({})
    expect(sanitizeFiltersWithSchema({ f31: '85', f32: '321' }, schema)).toEqual({ f31: '85' })
    expect(sanitizeFiltersWithSchema({ f31: '84', f32: '321' }, schema)).toEqual({
      f31: '84',
      f32: '321',
    })
    expect(sanitizeFiltersWithSchema({ f31: '84' }, null)).toEqual({})
  })

  test('swaps reversed ranges, canonicalizes decimals and keeps valid ranges', () => {
    const schema = carSchema()
    expect(
      sanitizeFiltersWithSchema(
        { f33_from: '2016', f33_to: '2014', f42_from: '1.5', f42_to: '2' },
        schema,
      ),
    ).toEqual({
      f33_from: '2014',
      f33_to: '2016',
      f42_from: '1,5',
      f42_to: '2',
    })
    expect(
      sanitizeFiltersWithSchema({ f36_from: '50000', f36_to: '100000', junk: 'x' }, schema),
    ).toEqual({ f36_from: '50000', f36_to: '100000' })
    expect(normalizeRangeFilterValue('1.5')).toBe('1,5')
    expect(parseFilterNumber('1,5')).toBe(1.5)
  })

  test('drops dependent values without a surviving valid parent, including base options and chains', () => {
    const brandModelSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          display: 'chips',
          group: 'primary',
          dependsOn: 'f31',
          options: [
            { value: '321', label: '320d', parentValue: '84' },
            { value: '999', label: 'Заеднички' },
          ],
        },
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
      ],
    }

    // An invalid or missing parent cannot keep a dependent base option alive.
    expect(sanitizeFiltersWithSchema({ f31: 'bogus', f32: '999' }, brandModelSchema)).toEqual({})
    expect(sanitizeFiltersWithSchema({ f32: '999' }, brandModelSchema)).toEqual({})
    // A valid parent keeps matching and base dependent options; mismatches drop.
    expect(sanitizeFiltersWithSchema({ f31: '84', f32: '321' }, brandModelSchema)).toEqual({
      f31: '84',
      f32: '321',
    })
    expect(sanitizeFiltersWithSchema({ f31: '84', f32: '999' }, brandModelSchema)).toEqual({
      f31: '84',
      f32: '999',
    })
    expect(sanitizeFiltersWithSchema({ f31: '85', f32: '321' }, brandModelSchema)).toEqual({
      f31: '85',
    })
    expect(sanitizeFiltersWithSchema({ f31: '84', f32: 'missing' }, brandModelSchema)).toEqual({
      f31: '84',
    })

    const chainSchema: FilterSchema = {
      categoryId: 24,
      controls: [
        {
          kind: 'select',
          key: 'f33',
          propertyId: 33,
          label: 'Подмодел',
          multiple: false,
          display: 'chips',
          group: 'primary',
          dependsOn: 'f32',
          options: [{ value: '333', label: 'M3', parentValue: '321' }],
        },
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          display: 'chips',
          group: 'primary',
          dependsOn: 'f31',
          options: [{ value: '321', label: '320d', parentValue: '84' }],
        },
        {
          kind: 'select',
          key: 'f31',
          propertyId: 31,
          label: 'Марка',
          multiple: false,
          display: 'chips',
          group: 'primary',
          options: [{ value: '84', label: 'BMW' }],
        },
      ],
    }

    // Invalid root drops the model and its child even when raw filters contain
    // valid-looking intermediate values, regardless of control order.
    expect(sanitizeFiltersWithSchema({ f31: 'bad', f32: '321', f33: '333' }, chainSchema)).toEqual(
      {},
    )
    expect(sanitizeFiltersWithSchema({ f32: '321', f33: '333' }, chainSchema)).toEqual({})
    expect(sanitizeFiltersWithSchema({ f33: '333', f32: '321', f31: '84' }, chainSchema)).toEqual({
      f31: '84',
      f32: '321',
      f33: '333',
    })
  })
})

describe('filter draft helpers', () => {
  test('setDraftFilterValue clears the dependent model when the brand changes or clears', () => {
    const schema = carSchema()
    const draft = { f31: '84', f32: '321' }
    expect(setDraftFilterValue(draft, schema, 'f31', '84')).toEqual({ f31: '84', f32: '321' })
    expect(setDraftFilterValue(draft, schema, 'f31', '85')).toEqual({
      f31: '85',
    })
    expect(setDraftFilterValue(draft, schema, 'f31', '')).toEqual({})
  })

  test('setDraftFilterValue drops orphan dependents and cascades clearing through chains', () => {
    const schema: FilterSchema = {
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
          options: [{ value: '84', label: 'BMW' }],
        },
        {
          kind: 'select',
          key: 'f32',
          propertyId: 32,
          label: 'Модел',
          multiple: false,
          display: 'chips',
          group: 'primary',
          dependsOn: 'f31',
          options: [{ value: '321', label: '320d', parentValue: '84' }],
        },
        {
          kind: 'select',
          key: 'f33',
          propertyId: 33,
          label: 'Подмодел',
          multiple: false,
          display: 'chips',
          group: 'primary',
          dependsOn: 'f32',
          options: [{ value: '333', label: 'M3', parentValue: '321' }],
        },
      ],
    }
    expect(setDraftFilterValue({}, schema, 'f32', '321')).toEqual({})
    expect(setDraftFilterValue({ f31: '84', f32: '321', f33: '333' }, schema, 'f31', '')).toEqual(
      {},
    )
    expect(setDraftFilterValue({ f31: '84', f32: '321', f33: '333' }, schema, 'f32', '')).toEqual({
      f31: '84',
    })
  })

  test('composeFilterState keeps sort/view, drops junk, swaps prices and orders ranges', () => {
    const schema = carSchema()
    const base: SearchUrlState = { cat: 24, city: 1, sort: 'price_asc', view: 'grid', page: 3 }
    const draft: FilterDraftValues = {
      q: '  bmw  ',
      city: '1',
      priceFrom: '10000',
      priceTo: '5000',
      filters: { f31: '84', f32: '321', f33_from: '2016', f33_to: '2014', f999: '1' },
    }
    expect(composeFilterState(base, draft, schema)).toEqual({
      sort: 'price_asc',
      view: 'grid',
      cat: 24,
      q: 'bmw',
      city: 1,
      priceFrom: 5000,
      priceTo: 10000,
      f31: '84',
      f32: '321',
      f33_from: '2014',
      f33_to: '2016',
    })
  })

  test('removeFilterFromState removes range pairs and dependents', () => {
    const schema = carSchema()
    const state: SearchUrlState = {
      cat: 24,
      page: 2,
      q: 'x',
      f31: '84',
      f32: '321',
      f42_from: '50',
      f42_to: '100',
    }
    expect(removeFilterFromState(state, schema, 'f42_from')).toEqual({
      cat: 24,
      q: 'x',
      f31: '84',
      f32: '321',
    })
    expect(removeFilterFromState(state, schema, 'f31')).toEqual({
      cat: 24,
      q: 'x',
      f42_from: '50',
      f42_to: '100',
    })
  })
})

describe('describeActiveFilters', () => {
  test('labels select and range chips in Macedonian and English', () => {
    const schema = carSchema()
    const state: SearchUrlState = {
      f31: '84',
      f32: '321',
      f33_from: '2015',
      f33_to: '2020',
      f42_from: '60',
      f42_to: '120',
    }
    expect(describeActiveFilters(state, schema, 'mk').map((chip) => chip.label)).toEqual([
      'Марка: BMW',
      'Модел: 320d',
      'Година: 2015 – 2020',
      'Површина: 60 – 120 m²',
    ])
    expect(describeActiveFilters(state, schema, 'en').map((chip) => chip.label)).toEqual([
      'Brand: BMW',
      'Model: 320d',
      'Year: 2015 – 2020',
      'Area: 60 – 120 m²',
    ])
  })
})

describe('quickRangePresets', () => {
  test('returns sensible presets for year, mileage and area ranges', () => {
    const schema = carSchema()

    const yearPresets = quickRangePresets(findRange(schema, 'f33_from'), 'mk')
    expect(yearPresets.map((preset) => preset.value)).toEqual([2012, 2016, 2019, 2022])
    expect(yearPresets.every((preset) => preset.bound === 'from')).toBe(true)
    expect(yearPresets.map((preset) => preset.label)).toEqual(['2012+', '2016+', '2019+', '2022+'])

    const mileagePresets = quickRangePresets(findRange(schema, 'f36_from'), 'en')
    expect(mileagePresets.map((preset) => preset.value)).toEqual([50000, 100000, 150000, 200000])
    expect(mileagePresets.every((preset) => preset.bound === 'to')).toBe(true)
    expect(mileagePresets.every((preset) => preset.label.startsWith('up to '))).toBe(true)
    expect(mileagePresets.every((preset) => preset.label.includes('km'))).toBe(true)

    const areaPresets = quickRangePresets(findRange(schema, 'f42_from'), 'mk')
    expect(areaPresets.map((preset) => preset.value)).toEqual([50, 100, 150, 200])
    expect(areaPresets.every((preset) => preset.bound === 'from')).toBe(true)
    expect(areaPresets.every((preset) => preset.label.includes('m²'))).toBe(true)

    const empty: RangeFilterControl = {
      kind: 'range',
      fromKey: 'f1_from',
      toKey: 'f1_to',
      propertyId: 1,
      label: 'Година',
      presets: [],
      group: 'primary',
    }
    expect(quickRangePresets(empty, 'mk')).toEqual([])
  })
})
