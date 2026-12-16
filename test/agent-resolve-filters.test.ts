import { describe, expect, test } from 'bun:test'

import { resolveFilterValues } from '#/lib/agent/resolve-filters'
import type { FilterOption, FilterSchema, SelectFilterControl } from '#/lib/filters'

function select(
  key: string,
  label: string,
  labelEn: string,
  options: FilterOption[],
  dependsOn?: string,
): SelectFilterControl {
  return {
    kind: 'select',
    key,
    propertyId: Number(key.slice(1)),
    label,
    labelEn,
    multiple: false,
    display: 'chips',
    group: 'more',
    options,
    ...(dependsOn ? { dependsOn } : {}),
  }
}

const schema: FilterSchema = {
  categoryId: 24,
  controls: [
    select('f31', 'Марка', 'Brand', [
      { value: '84', label: 'BMW' },
      { value: '85', label: 'Audi' },
    ]),
    select(
      'f32',
      'Модел',
      'Model',
      [
        { value: '321', label: '320d', parentValue: '84' },
        { value: '322', label: 'A4', parentValue: '85' },
      ],
      'f31',
    ),
    select('f54', 'Гориво', 'Fuel', [
      { value: '1', label: 'Бензин', labelEn: 'Petrol' },
      { value: '2', label: 'Дизел', labelEn: 'Diesel' },
    ]),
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

function failure(result: ReturnType<typeof resolveFilterValues>) {
  if (result.ok) throw new Error('expected failure')
  return result.error
}
describe('resolveFilterValues', () => {
  test('resolves bilingual names, aliases and parents in any order', () => {
    const result = resolveFilterValues(
      schema,
      { Model: '320d', Година_max: 2020, f33_min: '2016', Brand: 'bmw', Fuel: 'Дизел' },
      'Cars',
    )
    expect(result).toEqual({
      ok: true,
      filters: { f31: '84', f32: '321', f33_from: '2016', f33_to: '2020', f54: '2' },
    })
  })
  test('rejects missing or wrong parents and duplicate attributes', () => {
    const missing = failure(resolveFilterValues(schema, { Model: '320d' }))
    expect(missing.code).toBe('FILTER_DEPENDS_ON_PARENT')
    expect(missing.error).toContain("depends on 'Brand'")
    const wrong = failure(resolveFilterValues(schema, { Model: 'A4', Brand: 'BMW' }))
    expect(wrong.code).toBe('FILTER_UNKNOWN')
    expect(wrong.error).toContain('does not match the chosen Brand')
    expect(wrong.error).toContain('320d (321)')
    const duplicate = failure(resolveFilterValues(schema, { f31: '84', Марка: 'BMW' }))
    expect(duplicate.error).toContain('more than once')
  })
  test('rejects unsupported attributes, ambiguity and bad bounds', () => {
    const unsupported = failure(resolveFilterValues(schema, { Color: 'Red' }, 'Cars'))
    expect(unsupported.code).toBe('FILTER_UNKNOWN')
    expect(unsupported.error).toContain('not available for Cars')
    expect(unsupported.error).toContain('f31')
    const ambiguousSchema: FilterSchema = {
      categoryId: 1,
      controls: [
        select('f1', 'C', 'C', [
          { value: '1', label: 'X' },
          { value: '2', label: 'X' },
        ]),
        select('f2', 'S', 'S', [{ value: '1', label: 'N' }]),
        select('f3', 'S', 'S', [{ value: '2', label: 'N' }]),
      ],
    }
    const ambiguousOption = failure(resolveFilterValues(ambiguousSchema, { C: 'X' }))
    expect(ambiguousOption.code).toBe('FILTER_UNKNOWN')
    expect(ambiguousOption.error).toContain('ambiguous')
    expect(ambiguousOption.error).toContain('X (1)')
    const ambiguousName = failure(resolveFilterValues(ambiguousSchema, { S: 'N' }))
    expect(ambiguousName.error).toContain('multiple controls')
    const bounds = failure(resolveFilterValues(schema, { f33_from: 2021, f33_to: 2016 }))
    expect(bounds.code).toBe('FILTER_UNKNOWN')
    expect(bounds.error).toContain('greater than')
    expect(failure(resolveFilterValues(schema, { f33_from: 'abc' })).error).toContain(
      'Invalid numeric',
    )
    expect(
      failure(resolveFilterValues({ categoryId: 1, controls: [] }, { f1: '1' }, 'Cars')).error,
    ).toContain('not available for Cars')
  })
})
