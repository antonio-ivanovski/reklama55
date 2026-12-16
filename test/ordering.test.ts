import { describe, expect, test } from 'bun:test'

import { buildCategoryIndex, categoryChildren, topLevelCategories } from '#/lib/categories'
import type { Category, Taxonomy } from '#/lib/domain'
import {
  identityControlKeys,
  identityPairForSchema,
  normalizeFilterSchema,
  type FilterControl,
  type RawFilterControl,
  type RawFilterItem,
  type SelectFilterControl,
} from '#/lib/filters'
import { orderCategoriesByPrior } from '#/lib/ordering'

function category(
  id: number,
  parentId: number | null,
  title: string,
  rank: number,
  level = 1,
  hasChildren = false,
): Category {
  return { id, parentId, title, rank, level, hasChildren }
}

function item(title: string, value: string, rank: number | null = null): RawFilterItem {
  return { title, value, parentId: null, rank }
}

function control(controlID: string, title: string, items: RawFilterItem[] = []): RawFilterControl {
  return {
    controlID,
    title,
    searchControlType: 1,
    multiple: false,
    rank: null,
    items,
  }
}

function findSelect(schema: { controls: FilterControl[] }, key: string): SelectFilterControl {
  const found = schema.controls.find(
    (entry): entry is SelectFilterControl => entry.kind === 'select' && entry.key === key,
  )
  if (!found) throw new Error(`missing select ${key}`)
  return found
}

function controlKeys(schema: { controls: FilterControl[] }): string[] {
  return schema.controls.map((entry) => (entry.kind === 'range' ? entry.fromKey : entry.key))
}

describe('category ordering priors', () => {
  test('uses curated top-level order, then uncurated roots, and keeps „Останато“ last', () => {
    const categories = [
      category(1260, null, 'Останато', 0),
      category(9999, null, 'Непозната гранка', 0),
      category(189, null, 'Дом и Градина', 3),
      category(558, null, 'Мобилни телефони', 5),
      category(157, null, 'Недвижности', 2),
      category(1, null, 'Моторни возила', 1),
      category(24, 1, 'Автомобили', 1, 2),
    ]
    const taxonomy: Taxonomy = { categories, cities: [] }
    expect(topLevelCategories(taxonomy).map((entry) => entry.id)).toEqual([
      1, 157, 558, 189, 9999, 1260,
    ])
  })

  test('orders curated subcategories by family relevance and demotes parts/other in long-tail lists', () => {
    const categories = [
      category(157, null, 'Недвижности', 2),
      category(2441, 157, 'Останато', 1, 2),
      category(173, 157, 'Плацеви и Ниви', 3, 2),
      category(158, 157, 'Куќи / Вили', 2, 2),
      category(159, 157, 'Станови', 4, 2),
      category(2400, 24, 'Слушалки', 2, 3),
      category(2401, 24, 'Делови и опрема', 1, 3),
      category(2402, 24, 'Останато', 0, 3),
    ]
    expect(categoryChildren(categories, 157).map((entry) => entry.id)).toEqual([
      159, 158, 173, 2441,
    ])
    expect(categoryChildren(categories, 24).map((entry) => entry.title)).toEqual([
      'Слушалки',
      'Останато',
      'Делови и опрема',
    ])
  })

  test('indexes categories in prior pre-order and orders slices by tree positions', () => {
    const categories = [
      category(157, null, 'Недвижности', 2),
      category(158, 157, 'Куќи / Вили', 2, 2),
      category(159, 157, 'Станови', 5, 2),
      category(1, null, 'Моторни возила', 1),
      category(24, 1, 'Автомобили', 3, 2),
      category(23, 1, 'Мотори', 1, 2),
    ]
    expect(buildCategoryIndex(categories, 'mk').map((entry) => entry.id)).toEqual([
      1, 24, 23, 157, 159, 158,
    ])
    expect(
      orderCategoriesByPrior(
        categories.filter((entry) => entry.level === 2),
        categories,
      ).map((entry) => entry.id),
    ).toEqual([24, 23, 159, 158])
  })
})

describe('filter control ordering priors', () => {
  test('orders apartment controls by importance and sets the curated primary group', () => {
    const schema = normalizeFilterSchema(159, [
      control('f47', 'Греење', [item('Нема', '1'), item('Централно', '2'), item('Струја', '3')]),
      control('f48_from', 'Спрат од', [item('1 кат', '1')]),
      control('f48_to', 'Спрат до', [item('5 кат', '5')]),
      control('f10040', 'Опрема', [
        item('Празен', '1'),
        item('Наместен', '2'),
        item('Полу наместен', '3'),
      ]),
      control('f45_from', 'Број на соби од', [item('1', '1')]),
      control('f45_to', 'Број на соби до', [item('4', '4')]),
      control('f46_from', 'Површина од', [item('40', '40')]),
      control('f46_to', 'Површина до', [item('100', '100')]),
      control('f10030', 'Состојба', [
        item('Стар', '1'),
        item('Нов', '2'),
        item('Во градба', '3'),
        item('Реновиран', '4'),
      ]),
      control('f10029', 'Тип на станот', [item('Во куќа', '1'), item('Во Зграда', '2')]),
    ])
    expect(controlKeys(schema)).toEqual([
      'f10029',
      'f10030',
      'f46_from',
      'f45_from',
      'f48_from',
      'f10040',
      'f47',
    ])
    expect(
      schema.controls
        .filter((entry) => entry.group === 'primary')
        .map((entry) => (entry.kind === 'range' ? entry.fromKey : entry.key)),
    ).toEqual(['f10029', 'f10030', 'f46_from', 'f45_from', 'f48_from'])
    expect(findSelect(schema, 'f10030').options.map((option) => option.label)).toEqual([
      'Нов',
      'Реновиран',
      'Стар',
      'Во градба',
    ])
    expect(findSelect(schema, 'f10040').options.map((option) => option.label)).toEqual([
      'Наместен',
      'Полу наместен',
      'Празен',
    ])
    expect(findSelect(schema, 'f47').options.map((option) => option.label)).toEqual([
      'Централно',
      'Струја',
      'Нема',
    ])
  })

  test('orders car controls and keeps dependency parent before child in primary', () => {
    const schema = normalizeFilterSchema(24, [
      control('f10001', 'Боја', [item('Црна', '1'), item('Бела', '2')]),
      control('f33_from', 'Година од', [item('2020', '2020')]),
      control('f33_to', 'Година до', [item('2024', '2024')]),
      control('f35', 'Гориво', [
        item('Електричен автомобил', '1'),
        item('Дизел', '2'),
        item('Бензин', '3'),
      ]),
      control('f32', 'Модел', [
        { title: '320d', value: '321', parentId: 84, rank: 1 },
        { title: 'A4', value: '322', parentId: 85, rank: 2 },
      ]),
      control('f31', 'Марка', [
        item('Zastava', '3'),
        item('Opel', '85'),
        item('BMW', '84'),
        item('Alfa Romeo', '4'),
        item('Други', '5'),
      ]),
      control('f38', 'Каросерија', [
        item('Останато', '1'),
        item('Кабриолети', '2'),
        item('Седани', '3'),
        item('Хеџбек', '4'),
        item('Теренци - SUV', '5'),
      ]),
      control('f37', 'Менувач', [
        item('Полуавтоматски', '1'),
        item('Автоматски', '2'),
        item('Рачен', '3'),
      ]),
    ])
    expect(controlKeys(schema)).toEqual(['f31', 'f32', 'f38', 'f35', 'f37', 'f33_from', 'f10001'])
    expect(
      schema.controls
        .filter((entry) => entry.group === 'primary')
        .map((entry) => (entry.kind === 'range' ? entry.fromKey : entry.key)),
    ).toEqual(['f31', 'f32', 'f33_from'])
    // Secondary car facets live in the collapsible "more filters" group.
    expect(findSelect(schema, 'f38').group).toBe('more')
    expect(findSelect(schema, 'f35').group).toBe('more')
    expect(findSelect(schema, 'f37').group).toBe('more')
    expect(findSelect(schema, 'f32').dependsOn).toBe('f31')

    expect(findSelect(schema, 'f31').options.map((option) => option.label)).toEqual([
      'BMW',
      'Opel',
      'Alfa Romeo',
      'Zastava',
      'Други',
    ])
    expect(findSelect(schema, 'f38').options.map((option) => option.label)).toEqual([
      'Хеџбек',
      'Седани',
      'Теренци - SUV',
      'Кабриолети',
      'Останато',
    ])
    expect(findSelect(schema, 'f35').options.map((option) => option.label)).toEqual([
      'Бензин',
      'Дизел',
      'Електричен автомобил',
    ])
    expect(findSelect(schema, 'f37').options.map((option) => option.label)).toEqual([
      'Рачен',
      'Автоматски',
      'Полуавтоматски',
    ])
    expect(findSelect(schema, 'f10001').options.map((option) => option.label)).toEqual([
      'Бела',
      'Црна',
    ])
  })

  test('derives a composable identity pair for brand controls with one dependent model', () => {
    const schema = normalizeFilterSchema(9998, [
      control('f31', 'Марка', [item('BMW', '84')]),
      control('f32', 'Модел', [{ title: '320d', value: '321', parentId: 84, rank: 1 }]),
      control('f35', 'Гориво', [item('Дизел', '2')]),
    ])
    const pair = identityPairForSchema(schema)
    expect(pair?.brand.key).toBe('f31')
    expect(pair?.model.key).toBe('f32')
    expect([...identityControlKeys(schema)].toSorted()).toEqual(['f31', 'f32'])

    const brandOnly = normalizeFilterSchema(9997, [control('f39', 'Марка', [item('Apple', '1')])])
    expect(identityPairForSchema(brandOnly)).toBeNull()
    expect([...identityControlKeys(brandOnly)]).toEqual(['f39'])

    const propertySchema = normalizeFilterSchema(159, [
      control('f45_from', 'Соби од', [item('1', '1')]),
      control('f45_to', 'Соби до', [item('4', '4')]),
    ])
    expect(identityPairForSchema(propertySchema)).toBeNull()
    expect(identityControlKeys(propertySchema).size).toBe(0)
  })

  test('curates children clothing and shoes controls', () => {
    const schema = normalizeFilterSchema(404, [
      control('f162', 'Боја', [item('Црна', '1'), item('Бела', '2')]),
      control('f161', 'Големина', [item('38', '1')]),
      control('f160', 'Тип на обувки', [item('Патики', '1')]),
    ])
    expect(controlKeys(schema)).toEqual(['f160', 'f161', 'f162'])
    expect(
      schema.controls
        .filter((entry) => entry.group === 'primary')
        .map((entry) => (entry.kind === 'range' ? entry.fromKey : entry.key)),
    ).toEqual(['f160', 'f161'])
    expect(findSelect(schema, 'f162').options.map((option) => option.label)).toEqual([
      'Бела',
      'Црна',
    ])
  })

  test('orders closed option families: motorcycle types, colours and emissions', () => {
    const schema = normalizeFilterSchema(23, [
      control('f133', 'Вид', [
        item('Останато', '1'),
        item('Чопер / Chopper', '2'),
        item('ATV/со четири тркала', '3'),
        item('Теренски / Offroad', '4'),
        item('Туринг', '5'),
        item('Спортски', '6'),
        item('Крос / Ендуро', '7'),
        item('Скутер', '8'),
      ]),
    ])
    expect(findSelect(schema, 'f133').options.map((option) => option.label)).toEqual([
      'Скутер',
      'Спортски',
      'Крос / Ендуро',
      'Теренски / Offroad',
      'Туринг',
      'Чопер / Chopper',
      'ATV/со четири тркала',
      'Останато',
    ])

    const colors = normalizeFilterSchema(10, [
      control('f10001', 'Боја', [
        item('Сина', '1'),
        item('Црна', '2'),
        item('Бела', '3'),
        item('Црвена', '4'),
        item('Жолта', '5'),
        item('Зелена', '6'),
        item('Сива', '7'),
        item('Кафеава', '8'),
      ]),
    ])
    expect(findSelect(colors, 'f10001').options.map((option) => option.label)).toEqual([
      'Бела',
      'Црна',
      'Сива',
      'Сина',
      'Црвена',
      'Кафеава',
      'Зелена',
      'Жолта',
    ])

    const emissions = normalizeFilterSchema(24, [
      control('f10042', 'Класа на емисија', [
        item('Еуро 1', '1'),
        item('Еуро 6', '2'),
        item('Еуро 3', '3'),
        item('Останато', '4'),
        item('Еуро 5', '5'),
      ]),
    ])
    expect(findSelect(emissions, 'f10042').options.map((option) => option.label)).toEqual([
      'Еуро 6',
      'Еуро 5',
      'Еуро 3',
      'Еуро 1',
      'Останато',
    ])
  })

  test('keeps upstream order for generic lists, demotes other, and keeps numeric sizes ordered', () => {
    const schema = normalizeFilterSchema(397, [
      control('f140', 'Големина', [
        item('S', '1'),
        item('M', '2'),
        item('L', '3'),
        item('XL', '4'),
        item('XXL', '5'),
        item('26', '6'),
        item('28', '7'),
      ]),
      control('f139', 'Тип на облека', [
        item('Фустани', '1'),
        item('Останато', '2'),
        item('Маички', '3'),
      ]),
    ])
    expect(findSelect(schema, 'f140').options.map((option) => option.label)).toEqual([
      'S',
      'M',
      'L',
      'XL',
      'XXL',
      '26',
      '28',
    ])
    expect(findSelect(schema, 'f139').options.map((option) => option.label)).toEqual([
      'Фустани',
      'Маички',
      'Останато',
    ])
  })

  test('falls back to the legacy grouping heuristic for uncurated categories', () => {
    const schema = normalizeFilterSchema(9999, [
      control('f1', 'Прв', [item('А', '1')]),
      control('f2', 'Втор', [item('Б', '1')]),
      control('f3', 'Трет', [item('В', '1')]),
      control('f4', 'Четврт', [item('Г', '1')]),
      control('f5', 'Петти', [item('Д', '1')]),
      control('f6', 'Шести', [item('Ѓ', '1')]),
    ])
    expect(controlKeys(schema)).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6'])
    expect(schema.controls.map((entry) => entry.group)).toEqual([
      'primary',
      'primary',
      'primary',
      'primary',
      'primary',
      'more',
    ])
  })
})
